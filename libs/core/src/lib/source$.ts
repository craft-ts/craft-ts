import {
  assertInInjectionContext,
  DestroyRef,
  EventEmitter,
  inject,
  Injector,
  Signal,
  signal,
} from './host/craft-compat';
import { ɵcreateHostTaggedInjector, ɵHOST_TAG_LIST } from './craft-service';
import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';
import { getCurrentStartCorrelationId } from './correlation-id';
import { ɵinjectAppSnapshotRegistry } from './take-app-snapshot';
import type {
  SERVICE_HELPER_DEPENDENCIES,
  ServiceDependencies,
} from './craft-service';
import {
  createNamedPrimitiveGen,
  type NamedCraftPrimitiveGen,
} from './craft-primitive-gen';
import { yieldableInvocation } from './yieldable';
import { SourceBranded } from './util/util';
import {
  ɵinjectSendContextSession,
  ɵmarkReplayDomEventCaptured,
  ɵreplayScrollAncestors,
  ɵstableReplaySelector,
  ɵwasReplayDomEventCaptured,
} from './send-context-to-ai.tokens';

export type SourceDependency<Name extends string> = {
  [K in Name]: ServiceDependencies<'function', {}>;
};

type SourceDependencyCarrier<Name extends string> = {
  readonly [SERVICE_HELPER_DEPENDENCIES]?: SourceDependency<Name>;
};

export type SourceSubscribe<T> = {
  subscribe: (
    callback: (value: T) => void,
  ) => ReturnType<EventEmitter<T>['subscribe']>;
};

export type SourceInstance<
  T,
  Name extends string = string,
> = SourceDependencyCarrier<Name> & {
  emit: (value: T) => void;
  subscribe: (
    callback: (value: T) => void,
  ) => ReturnType<EventEmitter<T>['subscribe']>;
  asReadonly: () => ReadonlySource$<T, Name>;
  /**
   * @deprecated Use `source$(name, { replay: 1 })` — the replay is then part of
   * the source itself instead of a derived view.
   */
  preserveLastValue: () => PreservedSource$<T, Name>;
  value: Signal<T | undefined>;
};

/**
 * Memory of a source, for late subscribers.
 * - `replay: n` — a new subscriber first receives the last `n` emitted values
 *   (oldest first), then live emissions.
 * - `initial: v` — the source starts holding `v`: `value()` is `v` before any
 *   emission and a new subscriber receives the current value first (implies
 *   `replay >= 1`).
 */
export type SourceOptions<T> = {
  replay?: number;
  initial?: T;
};

/** A source created with `{ initial }`: its `value` signal is never `undefined`. */
export type SourceWithInitial$<T, Name extends string = string> = Omit<
  Source$<T, Name>,
  'value'
> & { value: Signal<T> };

export type Source$<T, Name extends string = string> = SourceInstance<T, Name> &
  NamedCraftPrimitiveGen<Name, SourceInstance<T, Name>>;

export type PreservedSource$<
  T,
  Name extends string = string,
> = SourceDependencyCarrier<Name> & {
  emit: (value: T) => void;
  subscribe: (
    callback: (value: T) => void,
  ) => ReturnType<EventEmitter<T>['subscribe']>;
  asReadonly: () => ReadonlySource$<T, Name>;
  value: Signal<T | undefined>;
};

export type ReadonlySource$<
  T,
  Name extends string = string,
> = SourceDependencyCarrier<Name> & {
  subscribe: (
    callback: (value: T) => void,
  ) => ReturnType<EventEmitter<T>['subscribe']>;
  value: Signal<T | undefined>;
};

/**
 * Creates an event emitter with automatic cleanup and signal-based value tracking.
 *
 * `source$` provides a lightweight event streaming solution that combines event emission,
 * automatic subscription cleanup via `DestroyRef`, and signal-based reactive value tracking.
 *
 * @template T - The type of values emitted by the source
 *
 * @param name - Name matching the variable/property this source is assigned to (used for host
 * tagging and dev-tools snapshot reporting, consistent with `craftComputed`/`craftEffect`)
 *
 * @param options - Memory for late subscribers: `{ replay: n }` replays the last `n`
 * values, `{ initial: v }` seeds the source with `v` (`value()` is never `undefined`,
 * and a new subscriber receives the current value first).
 *
 * @returns {Source$<T>} A source object that is also a named primitive
 * generator. Use it directly with `emit()`/`subscribe()`, or consume it with
 * `yield*` to obtain `{ [name]: source }` and propagate its dependency metadata.
 * - `emit(value: T)` - Emits a value to all subscribers and updates the internal signal
 * - `subscribe(callback: (value: T) => void)` - Subscribes to emissions with automatic cleanup
 * - `value: Signal<T | undefined>` - A read-only signal containing the last emitted value
 * - `asReadonly()` - Returns a read-only version (only `subscribe` and `value`)
 * - `preserveLastValue()` - Deprecated, use `{ replay: 1 }`. Returns a variant that immediately emits the last value to new subscribers
 *
 * @example
 * Yieldable source service
 * ```typescript
 * const { Reset } = craftService(
 *   { name: 'Reset', providedIn: 'global' },
 *   function* () {
 *     yield* source$<void>('reset$');
 *   },
 * );
 *
 * const { reset$ } = yield* Reset();
 * reset$.emit();
 * // A service exposing a single source can also be given to `on$(Reset, ...)`.
 * ```
 *
 * @example
 * Basic usage with state coordination
 * ```typescript
 * import { craftMethod, craftUse, on$, source$, state } from '@craft-ts/core';
 *
 * const reset$ = source$<void>('reset$');
 *
 * // The insertion is a `function*`: it reads `reset$` from the enclosing
 * // scope (`this` is not bound inside it).
 * const counter = craftUse(state('counter', 0, function* ({ set, update }) {
 *   yield* craftMethod('increment', () => update((v) => v + 1));
 *   yield* on$(reset$, () => set(0)); // a listener: never exposed
 * }));
 *
 * craftUse(counter.increment()); // 1
 * reset$.emit(); // counter() === 0
 * ```
 *
 *
 * @example
 * Late subscriber with preserved last value
 * ```typescript
 * const notifications$ = source$<string>('notifications$').preserveLastValue();
 *
 * notifications$.emit('Server started');
 * notifications$.emit('Database connected');
 *
 * // Late subscriber receives the last value immediately
 * notifications$.subscribe((msg) => {
 *   console.log(msg); // 'Database connected'
 * });
 * ```
 *
 * @example
 * Read-only access pattern
 * ```typescript
 * class DataService {
 *   private dataUpdated$ = source$<Data>('dataUpdated$');
 *   readonly dataUpdated = this.dataUpdated$.asReadonly();
 *
 *   updateData(data: Data) {
 *     this.dataUpdated$.emit(data);
 *   }
 * }
 * ```
 *
 * @see {@link https://craft-ts.dev/utils/source$ | source$ documentation}
 */
export function source$<T, Name extends string = string>(
  name: Name,
  options: SourceOptions<T> & { initial: T },
): SourceWithInitial$<T, Name>;
export function source$<T, Name extends string = string>(
  name: Name,
  options?: SourceOptions<T>,
): Source$<T, Name>;
export function source$<T, Name extends string = string>(
  name: Name,
  options: SourceOptions<T> = {},
): Source$<T, Name> {
  assertInInjectionContext(source$);
  const injector = inject(Injector);
  const sourceInjector = ɵcreateHostTaggedInjector(injector, `source:${name}`);

  const sourceRef$ = new EventEmitter<T>();
  const destroyRef = inject(DestroyRef);
  const replayAddress = sourceInjector.get(ɵHOST_TAG_LIST, []).join(' / ');

  const hasInitial = 'initial' in options;
  const replayCapacity = Math.max(
    Math.floor(options.replay ?? 0),
    hasInitial ? 1 : 0,
  );
  const history: T[] = hasInitial ? [options.initial as T] : [];
  let hasEmitted = hasInitial;
  const sourceAsSignal = signal<T | undefined>(options.initial);
  const sendContextSession = ɵinjectSendContextSession();

  const registry = ɵinjectAppSnapshotRegistry();
  if (registry) {
    const from = sourceInjector.get(ɵHOST_TAG_LIST, null) ?? [];
    registry.registerSnapshotReader(
      name,
      from,
      () => {
        let stateSnapshot: unknown;
        try {
          stateSnapshot = sourceAsSignal();
        } catch (error) {
          stateSnapshot = {
            error: error instanceof Error ? error.message : String(error),
          };
        }
        return stateSnapshot;
      },
      destroyRef,
    );
  }

  const subscribeWithReplay = (callback: (value: T) => void) => {
    for (const value of history.slice()) callback(value);
    return sourceRef$.subscribe(callback);
  };

  const emit = (value: T) => {
    if (sendContextSession) {
      if (value instanceof Event && ɵwasReplayDomEventCaptured(value)) {
        // The Craft DOM hook already recorded this exact native event.
      } else if (isReplayableNativeEvent(value)) {
        const target = value.target;
        const selector = ɵstableReplaySelector(target);
        sendContextSession.capture(
          'dom',
          'emitted',
          replayableDomEventDetails(name, value, target, selector),
        );
        ɵmarkReplayDomEventCaptured(value);
      } else {
        const correlationId = getCurrentStartCorrelationId();
        sendContextSession.capture('custom', 'emitted', {
          name,
          payload: value,
          source: 'source$',
          replayAddress,
          ...(correlationId ? { correlationId } : {}),
        });
      }
    }
    hasEmitted = true;
    if (replayCapacity > 0) {
      history.push(value);
      if (history.length > replayCapacity) history.shift();
    }
    sourceRef$.emit(value);
    sourceAsSignal.set(value);
    return yieldableInvocation<never, void>(undefined);
  };

  const source = {
    ...SourceBranded,
    emit,
    subscribe: subscribeWithReplay,
    preserveLastValue: () => {
      // A view over the same source whose late subscribers receive the last
      // emitted value first — nothing when no value was emitted yet.
      const subscribeWithLastValue = (callback: (value: T) => void) => {
        if (hasEmitted) callback(sourceAsSignal() as T);
        return sourceRef$.subscribe(callback);
      };

      return {
        ...SourceBranded,
        emit,
        subscribe: subscribeWithLastValue,
        asReadonly: () => ({
          ...SourceBranded,
          subscribe: subscribeWithLastValue,
          value: sourceAsSignal.asReadonly(),
        }),
        value: sourceAsSignal.asReadonly(),
      };
    },
    value: sourceAsSignal.asReadonly(),
    asReadonly: () => ({
      ...SourceBranded,
      subscribe: subscribeWithReplay,
      value: sourceAsSignal.asReadonly(),
    }),
  } as unknown as SourceInstance<T, Name>;

  ɵregisterCraftReplayMethod(sourceInjector, (_receiver, args) =>
    emit(args[0] as T),
  );

  const generator = createNamedPrimitiveGen(name, source);

  return Object.assign(generator, source) as Source$<T, Name>;
}

function isReplayableNativeEvent(value: unknown): value is Event & {
  target: Element;
} {
  if (!(value instanceof Event) || !(value.target instanceof Element))
    return false;
  return (
    value.type === 'pointerdown' ||
    value.type === 'keydown' ||
    value.type === 'keyup'
  );
}

function replayableDomEventDetails(
  name: string,
  event: Event,
  target: Element,
  selector: string,
) {
  return {
    name,
    source: 'source$',
    payload: {
      action: event.type,
      eventName: event.type,
      interactionName: `${name}:${event.type}`,
      selector,
      ...(event instanceof KeyboardEvent
        ? { key: event.key, code: event.code }
        : {}),
      ...(event instanceof MouseEvent
        ? {
            button: event.button,
            clientX: event.clientX,
            clientY: event.clientY,
          }
        : {}),
      ...(typeof PointerEvent !== 'undefined' && event instanceof PointerEvent
        ? {
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            isPrimary: event.isPrimary,
          }
        : {}),
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      scrollAncestors: ɵreplayScrollAncestors(target),
    },
    targets: [{ tagName: target.tagName, selector }],
  };
}
