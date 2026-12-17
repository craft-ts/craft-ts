import type {
  AnyCraftException,
  CraftGenExceptionMarker,
  CraftPrimitiveGen,
  Signal,
  Subject,
  Subscribable,
  Unsubscribable,
  YieldableReactiveValue,
} from '@craft-ts/core';
import { craftUntracked } from '@craft-ts/core';
import {
  ɵcraftWatch as craftWatch,
  ɵRAW_REACTIVE_VALUE,
} from '@craft-ts/core/internal';
import {
  captureStreamContext,
  createCraftStream,
  isCraftStream,
  observerToSink,
  STREAM_RUN,
  type AnyCraftStream,
  type CraftStream,
  type StreamContextOptions,
} from './craft-stream';
import { traceStreamRoot } from './stream-trace';

/** Emits `values` in order, then completes. */
export function of<A>(...values: A[]): CraftStream<A, never> {
  return createCraftStream<A, never>((_context, sink) => {
    for (const value of values) {
      if (sink.closed) return;
      sink.next(value);
    }
    sink.complete();
  });
}

/** Completes immediately without emitting. */
export function empty(): CraftStream<never, never> {
  return createCraftStream<never, never>((_context, sink) => {
    sink.complete();
  });
}

/** Terminates immediately with a typed exception. */
export function fail<E extends AnyCraftException>(
  exception: E,
): CraftStream<never, CraftGenExceptionMarker<E>> {
  return createCraftStream<never, CraftGenExceptionMarker<E>>(
    (_context, sink) => {
      sink.exception(exception);
    },
  );
}

/**
 * Wraps anything subscribable — an RxJS `Observable`, a core `Subject`, a
 * `Subscribable` of your own. Each subscription to the stream subscribes to
 * `source`.
 *
 * A core `Subject<T, E>` advertises its declared failure set `E`: it becomes
 * the stream's exception type. Any other subscribable has no typed failures —
 * its `error` stays a defect (an `exception` notification, if it sends one, is
 * still forwarded as an exception).
 */
export function fromSubscribable<A, E extends AnyCraftException>(
  source: Subject<A, E>,
): CraftStream<A, [E] extends [never] ? never : CraftGenExceptionMarker<E>>;
export function fromSubscribable<A>(
  source: Subscribable<A>,
): CraftStream<A, never>;
export function fromSubscribable<A>(
  source: Subscribable<A>,
): CraftStream<A, unknown> {
  return createCraftStream((_context, sink) =>
    source.subscribe({
      next: (value) => sink.next(value),
      error: (error) => sink.error(error),
      exception: (exception: unknown) => sink.exception(exception),
      complete: () => sink.complete(),
    } as Parameters<Subscribable<A>['subscribe']>[0]),
  );
}

type SourceRef = {
  subscribe(callback: (value: any) => void): unknown;
};

type SourceValueOf<Ref> = Ref extends {
  subscribe(callback: (value: infer T) => void): unknown;
}
  ? T
  : never;

type PrimitiveYielded<Ref> =
  CraftPrimitiveGen<Ref> extends Generator<infer Yielded, any, any>
    ? Yielded
    : never;

type ReactiveValueOf<Ref> =
  Ref extends YieldableReactiveValue<infer A, string> ? A : never;

/** What a watch reads: a plain signal, or a craft reader carrying its raw one. */
type ReactiveValueSource =
  | Signal<unknown>
  | { readonly [ɵRAW_REACTIVE_VALUE]: Signal<unknown> };

/**
 * Watches a reactive value. A watch is an effect: it runs now, then once per
 * change that survives the batch it is written in — a write of the value it
 * already holds, or a batch that ends where it began, wakes nothing.
 * `emitCurrent` decides whether that first run is delivered.
 */
function watchReactiveValue(
  value: ReactiveValueSource,
  emitCurrent: boolean,
): CraftStream<unknown, unknown> {
  return createCraftStream((_context, sink) => {
    // A craft reader carries the signal it reads; a plain signal is its own.
    const signal =
      ɵRAW_REACTIVE_VALUE in value ? value[ɵRAW_REACTIVE_VALUE] : value;
    let starting = true;
    const watch = craftWatch(() => {
      const next = signal();
      if (starting) {
        starting = false;
        if (!emitCurrent) return;
      }
      craftUntracked(() => sink.next(next));
    });
    return { unsubscribe: () => watch.destroy() };
  });
}

/**
 * Emits the current value of a Craft reactive value on subscription, then each
 * change. Cold: every subscription starts its own watch and sees the value as
 * it is at that moment. Use {@link toChanges} when the current value is not an
 * event.
 */
export function toStream<Ref extends YieldableReactiveValue<unknown, string>>(
  value: Ref,
): CraftStream<ReactiveValueOf<Ref>, PrimitiveYielded<Ref>>;
export function toStream<A>(value: Signal<A>): CraftStream<A, never>;
export function toStream(
  value: ReactiveValueSource,
): CraftStream<unknown, unknown> {
  return watchReactiveValue(value, true);
}

/**
 * Emits each change of a Craft reactive value, and not the value it holds when
 * the subscription starts. Cold, like {@link toStream}: it is the stream to
 * react to "the value became X", where the value it starts with is not a
 * change.
 */
export function toChanges<Ref extends YieldableReactiveValue<unknown, string>>(
  value: Ref,
): CraftStream<ReactiveValueOf<Ref>, PrimitiveYielded<Ref>>;
export function toChanges<A>(value: Signal<A>): CraftStream<A, never>;
export function toChanges(
  value: ReactiveValueSource,
): CraftStream<unknown, unknown> {
  return watchReactiveValue(value, false);
}

/**
 * Lifts a callback-style source into a stream. A `source$` (or its
 * `asReadonly()` view) already *is* a craft stream — pipe it directly
 * (`reset$.pipe(...)`), give it to any operator, `on$` or a resource `method`;
 * `fromSource(source$)` returns it unchanged. The source's service-dependency
 * metadata travels in the stream's type either way.
 */
export function fromSource<Ref extends SourceRef>(
  source: Ref,
): CraftStream<SourceValueOf<Ref>, PrimitiveYielded<Ref>> {
  if (isCraftStream(source)) {
    return source as unknown as CraftStream<
      SourceValueOf<Ref>,
      PrimitiveYielded<Ref>
    >;
  }
  return createCraftStream((_context, sink) => {
    const subscription = source.subscribe((value: unknown) =>
      sink.next(value as SourceValueOf<Ref>),
    );
    return (subscription as Unsubscribable | undefined)?.unsubscribe
      ? (subscription as Unsubscribable)
      : undefined;
  });
}

/**
 * Exposes a stream as a plain `Subscribable` (e.g. to hand it to an RxJS
 * `from(...)`, or to any API that expects the structural contract). The
 * stream's context is captured from `options`, or from the ambient injection
 * context at this call. Exceptions arrive through `exception` when the
 * observer has it, `error` otherwise.
 */
export function toSubscribable<A, Y>(
  stream: CraftStream<A, Y>,
  options?: StreamContextOptions,
): Subscribable<A> {
  const context = captureStreamContext(options);
  return {
    subscribe: (observer) =>
      traceStreamRoot(
        context,
        observerToSink(observer),
        'adapter',
        (sink, ctx) => (stream as AnyCraftStream)[STREAM_RUN](ctx, sink),
      ),
  };
}
