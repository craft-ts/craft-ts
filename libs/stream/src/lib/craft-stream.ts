import {
  DestroyRef,
  CraftInjector,
  runInCraftContext,
  type AnyCraftException,
  type CraftTemporalRuntime,
  type ExtractCraftGenExceptions,
  type StreamObserver,
  type Unsubscribable,
} from '@craft-ts/core';
import {
  ɵinject as inject,
  ɵinjectCraftTemporalRuntime,
  ɵisCraftStream as isCraftStream,
  ɵpipeCraftStream,
  ɵrunCraftCleanups,
  ɵSTREAM_RUN as STREAM_RUN,
  ɵTeardown as Teardown,
  type ɵAnyCraftStream,
  type ɵCraftStream,
  type ɵStreamContext,
  type ɵStreamOperator,
  type ɵStreamRun,
  type ɵStreamSink,
} from '@craft-ts/core/internal';
import { traceStreamRoot } from './stream-trace';

// ---------------------------------------------------------------------------
// The CraftStream carrier.
//
// `CraftStream<A, Y>` is a push stream of `A`. `Y` is the same `Yielded`
// union a `craftGen` program carries: service-dependency requests the stream's
// handlers `yield*`, and `CraftGenExceptionMarker<E>` markers advertising the
// typed exceptions it may terminate with. Operators only ever grow or rewrite
// `Y`, so everything a pipeline needs — and everything that may go wrong — is
// readable off its type at the terminal.
//
// The carrier contract (`CraftStream`, `StreamSink`, `StreamRun`,
// `StreamContext`, `STREAM_RUN`, `Teardown`) lives in `@craft-ts/core`, which
// implements it on `source$` too: a `source$` is a hot `CraftStream`, so every
// operator below accepts it as is. This package re-exports the contract under
// its historical names and owns everything built on it — cold sources,
// operators, terminals, traces.
//
// At runtime the exception channel is a dedicated terminal notification
// (`exception`), distinct from `error` (defects: unexpected throws, which are
// never catchable by `catchTag`).
// ---------------------------------------------------------------------------

// Runtime brand + entry point of every craft stream (`source$` included);
// `isCraftStream` recognises both; `Teardown` is the one-shot cleanup bag that
// makes synchronous sources safe (a `take(1)` can finish inside `subscribe`).
export { isCraftStream, STREAM_RUN, Teardown };

/** The execution context a stream runs in; captured at subscription. */
export type StreamContext = ɵStreamContext;

/** Receiving end of a running stream. Terminal notifications are exclusive. */
export type StreamSink<A> = ɵStreamSink<A>;

export type StreamRun<A> = ɵStreamRun<A>;

/**
 * A push stream of `A` whose `Y` carries its service dependencies and typed
 * exceptions. Cold when built by this package; a `source$` is a hot one.
 */
export type CraftStream<A, Y = never> = ɵCraftStream<A, Y>;

/** A stream-to-stream function: what `.pipe(...)` composes. */
export type StreamOperator<AIn, YIn, AOut, YOut> = ɵStreamOperator<
  AIn,
  YIn,
  AOut,
  YOut
>;

/** Any craft stream, whatever its value and yielded types. */
export type AnyCraftStream = ɵAnyCraftStream;

/** The value type of a stream. */
export type StreamValue<S> = S extends CraftStream<infer A, any> ? A : never;

/** The yielded union (deps, awaits, exception markers) of a stream. */
export type StreamYielded<S> = S extends CraftStream<any, infer Y> ? Y : never;

/** The typed exceptions a stream whose yielded union is `Y` may terminate with. */
export type StreamExceptions<Y> = Extract<
  ExtractCraftGenExceptions<Y>,
  AnyCraftException
>;

/**
 * Builds a stream from a setup function. The sink it hands over is guarded —
 * nothing passes after a terminal notification — and a terminal notification
 * (or an unsubscribe) releases everything the setup registered or returned.
 */
export function createCraftStream<A, Y = never>(
  setup: (
    context: StreamContext,
    sink: StreamSink<A>,
    teardown: Teardown,
  ) => Unsubscribable | void,
): CraftStream<A, Y> {
  const run: StreamRun<A> = (context, downstream) => {
    const teardown = new Teardown();
    let finished = false;

    const finish = (notify: () => void) => {
      if (finished) return;
      finished = true;
      ɵrunCraftCleanups([notify, () => teardown.unsubscribe()]);
    };

    const sink: StreamSink<A> = {
      get closed() {
        return finished || downstream.closed;
      },
      next: (value) => {
        if (!finished) downstream.next(value);
      },
      exception: (exception) => finish(() => downstream.exception(exception)),
      error: (error) => finish(() => downstream.error(error)),
      complete: () => finish(() => downstream.complete()),
    };

    try {
      teardown.add(setup(context, sink, teardown));
    } catch (error) {
      // A terminal callback/cleanup failure must not disappear into a sink
      // which is already closed.
      if (finished) throw error;
      sink.error(error);
    }

    return {
      unsubscribe: () => {
        finished = true;
        teardown.unsubscribe();
      },
    };
  };

  return attachStreamApi<A, Y>(run);
}

function attachStreamApi<A, Y>(run: StreamRun<A>): CraftStream<A, Y> {
  const stream: CraftStream<A, Y> = {
    __craftResourceMethodStream: true,
    [STREAM_RUN]: run,
    subscribe(observer) {
      const context = captureStreamContext();
      return traceStreamRoot(
        context,
        observerToSink(observer),
        'subscribe',
        (sink, ctx) => run(ctx, sink),
      );
    },
    pipe: ((...operators: Array<(stream: AnyCraftStream) => AnyCraftStream>) =>
      ɵpipeCraftStream(stream, operators)) as CraftStream<A, Y>['pipe'],
  };
  return stream;
}

/** Builds a sink from handlers; `closed` tells upstream when to stop producing. */
export function createSink<A>(
  handlers: Omit<StreamSink<A>, 'closed'>,
  closed: () => boolean = () => false,
): StreamSink<A> {
  return {
    get closed() {
      return closed();
    },
    next: handlers.next,
    exception: handlers.exception,
    error: handlers.error,
    complete: handlers.complete,
  };
}

/**
 * Forwards to `sink`, overriding only the given notifications. The result
 * stays `closed` with `sink` (object spread would freeze that flag).
 */
export function forwardSink<A, B = A>(
  sink: StreamSink<B>,
  handlers: Partial<Omit<StreamSink<A>, 'closed'>>,
): StreamSink<A> {
  return {
    get closed() {
      return sink.closed;
    },
    next: handlers.next ?? ((value) => sink.next(value as unknown as B)),
    exception: handlers.exception ?? ((exception) => sink.exception(exception)),
    error: handlers.error ?? ((error) => sink.error(error)),
    complete: handlers.complete ?? (() => sink.complete()),
  };
}

export function observerToSink<A>(
  observer: Partial<StreamObserver<A>>,
): StreamSink<A> {
  return {
    closed: false,
    next: (value) => observer.next?.(value),
    exception: (exception) => {
      if (observer.exception) observer.exception(exception);
      else observer.error?.(exception);
    },
    error: (error) => observer.error?.(error),
    complete: () => observer.complete?.(),
  };
}

// ---------------------------------------------------------------------------
// Context capture.
// ---------------------------------------------------------------------------

export type StreamContextOptions = {
  /** CraftInjector resolving dependencies; defaults to the ambient injection context. */
  readonly injector?: CraftInjector;
  readonly destroyRef?: DestroyRef;
  /** Label shown in stream traces (`provideStreamTrace`). */
  readonly name?: string;
};

/**
 * Builds the context a stream runs in. Outside an injection context and
 * without an explicit injector the context is injector-less: pure streams still
 * run, a handler that `yield*`s a service fails with a clear error.
 */
export function captureStreamContext(
  options: StreamContextOptions = {},
): StreamContext {
  let injector: CraftInjector | undefined = options.injector;
  if (!injector) {
    try {
      injector = inject(CraftInjector, { optional: true }) ?? undefined;
    } catch {
      injector = undefined;
    }
  }

  let destroyRef: DestroyRef | undefined = options.destroyRef;
  if (!destroyRef) {
    try {
      destroyRef = injector
        ? (injector.get(DestroyRef, null) ?? undefined)
        : (inject(DestroyRef, { optional: true }) ?? undefined);
    } catch {
      destroyRef = undefined;
    }
  }

  const resolveTemporal = (): CraftTemporalRuntime =>
    injector
      ? runInCraftContext(injector, () => ɵinjectCraftTemporalRuntime())
      : ɵinjectCraftTemporalRuntime();
  let temporal: CraftTemporalRuntime | undefined;

  return {
    injector,
    destroyRef,
    name: options.name,
    get temporal() {
      return (temporal ??= resolveTemporal());
    },
  };
}
