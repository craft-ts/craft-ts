import { craftSignal, type CraftSignal } from '../host/craft-signal';
import { HotSubject } from './hot-subject';
import type {
  StreamObserver,
  Subscribable,
  Unsubscribable,
} from './subscribable';

/**
 * A hot, multicast push source. Delivery is synchronous, in subscription
 * order, and a throwing subscriber never deprives the others: all of them are
 * notified, then the failure is rethrown to the producer. `T` is the value type and `E` the **declared
 * set of typed failures** the producer may raise through {@link Subject.exception}
 * (a union of `{ _tag: ... }` shapes, `never` by default). Defects go through
 * {@link Subject.error} and are never typed.
 */
export interface Subject<T, E = never> extends Subscribable<T> {
  subscribe(observer: Partial<StreamObserver<T, E>>): Unsubscribable;
  next(value: T): void;
  /** Terminates the subject with a typed exception. */
  exception(exception: E): void;
  /** Terminates the subject with a defect. */
  error(error: unknown): void;
  complete(): void;
  readonly closed: boolean;
  /** Hides the producer side: only the read contract is exposed. */
  asSubscribable(): Subscribable<T>;
}

export interface BehaviorSubject<T, E = never> extends Subject<T, E> {
  /** Latest value. */
  readonly value: T;
  /** Reactive read of the latest value. */
  readonly signal: CraftSignal<T>;
}

export interface ReplaySubjectOptions {
  /** Entries older than `windowMs` are not replayed to late subscribers. */
  windowMs?: number;
  /** Clock used for the replay window (defaults to `Date.now`). */
  now?: () => number;
}

class SubjectImpl<T, E> extends HotSubject<T, E> implements Subject<T, E> {}

class BehaviorSubjectImpl<T, E>
  extends SubjectImpl<T, E>
  implements BehaviorSubject<T, E>
{
  private latest: T;
  private readonly latestSignal;

  constructor(initial: T) {
    super(1);
    this.latest = initial;
    this.latestSignal = craftSignal(initial);
    this.record(initial);
  }

  get value(): T {
    return this.latest;
  }

  get signal(): CraftSignal<T> {
    return this.latestSignal;
  }

  override next(value: T): void {
    if (this.closed) return;
    this.latest = value;
    this.latestSignal.set(value);
    super.next(value);
  }
}

/** A hot subject with no memory: late subscribers only see what comes next. */
export function subject<T, E = never>(): Subject<T, E> {
  return new SubjectImpl<T, E>(0);
}

/** A hot subject replaying its last `count` values (optionally time-windowed). */
export function replaySubject<T, E = never>(
  count: number,
  options?: ReplaySubjectOptions,
): Subject<T, E> {
  return new SubjectImpl<T, E>(count, options);
}

/** A hot subject that always holds, and replays, its latest value. */
export function behaviorSubject<T, E = never>(
  initial: T,
): BehaviorSubject<T, E> {
  return new BehaviorSubjectImpl<T, E>(initial);
}
