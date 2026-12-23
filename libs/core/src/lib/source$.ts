import {
  assertInCraftContext,
  DestroyRef,
  inject,
  CraftInjector,
  Signal,
  signal,
} from './host/craft-compat';
import { ɵcreateHostTaggedInjector, ɵHOST_TAG_LIST } from './craft-service';
import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';
import { getCurrentStartCorrelationId } from './correlation-id';
import { ɵinjectAppSnapshotRegistry } from './take-app-snapshot';
import type {
  ServiceHelperDependencies,
  ServiceDependencies,
} from './craft-service';
import {
  createNamedPrimitiveGen,
  type NamedCraftPrimitiveGen,
  type ServiceTrackedDepsRequest,
} from './craft-primitive-gen';
import { yieldableInvocation } from './yieldable';
import { SourceBranded } from './util/util';
import { ɵinjectDebugSessionRecorder } from './debug-session-recorder';
import {
  ɵmarkReplayDomEventCaptured,
  ɵreplayScrollAncestors,
  ɵstableReplaySelector,
  ɵwasReplayDomEventCaptured,
} from './replay-dom-selector';
import {
  pipeCraftStream,
  STREAM_RUN,
  type AnyCraftStream,
  type CraftStream,
  type StreamRun,
} from './stream-kernel/craft-stream-carrier';
import { HotSubject } from './stream-kernel/hot-subject';
import type {
  StreamObserver,
  Unsubscribable,
} from './stream-kernel/subscribable';

export type SourceDependency<Name extends string> = {
  [K in Name]: ServiceDependencies<'function', {}>;
};

export type SourceDependencyCarrier<Name extends string> =
  ServiceHelperDependencies<SourceDependency<Name>>;

export type SourceSubscribe<T> = {
  subscribe: SourceSubscribeFn<T>;
};

/**
 * `subscribe` of a source: a plain callback (`(value) => void`) or a stream
 * observer (`{ next, complete }`). Both share the replay buffer, and both are
 * released when the source's owner is destroyed (`complete` is then sent).
 */
export type SourceSubscribeFn<T> = {
  (callback: (value: T) => void): Unsubscribable;
  (observer: Partial<StreamObserver<T>>): Unsubscribable;
};

/**
 * What a source contributes to the `Yielded` union of a stream pipeline or of
 * a resource trigger built on it: its dependency on the service declaring it
 * (the same map `on$(source, ...)` folds into its host).
 */
export type SourceStreamYielded<Name extends string> =
  ServiceTrackedDepsRequest<SourceDependency<Name>>;

/**
 * The stream face of a source: a `source$` *is* a hot `CraftStream`, so every
 * `@craft-ts/stream` operator, `on$`, and the `method` of a query, mutation or
 * asyncProcess consume it directly — no adapter.
 */
type SourceStream<T, Name extends string> = {
  subscribe: SourceSubscribeFn<T>;
} & CraftStream<T, SourceStreamYielded<Name>>;

export type SourceInstance<
  T,
  Name extends string = string,
> = SourceDependencyCarrier<Name> &
  SourceStream<T, Name> & {
    emit: (value: T) => void;
    asReadonly: () => ReadonlySource$<T, Name>;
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

export type ReadonlySource$<
  T,
  Name extends string = string,
> = SourceDependencyCarrier<Name> &
  SourceStream<T, Name> & {
    value: Signal<T | undefined>;
  };

/**
 * Default of `Name` in `source$`: a call that writes `T` but not `Name`
 * (`source$<string>('query$')`) gets no name inference — TypeScript infers no
 * type argument once one is written — so the name would widen to `string` and
 * a service would drop the source from its API. The default turns that into a
 * type error on the name argument instead.
 */
export type SourceNameNotInferred =
  "source$<T>(name) cannot infer the name: write source$<T, 'name'>('name'), or source$('name') for a source without payload";

/**
 * Creates an event emitter with automatic cleanup and signal-based value tracking.
 *
 * `source$` provides a lightweight event streaming solution that combines event emission,
 * automatic subscription cleanup via `DestroyRef`, and signal-based reactive value tracking.
 *
 * @template T - The type of values emitted by the source (`void` when omitted)
 * @template Name - The literal name. Inferred when no type argument is written
 * (`source$('reset$')`); written next to `T` otherwise
 * (`source$<string, 'query$'>('query$')`) — TypeScript does not infer it once
 * `T` is explicit, and a service only exposes a source with a literal name.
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
 * - `emit(value: T)` - Updates `value()`, then notifies every subscriber synchronously
 *   (ignored once the owner is destroyed)
 * - `subscribe(callback | observer)` - Subscribes to emissions; the source's owner
 *   destruction completes every subscriber
 * - `value: Signal<T | undefined>` - A read-only signal containing the last emitted value
 * - `asReadonly()` - Returns a read-only version (no `emit`)
 * - `pipe(...operators)` - A source is a hot `CraftStream`: `@craft-ts/stream`
 *   operators, `on$` and the `method` of a query/mutation/asyncProcess take it
 *   as is
 *
 * @example
 * Yieldable source service
 * ```typescript
 * const { Reset } = craftService(
 *   { name: 'Reset', providedIn: 'global' },
 *   function* () {
 *     yield* source$('reset$');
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
 * const reset$ = source$('reset$');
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
 * Late subscriber with the last value replayed
 * ```typescript
 * const notifications$ = source$<string, 'notifications$'>('notifications$', {
 *   replay: 1,
 * });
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
 *   private dataUpdated$ = source$<Data, 'dataUpdated$'>('dataUpdated$');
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
export function source$<T = void, Name extends string = SourceNameNotInferred>(
  name: Name,
  options: SourceOptions<T> & { initial: T },
): SourceWithInitial$<T, Name>;
export function source$<T = void, Name extends string = SourceNameNotInferred>(
  name: Name,
  options?: SourceOptions<T>,
): Source$<T, Name>;
export function source$<T, Name extends string>(
  name: Name,
  options: SourceOptions<T> = {},
): Source$<T, Name> {
  assertInCraftContext(source$);
  const { readonlySource, emit } = buildSource<T, Name>(name, options);
  const source = {
    ...readonlySource,
    emit: (value: T) => emit(value),
    asReadonly: () => readonlySource,
  } satisfies SourceInstance<T, Name>;

  return Object.assign(createNamedPrimitiveGen(name, source), source);
}

type SourceGroupInstance<
  T,
  Name extends string,
  Member extends string,
> = ReadonlySource$<T, Name> & {
  readonly asReadonly: () => ReadonlySource$<T, Name>;
} & { readonly [K in Member]: (value: T) => void };

/** A single hot stream with one named emitter per point of origin. */
export type SourceGroup$<
  T,
  Name extends string,
  Member extends string,
> = SourceGroupInstance<T, Name, Member> &
  NamedCraftPrimitiveGen<Name, SourceGroupInstance<T, Name, Member>>;

const RESERVED_GROUP_MEMBERS = [
  '',
  'emit',
  'asReadonly',
  'subscribe',
  'pipe',
  'value',
  'then',
  'next',
  'return',
  'throw',
  'constructor',
  '__proto__',
  'prototype',
  'toString',
  'toLocaleString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
  '__craftResourceMethodStream',
] as const;

type ReservedGroupMember = (typeof RESERVED_GROUP_MEMBERS)[number];

/**
 * A source whose emissions are named after why they happen. Each member is an
 * emitter (`group$.boxMoved(patches)`); subscribers, `on$` and stream operators
 * read the group as one source and receive the payload as is, without any
 * envelope. The group has no generic `emit`.
 *
 * Pair it with the `craft-ts/no-multiple-source-emissions` Oxlint rule: every
 * `source$` and every group member is called from a single place in the code.
 *
 * @example
 * ```typescript
 * const localPatches$ = sourceGroup$<PatchBatch>()('localPatches$', [
 *   'boxSelected',
 *   'boxMoved',
 * ]);
 *
 * localPatches$.boxSelected(selectionPatches); // in select
 * localPatches$.boxMoved(movePatches); // in dragTo
 *
 * yield* on$(localPatches$, (patches) => applyPatches(patches));
 * ```
 */
export function sourceGroup$<T = void>() {
  return <
    const Name extends string,
    const Members extends readonly [string, ...string[]],
  >(
    name: Name,
    members: Members &
      (Extract<Members[number], ReservedGroupMember> extends never
        ? unknown
        : never),
    options: SourceOptions<T> = {},
  ): SourceGroup$<T, Name, Members[number]> => {
    assertInCraftContext(sourceGroup$);
    const seen = new Set<string>(RESERVED_GROUP_MEMBERS);
    for (const member of members) {
      if (seen.has(member))
        throw new TypeError(
          `Invalid or duplicate member '${member}' in source group '${name}'.`,
        );
      seen.add(member);
    }
    const { readonlySource, emit } = buildSource<T, Name>(name, options);
    const writers = Object.fromEntries(
      members.map((member) => [member, (value: T) => emit(value, member)]),
    ) as unknown as {
      readonly [K in Members[number]]: (value: T) => void;
    };
    const group = {
      ...readonlySource,
      asReadonly: () => readonlySource,
      ...writers,
    };
    return Object.assign(createNamedPrimitiveGen(name, group), group);
  };
}

function buildSource<T, Name extends string>(
  name: Name,
  options: SourceOptions<T>,
) {
  const injector = inject(CraftInjector);
  const sourceInjector = ɵcreateHostTaggedInjector(injector, `source:${name}`);

  const destroyRef = inject(DestroyRef);
  const replayAddress = sourceInjector.get(ɵHOST_TAG_LIST, []).join(' / ');

  const hasInitial = 'initial' in options;
  const replayCapacity = Math.max(
    Math.floor(options.replay ?? 0),
    hasInitial ? 1 : 0,
  );
  // The hot kernel shared with `subject`/`replaySubject`: synchronous
  // delivery in subscription order, snapshot of the subscribers at each
  // emission, every subscriber notified even when one throws.
  const hub = new HotSubject<T>(replayCapacity);
  if (hasInitial) hub.record(options.initial as T);
  const sourceAsSignal = signal<T | undefined>(options.initial);
  const sendContextSession = ɵinjectDebugSessionRecorder();
  // The source lives as long as its owner: destroying it completes every
  // subscriber (stream pipelines built on it complete too) and later
  // emissions are ignored.
  destroyRef.onDestroy(() => hub.complete());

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

  const subscribe = ((
    target: ((value: T) => void) | Partial<StreamObserver<T>>,
  ): Unsubscribable =>
    hub.subscribe(
      typeof target === 'function' ? { next: target } : target,
    )) as SourceSubscribeFn<T>;

  const run: StreamRun<T> = (_context, sink) =>
    hub.subscribe({
      // A synchronous consumer (`take(1)`) may close during the replay.
      next: (value) => {
        if (!sink.closed) sink.next(value);
      },
      complete: () => sink.complete(),
    });

  const emit = (value: T, member?: string) => {
    if (hub.closed) return yieldableInvocation<never, void>(undefined);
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
          ...(member === undefined ? {} : { member }),
          payload: value,
          source: 'source$',
          replayAddress,
          ...(correlationId ? { correlationId } : {}),
        });
      }
    }
    // `value()` already holds the emitted value when subscribers run.
    sourceAsSignal.set(value);
    hub.next(value);
    return yieldableInvocation<never, void>(undefined);
  };

  const readonlySource: ReadonlySource$<T, Name> & {
    readonly __craftResourceMethodStream: true;
  } = {
    ...SourceBranded,
    __craftResourceMethodStream: true as const,
    [STREAM_RUN]: run,
    subscribe,
    value: sourceAsSignal.asReadonly(),
    pipe: (...operators: Array<(stream: AnyCraftStream) => AnyCraftStream>) =>
      pipeCraftStream(readonlySource as unknown as AnyCraftStream, operators),
  };

  ɵregisterCraftReplayMethod(sourceInjector, (_receiver, args) =>
    emit(args[0] as T),
  );
  return { readonlySource, emit };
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
