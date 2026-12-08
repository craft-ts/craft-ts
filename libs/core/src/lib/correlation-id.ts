import {
  computed,
  inject,
  CraftInjector,
  runInCraftContext,
  signal,
  untracked,
  type Signal,
  type WritableSignal,
} from './host/craft-compat';
import { ɵcraftAppState, ɵcurrentCraftAppState } from './host/craft-app-state';
import { SERVICE_YIELD_REQUEST_MARKER } from './craft-generator-runtime';
import type { ConcreteServiceScope } from './craft-service.shared';
import {
  RealCraftTemporalRuntime,
  ɵcarryAcrossTemporalTasks,
  type CraftTemporalRuntime,
  type TemporalTaskHandle,
} from './temporal-runtime';
import { type CraftServiceProvider, ɵcraftValueService } from './craft-service';

/** A human-readable prefix describing the operation that started a flow. */
export type CorrelationIdPrefix =
  | 'click'
  | 'enter'
  | 'nav-back'
  | 'nav-forward'
  | (string & {});

export interface CorrelationIdMetadata {
  lastCorrelationId: string | null;
  mayCorrelatedIds: readonly string[];
  startCorrelationId: string | null;
}

export interface CorrelationIdServiceApi {
  readonly lastCorrelationId: Signal<string | null>;
  readonly mayCorrelatedIds: Signal<readonly string[]>;
  generateAndSet(prefix: CorrelationIdPrefix): string;
  startOperation(id: string): void;
  endOperation(id: string): void;
}

const correlationIdService = ɵcraftValueService(
  { name: 'CorrelationIdService', providedIn: 'toProvide' },
  (inputs: { $provided?: CorrelationIdServiceApi | null }) =>
    inputs.$provided ?? null,
) as unknown as {
  CorrelationIdService: () => Generator<
    never,
    CorrelationIdServiceApi | null,
    unknown
  >;
  provideCorrelationIdService: (
    value: CorrelationIdServiceApi,
  ) => CraftServiceProvider;
  CORRELATION_ID_SERVICE_META_DATA: {
    inject(): CorrelationIdServiceApi | null;
  };
};

export const CorrelationIdService = correlationIdService.CorrelationIdService;
export const provideCorrelationIdService = (
  value: CorrelationIdServiceApi,
): CraftServiceProvider =>
  correlationIdService.provideCorrelationIdService(value);
export const ɵinjectCorrelationIdService =
  (): CorrelationIdServiceApi | null => {
    try {
      return correlationIdService.CORRELATION_ID_SERVICE_META_DATA.inject();
    } catch {
      return null;
    }
  };
export const ɵinjectCorrelationIdServiceIn = (
  injector: CraftInjector,
): CorrelationIdServiceApi | null =>
  runInCraftContext(injector, () => ɵinjectCorrelationIdService());

/**
 * The id of the flow running now, read without tracking it. It changes on
 * every interaction: a render or a computation that tracked it would run
 * again on each click or key, before the handler of that event (a field
 * rewritten with its old value, the first key typed lost).
 */
export function ɵcurrentCorrelationId(
  service: CorrelationIdServiceApi | null | undefined,
): string | undefined {
  return untracked(() => service?.lastCorrelationId()) ?? undefined;
}

type CorrelationFlows = Set<WeakRef<WritableSignal<string | null>>>;

/**
 * The flow of every live correlation service, so that a scheduled callback
 * runs in the flow that scheduled it: a countdown started at load is not the
 * last click's, a retry is still its own click's.
 *
 * The flows are kept per application: a callback scheduled by one SSR request
 * carries, and restores, only the flows of that request. Only work scheduled
 * outside every application (no injection context) sees them all.
 */
const APP_CORRELATION_FLOWS = ɵcraftAppState(
  'CraftCorrelationFlows',
  (): CorrelationFlows => {
    const flows: CorrelationFlows = new Set();
    allCorrelationFlows.add(new WeakRef(flows));
    return flows;
  },
);
/** Flows of correlation services created outside every application. */
const detachedCorrelationFlows: CorrelationFlows = new Set();
/** Every application's flows, held weakly: a destroyed app takes its own. */
const allCorrelationFlows = new Set<WeakRef<CorrelationFlows>>([
  new WeakRef(detachedCorrelationFlows),
]);

function registerCorrelationFlow(flow: WritableSignal<string | null>): void {
  (
    ɵcurrentCraftAppState(APP_CORRELATION_FLOWS) ?? detachedCorrelationFlows
  ).add(new WeakRef(flow));
}

ɵcarryAcrossTemporalTasks<
  ReadonlyArray<readonly [WritableSignal<string | null>, string | null]>
>({
  capture() {
    return liveFlows().map((flow) => [flow, untracked(flow)] as const);
  },
  outside() {
    return liveFlows().map((flow) => [flow, null] as const);
  },
  run(flows, callback) {
    const changed = flows.filter(([flow, id]) => untracked(flow) !== id);
    const previous = changed.map(([flow]) => untracked(flow));
    for (const [flow, id] of changed) flow.set(id);
    try {
      callback();
    } finally {
      changed.forEach(([flow, id], index) => {
        // A flow the callback started itself stays.
        if (untracked(flow) === id) flow.set(previous[index] ?? null);
      });
    }
  },
});

/** The flows of the current application, or of every one outside them. */
function liveFlows(): WritableSignal<string | null>[] {
  const own = ɵcurrentCraftAppState(APP_CORRELATION_FLOWS);
  const flows: WritableSignal<string | null>[] = [];
  if (own) {
    collectLiveFlows(own, flows);
    collectLiveFlows(detachedCorrelationFlows, flows);
    return flows;
  }
  for (const reference of allCorrelationFlows) {
    const set = reference.deref();
    if (set) collectLiveFlows(set, flows);
    else allCorrelationFlows.delete(reference);
  }
  return flows;
}

function collectLiveFlows(
  set: CorrelationFlows,
  into: WritableSignal<string | null>[],
): void {
  for (const reference of set) {
    const flow = reference.deref();
    if (flow) into.push(flow);
    else set.delete(reference);
  }
}

export function createCorrelationIdService(
  temporalRuntime?: CraftTemporalRuntime,
): CorrelationIdServiceApi {
  const _lastCorrelationId = signal<string | null>(null);
  registerCorrelationFlow(_lastCorrelationId);
  const _inFlightIds = signal<ReadonlySet<string>>(new Set());
  const _mayCorrelatedIds = computed(() => [..._inFlightIds()]);
  const runtime = temporalRuntime ?? new RealCraftTemporalRuntime();
  const _debounceTimers = new Map<string, TemporalTaskHandle>();

  function generateAndSet(prefix: CorrelationIdPrefix): string {
    const id = `${prefix}:${generateUUID()}`;
    _lastCorrelationId.set(id);
    return id;
  }

  function startOperation(id: string): void {
    const existingTimer = _debounceTimers.get(id);
    if (existingTimer !== undefined) {
      existingTimer.cancel();
      _debounceTimers.delete(id);
    }
    _inFlightIds.update((s) => new Set([...s, id]));
  }

  function endOperation(id: string): void {
    const timer = runtime.schedule(
      () => {
        _debounceTimers.delete(id);
        _inFlightIds.update((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
      },
      500,
      {
        kind: 'debounce',
        owner: `correlation:${id}`,
      },
    );
    _debounceTimers.set(id, timer);
  }

  return {
    lastCorrelationId: _lastCorrelationId.asReadonly(),
    mayCorrelatedIds: _mayCorrelatedIds,
    generateAndSet,
    startOperation,
    endOperation,
  };
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// Module-level variable tracking startCorrelationId within a generator execution.
// JavaScript is single-threaded: safe to use as a call-stack variable.
// Set by the CorrelationId FnWrapper before the generator runs, reset after.
let _currentStartCorrelationId: string | null = null;

// A DOM action can pass through the debug-session hook before the correlation
// hook, depending on provider registration order. Share the id on the native
// event so both hooks record the same interaction instead of the session hook
// seeing the previous interaction's ambient id.
const domEventCorrelationIds = new WeakMap<Event, string>();

export function ɵcorrelationIdForDomEvent(
  event: Event,
  service: CorrelationIdServiceApi | null,
  interactionName: string,
): string | null {
  const known = domEventCorrelationIds.get(event);
  if (known) return known;
  if (!service) return null;
  const id = service.generateAndSet(interactionName);
  domEventCorrelationIds.set(event, id);
  return id;
}

export function setCurrentStartCorrelationId(id: string | null): void {
  _currentStartCorrelationId = id;
}

export function getCurrentStartCorrelationId(): string | null {
  return _currentStartCorrelationId;
}

export type CorrelationIdYield = Readonly<{
  [SERVICE_YIELD_REQUEST_MARKER]: true;
  providedIn: 'function';
  resolve: (
    injector: CraftInjector,
    hostScope: ConcreteServiceScope,
  ) => CorrelationIdMetadata;
}>;

export function* CorrelationId(): Generator<
  CorrelationIdYield,
  CorrelationIdMetadata,
  unknown
> {
  return (yield {
    [SERVICE_YIELD_REQUEST_MARKER]: true,
    providedIn: 'function' as const,
    resolve: (injector: CraftInjector) => {
      const service = ɵinjectCorrelationIdServiceIn(injector);
      // Untracked for the same reason as the correlation-id fn wrapper: this
      // metadata is read from inside whatever computation is logging, and it
      // changes on every interaction. Tracking it would make every logging
      // caller depend on the id of the flow it happens to run in.
      return untracked(() => ({
        lastCorrelationId: service?.lastCorrelationId() ?? null,
        mayCorrelatedIds: service?.mayCorrelatedIds() ?? [],
        startCorrelationId: _currentStartCorrelationId,
      }));
    },
  }) as CorrelationIdMetadata;
}

export function injectCorrelationIdService(): CorrelationIdServiceApi | null {
  return ɵinjectCorrelationIdService();
}
