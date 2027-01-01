import { DestroyRef, inject } from './host/craft-compat';
import {
  craftBatch,
  craftComputed,
  craftSignal,
  type CraftSignal,
} from './host/craft-signal';
import {
  isYieldableReactiveValue,
  rawReactiveValue,
  type YieldableReactiveValue,
} from './reactive-read';
import type { CraftNavigationExtras } from './craft-router-tokens';
import type { ɵCraftReplay } from './host/craft-router-runtime';

/** The attempt to leave that {@link CraftNavigationBlockerOptions.when} is asked about. */
export interface CraftNavigationAttempt {
  /** The address aimed at; absent when the tab is closed or reloaded. */
  readonly url?: string;
}

/** What {@link CraftRouter.block} needs to know to keep the user on the page. */
export interface CraftNavigationBlockerOptions {
  /**
   * Asked on every attempt to leave the current page (a link, `navigate`, the
   * browser Back/Forward buttons and, unless `beforeUnload` is `false`, closing
   * or reloading the tab). `true` blocks it. It may read signals, or be the
   * reader of a `state` or a `craftComputed`.
   */
  readonly when:
    | ((attempt: CraftNavigationAttempt) => boolean)
    | YieldableReactiveValue<boolean>;
  /** Also ask the browser to confirm closing or reloading the tab while `when()` holds (default `true`). */
  readonly beforeUnload?: boolean;
}

/**
 * Handle returned by {@link CraftRouter.block}: render a Stay / Leave
 * confirmation from `status` and `next`, then call `reset()` (stay) or
 * `proceed()` (leave). Disposed with the component or service that created it.
 */
export interface CraftNavigationBlocker {
  /** `'blocked'` while a navigation is held waiting for `proceed()` / `reset()`. */
  readonly status: CraftSignal<'idle' | 'blocked'>;
  /** The URL the held navigation was heading to. */
  readonly next: CraftSignal<string | null>;
  /**
   * Agree to leave. The held navigation goes through once every blocker holding
   * it has agreed, and resolves like the navigation would have; `false` while
   * another one still holds it.
   */
  proceed(): Promise<boolean>;
  /** Drop the held navigation and stay on the page. */
  reset(): void;
  /** Stop blocking. The other blockers keep holding. */
  dispose(): void;
}

function asks(
  { when }: CraftNavigationBlockerOptions,
  attempt: CraftNavigationAttempt,
): boolean {
  return isYieldableReactiveValue(when)
    ? rawReactiveValue(when)()
    : when(attempt);
}

type Held = {
  readonly url: string;
  readonly extras: CraftNavigationExtras | undefined;
  readonly by: ReadonlySet<Entry>;
  /** Set for a held Back or Forward: the move to make again. */
  readonly replay: ɵCraftReplay | undefined;
};

type Entry = {
  readonly options: CraftNavigationBlockerOptions;
  readonly blocker: CraftNavigationBlocker;
};

export interface CraftNavigationGate {
  block(options: CraftNavigationBlockerOptions): CraftNavigationBlocker;
  /** Whether a navigation to `url` is held (and recorded) rather than allowed. */
  hold(
    url: string,
    extras?: CraftNavigationExtras,
    replay?: ɵCraftReplay,
  ): boolean;
  /** Drops the held navigation, whoever holds it. */
  release(): void;
  dispose(): void;
}

/**
 * The blockers of one router. `go` performs a navigation without asking the
 * blockers again (used by `proceed()`); `win` receives the `beforeunload`
 * listener (none on the server).
 */
export function createCraftNavigationGate(
  go: (
    url: string,
    extras?: CraftNavigationExtras,
    replay?: ɵCraftReplay,
  ) => Promise<boolean>,
  win: Window | undefined,
): CraftNavigationGate {
  const entries = new Set<Entry>();
  const held = craftSignal<Held | null>(null);

  const onBeforeUnload = (event: BeforeUnloadEvent): void => {
    for (const { options } of entries) {
      if (options.beforeUnload !== false && asks(options, {})) {
        event.preventDefault();
        // Legacy browsers only show their prompt when `returnValue` is set.
        event.returnValue = '';
        return;
      }
    }
  };
  win?.addEventListener('beforeunload', onBeforeUnload);

  return {
    dispose() {
      win?.removeEventListener('beforeunload', onBeforeUnload);
      entries.clear();
    },
    release() {
      held.set(null);
    },
    hold(url, extras, replay) {
      const by = new Set(
        [...entries].filter(({ options }) => asks(options, { url })),
      );
      if (by.size === 0) return false;
      held.set({ url, extras, by, replay });
      return true;
    },
    block(options) {
      const mine = () => held()?.by.has(entry) === true;
      const blocker: CraftNavigationBlocker = {
        status: craftComputed(() => (mine() ? 'blocked' : 'idle')),
        next: craftComputed(() => (mine() ? held()!.url : null)),
        proceed() {
          const current = held();
          if (!mine() || !current) return Promise.resolve(false);
          const others = new Set(
            [...current.by].filter(
              (other) =>
                other !== entry && asks(other.options, { url: current.url }),
            ),
          );
          if (others.size > 0) {
            held.set({ ...current, by: others });
            return Promise.resolve(false);
          }
          held.set(null);
          return go(current.url, current.extras, current.replay);
        },
        reset() {
          if (mine()) held.set(null);
        },
        dispose() {
          craftBatch(() => {
            entries.delete(entry);
            const current = held();
            if (!current?.by.has(entry)) return;
            const others = new Set(
              [...current.by].filter((other) => other !== entry),
            );
            held.set(others.size > 0 ? { ...current, by: others } : null);
          });
        },
      };
      const entry: Entry = { options, blocker };
      entries.add(entry);
      try {
        inject(DestroyRef).onDestroy(() => blocker.dispose());
      } catch {
        // Created outside an injection context: the caller disposes it.
      }
      return blocker;
    },
  };
}
