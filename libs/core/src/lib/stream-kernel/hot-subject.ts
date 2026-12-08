import { runCraftCleanups } from '../lifecycle';
import {
  notifyException,
  type Observer,
  type StreamObserver,
  type Subscribable,
  type Unsubscribable,
} from './subscribable';

// ---------------------------------------------------------------------------
// The hot multicast kernel behind `subject`/`replaySubject`/`behaviorSubject`
// and `source$`. Not re-exported by the root entry: only the factories in
// `subject.ts` (and `source$`) are public.
//
// Delivery rules, shared by every hot craft source:
// - synchronous, in subscription order;
// - the subscriber list is snapshotted at each notification: a subscriber
//   added during a delivery waits for the next value (or receives it through
//   the replay buffer); one removed during a delivery receives nothing more;
// - a throwing subscriber never deprives the next ones: every subscriber is
//   notified, then the failure is rethrown to the producer (one error as is,
//   several as an `AggregateError`), like `runCraftCleanups`.
// ---------------------------------------------------------------------------

export type HotSubjectOptions = {
  /** Entries older than `windowMs` are not replayed to late subscribers. */
  windowMs?: number;
  /** Clock used for the replay window (defaults to `Date.now`). */
  now?: () => number;
};

type Terminal =
  | { readonly kind: 'complete' }
  | { readonly kind: 'exception'; readonly exception: unknown }
  | { readonly kind: 'error'; readonly error: unknown };

type Entry<T> = { readonly at: number; readonly value: T };

type Registration<T, E> = {
  readonly observer: Partial<StreamObserver<T, E>>;
  active: boolean;
};

export class HotSubject<T, E = never> {
  private registrations: Array<Registration<T, E>> = [];
  private terminal: Terminal | undefined;
  private readonly buffer: Array<Entry<T>> = [];
  private readonly capacity: number;
  private readonly options: HotSubjectOptions;

  constructor(capacity: number, options: HotSubjectOptions = {}) {
    this.capacity = capacity;
    this.options = options;
  }

  get closed(): boolean {
    return this.terminal !== undefined;
  }

  subscribe(observer: Partial<StreamObserver<T, E>>): Unsubscribable {
    const registration: Registration<T, E> = { observer, active: true };
    // Registered before the replay so that a subscriber unsubscribing from
    // inside its replayed `next` stops the replay too.
    if (!this.terminal) this.registrations.push(registration);
    const release = {
      unsubscribe: () => {
        if (!registration.active) return;
        registration.active = false;
        this.registrations = this.registrations.filter(
          (item) => item !== registration,
        );
      },
    };

    for (const entry of this.replayable()) {
      if (!registration.active) return release;
      observer.next?.(entry.value);
    }

    if (this.terminal) {
      registration.active = false;
      this.deliverTerminal(observer, this.terminal);
    }
    return release;
  }

  next(value: T): void {
    if (this.terminal) return;
    this.record(value);
    const registrations = this.registrations.slice();
    runCraftCleanups(
      registrations.map((registration) => () => {
        if (registration.active) registration.observer.next?.(value);
      }),
    );
  }

  exception(exception: E): void {
    this.close({ kind: 'exception', exception });
  }

  error(error: unknown): void {
    this.close({ kind: 'error', error });
  }

  complete(): void {
    this.close({ kind: 'complete' });
  }

  asSubscribable(): Subscribable<T> {
    return {
      subscribe: (observer: Partial<Observer<T>>) => this.subscribe(observer),
    };
  }

  /** Stores `value` for late subscribers without notifying anyone. */
  record(value: T): void {
    if (this.capacity <= 0) return;
    this.buffer.push({ at: this.now(), value });
    if (this.buffer.length > this.capacity) {
      this.buffer.shift();
    }
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private replayable(): readonly Entry<T>[] {
    const windowMs = this.options.windowMs;
    if (windowMs === undefined) return this.buffer.slice();
    const threshold = this.now() - windowMs;
    return this.buffer.filter((entry) => entry.at >= threshold);
  }

  private close(terminal: Terminal): void {
    if (this.terminal) return;
    this.terminal = terminal;
    const registrations = this.registrations;
    this.registrations = [];
    runCraftCleanups(
      registrations.map((registration) => () => {
        if (!registration.active) return;
        registration.active = false;
        this.deliverTerminal(registration.observer, terminal);
      }),
    );
  }

  private deliverTerminal(
    observer: Partial<StreamObserver<T, E>>,
    terminal: Terminal,
  ): void {
    if (terminal.kind === 'complete') {
      observer.complete?.();
    } else if (terminal.kind === 'exception') {
      notifyException(observer, terminal.exception as E);
    } else {
      observer.error?.(terminal.error);
    }
  }
}
