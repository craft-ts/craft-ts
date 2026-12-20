import {
  ɵinjectAsyncTimings,
  ɵinjectCraftTemporalRuntime,
} from '@craft-ts/core/internal';
import type {
  AsyncTimings,
  CraftTemporalRuntime,
  TemporalTaskHandle,
} from '@craft-ts/core';
import type { RenderContext } from './render/interpreter/render-context';
import {
  DestroyRef,
  inject,
  runInCraftContext,
  signal,
  type CraftInjector,
} from './host-runtime';

/**
 * When the indicator of an async source is shown: right away, or with the
 * « smart loading » tiers of `provideAsyncTimings` (the default).
 */
export type AsyncTiming = 'smart' | 'immediate';

/** The activity an indicator can announce. */
export type AsyncActivity = 'loading' | 'reloading';

/** What an indicator should show right now. */
export interface AsyncPresenceView {
  /** The activity to show, `undefined` while nothing should be on screen. */
  readonly kind: AsyncActivity | undefined;
  /** The source has been busy for longer than `slow`. Only while shown. */
  readonly slow: boolean;
  /**
   * The indicator stands in for content, and its minimum time has not run out:
   * the content must not show yet.
   */
  readonly holding: boolean;
}

export interface AsyncPresenceOptions {
  readonly injector: CraftInjector;
  /** `immediate`: no `after`; the minimum time still applies. */
  readonly immediate: boolean;
  /**
   * Whether showing a `loading` indicator withholds the content for its
   * minimum time: true when the indicator replaces the content.
   */
  readonly replacesContent: boolean;
  /**
   * Server rendering, hydration: no timers, no delay, no minimum. What is
   * rendered is what the page was, not a wait to smooth out.
   */
  readonly bypass: () => boolean;
  /**
   * Told the moment content must start / stop being withheld — from the timer
   * itself, not from the next render, so the content cannot slip through
   * between the indicator appearing and the reader noticing.
   */
  readonly onHold?: (holding: boolean) => void;
}

const HIDDEN: AsyncPresenceView = {
  kind: undefined,
  slow: false,
  holding: false,
};

/**
 * The shown phase of one async indicator, as a function of the real activity
 * of its sources — the three tiers of smart loading, on Craft's own clock
 * (`temporalRuntime`, virtual under replay, faked in tests).
 *
 * - the indicator appears once the activity has lasted `after` ms (never, if
 *   it ended before);
 * - once shown, it stays `minimum` ms at least — and, when it replaces content,
 *   holds that content back for as long;
 * - `slow` ms after the activity started, the view turns `slow`.
 *
 * It owns **timers, not animation**: a timer only bumps a version signal, and
 * the reader — an effect of the renderer — derives the view again. Nothing is
 * driven frame by frame; the CSS owns every transition.
 *
 * The phases are decided by events (a timer fired), not by comparing clocks,
 * so a coarse or virtual clock cannot disagree with its own timers.
 */
export class AsyncPresence {
  private readonly version = signal(0);
  private readonly runtime: CraftTemporalRuntime;
  private readonly timings: AsyncTimings;
  private readonly options: AsyncPresenceOptions;
  private readonly destroyRef: InstanceType<typeof DestroyRef> | undefined;

  private active: AsyncActivity | undefined;
  private shown = false;
  private shownKind: AsyncActivity | undefined;
  private holdsContent = false;
  private minimumElapsed = true;
  private slowElapsed = false;
  private showTimer: TemporalTaskHandle | undefined;
  private minimumTimer: TemporalTaskHandle | undefined;
  private slowTimer: TemporalTaskHandle | undefined;
  private destroyed = false;
  private holdingNow = false;

  constructor(options: AsyncPresenceOptions) {
    this.options = options;
    const injector = options.injector;
    this.runtime = runInCraftContext(injector, ɵinjectCraftTemporalRuntime);
    this.timings = runInCraftContext(injector, ɵinjectAsyncTimings);
    // Whoever owns the injector going away takes the timers with it.
    this.destroyRef = runInCraftContext(injector, () =>
      inject(DestroyRef, { optional: true }),
    ) as InstanceType<typeof DestroyRef> | undefined;
  }

  /**
   * Reads the view for the current activity. Reactive on the timers only: call
   * it from the effect that renders the indicator, with the activity that
   * effect just computed.
   */
  read(activity: AsyncActivity | undefined): AsyncPresenceView {
    this.version();
    if (this.destroyed) return HIDDEN;
    const bypass = this.options.bypass();

    if (activity !== undefined) {
      if (this.active === undefined) this.start(activity, bypass);
      this.active = activity;
      if (this.shown) this.shownKind = activity;
    } else {
      if (this.active !== undefined) this.stop();
      if (this.shown && (this.minimumElapsed || bypass)) this.hide();
    }

    if (!this.shown) return HIDDEN;
    return {
      kind: this.shownKind,
      slow: this.slowElapsed && this.active !== undefined,
      holding: this.holdingNow,
    };
  }

  private setHolding(holding: boolean): void {
    if (holding === this.holdingNow) return;
    this.holdingNow = holding;
    this.options.onHold?.(holding);
  }

  destroy(): void {
    this.destroyed = true;
    this.setHolding(false);
    this.showTimer?.cancel();
    this.minimumTimer?.cancel();
    this.slowTimer?.cancel();
  }

  private start(activity: AsyncActivity, bypass: boolean): void {
    this.active = activity;
    if (bypass) {
      if (!this.shown) this.show(activity, true);
      return;
    }
    if (!this.shown) {
      if (this.options.immediate || this.timings.after <= 0) {
        this.show(activity, false);
      } else {
        this.showTimer = this.after(this.timings.after, () => {
          this.showTimer = undefined;
          if (this.active !== undefined) this.show(this.active, false);
        });
      }
    }
    this.slowElapsed = false;
    this.slowTimer = this.after(this.timings.slow, () => {
      this.slowTimer = undefined;
      this.slowElapsed = true;
    });
  }

  private stop(): void {
    this.active = undefined;
    this.showTimer?.cancel();
    this.showTimer = undefined;
    this.slowTimer?.cancel();
    this.slowTimer = undefined;
    this.slowElapsed = false;
  }

  private show(activity: AsyncActivity, bypass: boolean): void {
    this.shown = true;
    this.shownKind = activity;
    this.holdsContent =
      !bypass && activity === 'loading' && this.options.replacesContent;
    this.minimumElapsed = bypass || this.timings.minimum <= 0;
    if (!this.minimumElapsed) {
      this.minimumTimer = this.after(this.timings.minimum, () => {
        this.minimumTimer = undefined;
        this.minimumElapsed = true;
        this.setHolding(false);
      });
    }
    this.setHolding(this.holdsContent && !this.minimumElapsed);
  }

  private hide(): void {
    this.shown = false;
    this.shownKind = undefined;
    this.holdsContent = false;
    this.setHolding(false);
    this.minimumTimer?.cancel();
    this.minimumTimer = undefined;
  }

  /** A timer of Craft's clock that, once run, makes the reader derive again. */
  private after(ms: number, run: () => void): TemporalTaskHandle {
    return this.runtime.schedule(
      () => {
        if (this.destroyed) return;
        run();
        this.version.update((value) => value + 1);
      },
      ms,
      {
        kind: 'async-presence',
        owner: 'craft-async-presence',
        ...(this.destroyRef ? { destroyRef: this.destroyRef } : {}),
      },
    );
  }
}

/**
 * Server rendering and hydration show what the page was: no delay, no timer, no
 * minimum. What is rendered is not a wait to smooth out.
 */
export function bypassesTiming(context: RenderContext): boolean {
  if (context.ssr !== undefined) return true;
  return (
    context.mode === 'hydrate' &&
    context.hydration !== undefined &&
    !context.hydration.finished
  );
}
