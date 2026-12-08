import {
  CraftInjector,
  DestroyRef,
  inject,
  provideAppStart,
  runInCraftContext,
  untracked,
  type Provider,
} from './host/craft-compat';
import { ɵinjectCraftPrimitiveRegistry } from './craft-primitive-registry';
import { ɵinjectAppSnapshotRegistry } from './take-app-snapshot';
import { ɵinjectCraftMethodReplayRegistry } from './craft-method-replay-registry';
import { ɵinjectCraftRuntimeMode } from './craft-runtime-mode';

/** What the browser DevTools panel lists: the registered primitive kinds. */
export type CraftDevToolsPrimitiveKind =
  | 'state'
  | 'query'
  | 'mutation'
  | 'asyncProcess'
  | 'queryParams'
  | 'computed'
  | 'method'
  | 'effect';

/**
 * One live primitive as the hook reads it. `value` and `error` are the
 * application's own objects, not copies: whoever sends them out of the page
 * serialises them first.
 */
export type CraftDevToolsPrimitive = Readonly<{
  /** The registry address — unique per instance for the page lifetime. */
  id: string;
  kind: CraftDevToolsPrimitiveKind;
  name: string;
  /** The owner chain: `service:Cart`, `component:Row#2`, `route:…`. */
  hostTags: readonly string[];
  /** Absent for a method or an effect, which hold no value. */
  value?: unknown;
  status?: string;
  error?: unknown;
  /** Why the value could not be read (a suspended resource, a throw). */
  readError?: string;
}>;

export type CraftDevToolsInspection = Readonly<{
  primitives: readonly CraftDevToolsPrimitive[];
}>;

/**
 * What `globalThis.__CRAFT_DEVTOOLS__` exposes to a browser extension, the
 * way `__CRAFT_LOOP_GUARD__` exposes the loop guard: a read of every live
 * primitive and a notification when a registered value settles. It is read
 * only; nothing on it writes into the application.
 */
export interface CraftDevToolsHook {
  readonly version: 1;
  inspect(): CraftDevToolsInspection;
  /** Called with a primitive id each time its value or status settles. */
  subscribe(listener: (id: string) => void): () => void;
}

export const CRAFT_DEVTOOLS_HOOK_KEY = '__CRAFT_DEVTOOLS__';

type HookSource = Readonly<{
  inspect(): readonly CraftDevToolsPrimitive[];
  subscribe(listener: (id: string) => void): () => void;
}>;

const sources = new Set<HookSource>();
const listeners = new Set<(id: string) => void>();
const sourceSubscriptions = new Map<HookSource, () => void>();

const hook: CraftDevToolsHook = {
  version: 1,
  inspect: () => ({
    primitives: [...sources].flatMap((source) => source.inspect()),
  }),
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const notify = (id: string): void => {
  for (const listener of listeners) {
    try {
      listener(id);
    } catch {
      // A panel listener must never break the application.
    }
  }
};

/** The hook this page exposes, or `undefined` when no application installed it. */
export function craftDevToolsHook(): CraftDevToolsHook | undefined {
  return (globalThis as Record<string, unknown>)[CRAFT_DEVTOOLS_HOOK_KEY] as
    | CraftDevToolsHook
    | undefined;
}

/**
 * Publishes the primitives an application injector reaches on the page hook.
 * Several applications on one page share the hook; the returned function
 * removes this one, and the hook itself once none is left.
 */
export function installCraftDevToolsHook(injector: CraftInjector): () => void {
  const read = <T>(fn: () => T): T => runInCraftContext(injector, fn);
  const primitives = read(() => ɵinjectCraftPrimitiveRegistry());
  const snapshots = read(() => ɵinjectAppSnapshotRegistry());
  const methods = read(() => {
    try {
      return ɵinjectCraftMethodReplayRegistry();
    } catch {
      return undefined;
    }
  });

  const source: HookSource = {
    inspect: () =>
      untracked(() => inspectRegistries(primitives, snapshots, methods)),
    subscribe: (listener) => primitives.onChange(listener),
  };
  sources.add(source);
  sourceSubscriptions.set(source, source.subscribe(notify));
  (globalThis as Record<string, unknown>)[CRAFT_DEVTOOLS_HOOK_KEY] = hook;

  return () => {
    if (!sources.delete(source)) return;
    sourceSubscriptions.get(source)?.();
    sourceSubscriptions.delete(source);
    if (sources.size === 0) {
      delete (globalThis as Record<string, unknown>)[CRAFT_DEVTOOLS_HOOK_KEY];
    }
  };
}

/**
 * Installs the page hook a CraftTS browser DevTools extension reads, in a
 * browser and outside production mode. `provideCraftDevTools` includes it.
 */
export function provideCraftDevToolsHook(): Provider {
  return provideAppStart(() => {
    if (typeof globalThis.document === 'undefined') return;
    if (ɵinjectCraftRuntimeMode() === 'production') return;
    inject(DestroyRef).onDestroy(
      installCraftDevToolsHook(inject(CraftInjector)),
    );
  });
}

function inspectRegistries(
  primitives: ReturnType<typeof ɵinjectCraftPrimitiveRegistry>,
  snapshots: ReturnType<typeof ɵinjectAppSnapshotRegistry>,
  methods: ReturnType<typeof ɵinjectCraftMethodReplayRegistry> | undefined,
): CraftDevToolsPrimitive[] {
  const result: CraftDevToolsPrimitive[] = [];
  for (const entry of primitives.list()) {
    const reading = readSafely(() => entry.read());
    // A primitive scopes its own insertions under its `kind:name` tag; the
    // owner chain the panel shows stops before it, as for the others.
    const { hostTags } = splitOwnTag(entry.hostTags, entry.kind, entry.name);
    result.push({
      id: entry.address,
      kind: entry.kind,
      name: entry.name,
      hostTags,
      ...reading,
      ...optional('status', entry.status?.bind(entry)),
      ...optional('error', entry.error?.bind(entry)),
    });
  }
  const seen = new Map<string, number>();
  const uniqueId = (base: string): string => {
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return occurrence === 1 ? base : `${base}#${occurrence}`;
  };
  // Computeds report their own `computed:name` tag last: it names the
  // primitive, the tags before it name its owner.
  for (const report of snapshots.snapshot()) {
    const { hostTags, name } = splitOwnTag(
      report.from,
      'computed',
      report.source,
    );
    result.push({
      id: uniqueId([...hostTags, `computed:${name}`].join(' / ')),
      kind: 'computed',
      name,
      hostTags,
      value: report.state,
    });
  }
  for (const address of methods?.addresses() ?? []) {
    const tags = address.split(' / ');
    const { hostTags, name } = splitOwnTag(tags, 'method', address);
    result.push({ id: uniqueId(address), kind: 'method', name, hostTags });
  }
  for (const report of snapshots.activeEffects()) {
    const { hostTags, name } = splitOwnTag(
      report.from,
      'effect',
      report.source,
    );
    result.push({
      id: uniqueId([...hostTags, `effect:${name}`].join(' / ')),
      kind: 'effect',
      name,
      hostTags,
    });
  }
  return result;
}

function splitOwnTag(
  tags: readonly string[],
  prefix: string,
  fallback: string,
): { hostTags: readonly string[]; name: string } {
  const last = tags.at(-1);
  if (last === `${prefix}:${fallback}` || last?.startsWith(`${prefix}:`)) {
    return { hostTags: tags.slice(0, -1), name: last.slice(prefix.length + 1) };
  }
  return { hostTags: tags, name: fallback };
}

function readSafely(read: () => unknown): {
  value?: unknown;
  readError?: string;
} {
  try {
    return { value: read() };
  } catch (error) {
    return {
      readError: error instanceof Error ? error.message : String(error),
    };
  }
}

/** `{ [key]: read() }`, or nothing when there is no reader or it throws. */
function optional<K extends string, T>(
  key: K,
  read: (() => T) | undefined,
): Partial<Record<K, T>> {
  if (!read) return {};
  try {
    return { [key]: read() } as Partial<Record<K, T>>;
  } catch {
    return {};
  }
}
