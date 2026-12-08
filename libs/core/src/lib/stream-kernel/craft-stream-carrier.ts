import type { CraftInjector, DestroyRef } from '../host/craft-compat';
import { runCraftCleanups } from '../lifecycle';
import type { CraftTemporalRuntime } from '../temporal-runtime';
import type { CraftStreamPipe } from './craft-stream-pipe.generated';
import type {
  StreamObserver,
  Subscribable,
  Unsubscribable,
} from './subscribable';

// ---------------------------------------------------------------------------
// The CraftStream carrier — the protocol shared by `source$` (core) and the
// operator library `@craft-ts/stream`.
//
// `CraftStream<A, Y>` is a push stream of `A`. `Y` is the same `Yielded` union
// a `craftGen` program carries: service-dependency requests and
// `CraftGenExceptionMarker<E>` markers for the typed exceptions it may end
// with. Every operator of `@craft-ts/stream` reads its input through
// `[STREAM_RUN]`, so anything implementing this carrier — a cold stream built
// by `createCraftStream`, or a hot `source$` — composes with all of them.
//
// Only the contract lives here: no operator (see `layering.spec.ts`). This
// module is reachable through `@craft-ts/core/internal`, never the root entry.
// ---------------------------------------------------------------------------

declare const STREAM_TYPES: unique symbol;

/** Runtime brand + entry point of every craft stream. */
export const STREAM_RUN = Symbol('craft-stream-run');

/** What a traced root subscription reports (see `provideStreamTrace`). */
export type StreamTraceEvent =
  | Readonly<{ kind: 'subscribe' }>
  | Readonly<{ kind: 'next'; value: unknown; index: number }>
  | Readonly<{ kind: 'exception'; exception: unknown }>
  | Readonly<{ kind: 'error'; error: unknown }>
  | Readonly<{ kind: 'complete' }>
  /** A notification passing a `traceStage(label)` marker inside the pipeline. */
  | Readonly<{
      kind: 'stage';
      stage: string;
      notification: 'next' | 'exception' | 'error' | 'complete';
      value?: unknown;
      index?: number;
    }>
  /** The consumer left before any terminal notification. */
  | Readonly<{ kind: 'unsubscribe' }>;

/** The execution context a stream runs in; captured at subscription. */
export type StreamContext = {
  /** Resolves service dependencies yielded by handlers. */
  readonly injector: CraftInjector | undefined;
  /** Ends the stream's work when its owner is destroyed. */
  readonly destroyRef: DestroyRef | undefined;
  /** Clock for the temporal operators (virtual in tests). */
  readonly temporal: CraftTemporalRuntime;
  /** Label shown in stream traces. */
  readonly name?: string;
  /** Set by a traced root subscription: receives the events of `traceStage` markers. */
  readonly trace?: (event: StreamTraceEvent) => void;
};

/** Receiving end of a running stream. Terminal notifications are exclusive. */
export interface StreamSink<A> {
  /**
   * `true` once this sink — or anything downstream of it — has terminated or
   * unsubscribed. A synchronous source polls it to stop producing early.
   */
  readonly closed: boolean;
  next(value: A): void;
  /** Typed, terminal: an `{ _tag }` exception advertised in the stream's `Y`. */
  exception(exception: unknown): void;
  /** Untyped, terminal: a defect. */
  error(error: unknown): void;
  complete(): void;
}

export type StreamRun<A> = (
  context: StreamContext,
  sink: StreamSink<A>,
) => Unsubscribable;

export interface CraftStream<out A, out Y = never> extends Subscribable<A> {
  /** Runtime marker for use as a resource method stream. */
  readonly __craftResourceMethodStream: true;
  /** Phantom carrier for the value and yielded types — never present at runtime. */
  readonly [STREAM_TYPES]?: { readonly a: A; readonly y: Y };
  /** Structural carrier consumed by core's resource method-stream overloads. */
  readonly __craftResourceMethodStreamTypes?: {
    readonly params: A;
    readonly yielded: Y;
  };
  readonly [STREAM_RUN]: StreamRun<A>;
  readonly pipe: CraftStreamPipe<A, Y>;
  subscribe(observer: Partial<StreamObserver<A>>): Unsubscribable;
}

/** A stream-to-stream function: what `.pipe(...)` composes. */
export type StreamOperator<AIn, YIn, AOut, YOut> = (
  stream: CraftStream<AIn, YIn>,
) => CraftStream<AOut, YOut>;

/** Any craft stream, whatever its value and yielded types. */
export type AnyCraftStream = CraftStream<any, any>;

export function isCraftStream(value: unknown): value is AnyCraftStream {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { [STREAM_RUN]?: unknown })[STREAM_RUN] === 'function'
  );
}

/** The runtime of `.pipe(...)`: applies `operators` left to right. */
export function pipeCraftStream(
  stream: AnyCraftStream,
  operators: ReadonlyArray<(stream: AnyCraftStream) => AnyCraftStream>,
): AnyCraftStream {
  return operators.reduce<AnyCraftStream>(
    (current, operator) => operator(current),
    stream,
  );
}

// ---------------------------------------------------------------------------
// Teardown: a one-shot bag of cleanups. Adding to an already-closed bag runs
// the cleanup at once, which is what makes synchronous sources safe — a
// `take(1)` can finish while `subscribe` has not returned yet. Cleanups run in
// reverse registration order; a failing cleanup never skips the next ones.
// ---------------------------------------------------------------------------

export class Teardown implements Unsubscribable {
  private cleanups: Array<() => void> = [];
  private done = false;

  get closed(): boolean {
    return this.done;
  }

  add(cleanup: (() => void) | Unsubscribable | void | undefined): void {
    if (!cleanup) return;
    const run =
      typeof cleanup === 'function' ? cleanup : () => cleanup.unsubscribe();
    if (this.done) {
      run();
    } else {
      this.cleanups.push(run);
    }
  }

  unsubscribe(): void {
    if (this.done) return;
    this.done = true;
    const cleanups = this.cleanups;
    this.cleanups = [];
    runCraftCleanups(cleanups.reverse());
  }
}
