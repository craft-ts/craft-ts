/**
 * Dev server only: a module that is evaluated again replaces what it declared.
 *
 * The server keeps the engine in memory while it evaluates an edited module
 * again. The Vite plugin brackets every declaring module with these two calls,
 * so that the module frees its own names, and only those: another module
 * declaring one of them is still refused. Nothing imports this file in a
 * production build.
 */
import { ɵkeyframesRegistries } from './animation.ts';
import { ɵvarRegistries } from './css-vars.ts';
import { ɵfontRegistries } from './font.ts';
import { ɵglobalRegistries } from './global/rules.ts';
import { ɵclassRegistries, ɵrebuildClassLookups } from './styles.ts';

const registries = (): readonly Map<string, unknown>[] => [
  ...ɵclassRegistries(),
  ...ɵvarRegistries(),
  ...ɵkeyframesRegistries(),
  ...ɵfontRegistries(),
  ...ɵglobalRegistries(),
];

interface Declared {
  readonly registry: Map<string, unknown>;
  readonly key: string;
  readonly value: unknown;
}

const declaredBy = new Map<string, readonly Declared[]>();

let evaluating:
  | {
      readonly id: string;
      readonly before: readonly ReadonlyMap<string, unknown>[];
    }
  | undefined;

/** Credits the module being evaluated with what appeared since it began. */
export const ɵendStyleModule = (): void => {
  if (!evaluating) return;
  const { id, before } = evaluating;
  evaluating = undefined;
  declaredBy.set(
    id,
    registries().flatMap((registry, index) =>
      [...registry]
        .filter(([key, value]) => before[index]?.get(key) !== value)
        .map(([key, value]) => ({ registry, key, value })),
    ),
  );
};

const release = (id: string): void => {
  const declared = declaredBy.get(id);
  if (!declared) return;
  declaredBy.delete(id);
  for (const { registry, key, value } of declared) {
    if (registry.get(key) === value) registry.delete(key);
  }
  ɵrebuildClassLookups();
};

/** `gone` names modules whose file no longer exists, a renamed one mostly. */
export const ɵbeginStyleModule = (
  id: string,
  gone: readonly string[] = [],
): void => {
  ɵendStyleModule();
  [id, ...gone].forEach(release);
  evaluating = {
    id,
    before: registries().map((registry) => new Map(registry)),
  };
  // A module that throws never reaches its end call.
  queueMicrotask(ɵendStyleModule);
};
