import type {
  CraftAnswerYields,
  CraftNavigationYieldRequest,
  CraftSyncRefusal,
} from './craft-navigation';
import {
  ɵCRAFT_MAX_REDIRECTS,
  ɵnavigateWhenLoopError,
} from './craft-redirect-limit';
import { ɵinjectCraftRouteActivationTracker } from './craft-route-activation';
import type { CraftRouteLevel } from './craft-route-levels';
import type { CraftRouter, CraftRouterLinkInput } from './craft-router';
import { ɵinjectCraftRouterRuntime } from './craft-router-tokens';
import { executeCraftRouterTrace } from './craft-router-trace';
import { isCraftNotSettled } from './craft-settled';
import { ɵcraftAppState, ɵinjectCraftAppState } from './host/craft-app-state';
import {
  CraftErrorHandler,
  DestroyRef,
  inject,
  type CraftInjector,
} from './host/craft-compat';
import { craftWatch, untracked } from './host/craft-signal';
import { ɵinjectCraftTemporalRuntime } from './temporal-runtime';
import { executeYieldable } from './yieldable';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

/** Where a route goes by itself, or `undefined` while there is no reason to. */
export type CraftNavigateWhenAnswer = CraftRouterLinkInput | undefined;

/**
 * Says where to go from what the services of the route hold. It reads; it
 * navigates nowhere itself.
 */
export type CraftNavigateWhenReaction = () =>
  | CraftNavigateWhenAnswer
  | Generator<unknown, CraftNavigateWhenAnswer, never>;

/**
 * What `navigateWhen` holds: a name for each reason to leave the page. A name
 * may be there without its reaction: it is then skipped.
 */
export type CraftNavigateWhenTable = Readonly<
  Record<string, CraftNavigateWhenReaction | undefined>
>;

/**
 * A reaction runs again each time what it reads changes: it cannot wait, and
 * nobody is there to handle its exceptions. A value that is still loading is
 * fine: it says nothing yet. One property per reaction, for the reason given
 * on `CraftAnswersCheck`.
 */
export type CraftNavigateWhenCheck<Reactions> = {
  [Name in keyof Reactions]: [
    ReactionRefusal<CraftAnswerYields<Reactions[Name]>>,
  ] extends [never]
    ? unknown
    : ReactionRefusal<CraftAnswerYields<Reactions[Name]>>;
};

type ReactionRefusal<Yielded> = unknown extends Yielded
  ? 'The type of this reaction hides what it reads: it could wait or fail. Write it without the annotation, or replace the annotation with "satisfies CraftNavigateWhenReaction"'
  : CheckedReactionRefusal<Yielded>;

type CheckedReactionRefusal<Yielded> =
  | CraftSyncRefusal<
      Yielded,
      'reaction',
      'it runs again each time what it reads changes'
    >
  | (Yielded extends CraftNavigationYieldRequest<infer Name, infer _Data>
      ? `This reaction calls navigate("${Name}"). Return the destination instead: the route goes there`
      : never);

// -----------------------------------------------------------------------------
// Runtime
// -----------------------------------------------------------------------------

/** The page some reactions belong to, as its outlet knows it. */
interface ReactionPage {
  /** Lower for an outer page. */
  readonly rank: number;
  /** Whether its page is the one of the current address, and was let in. */
  readonly isOnScreen: () => boolean;
}

interface Reaction {
  readonly name: string;
  readonly level: CraftRouteLevel;
  readonly page: ReactionPage;
  destination: CraftRouterLinkInput | undefined;
}

/**
 * Automatic navigations closer to each other than this are a chain. A screen
 * that moves on every few seconds is not one.
 */
const CHAIN_GAP_MS = 1000;

/**
 * The reactions of one application. Each outlet has its own pages: which of two
 * reactions goes first, and how many followed each other, is decided here.
 */
const CRAFT_NAVIGATE_WHEN = ɵcraftAppState('CraftNavigateWhen', () => {
  const router = ɵinjectCraftRouterRuntime() as CraftRouter;
  const temporal = ɵinjectCraftTemporalRuntime();
  const errorHandler =
    inject(CraftErrorHandler, { optional: true }) ?? new CraftErrorHandler();
  // For one page, from its outermost route to the leaf, then as they are written.
  const installed = new Set<Reaction>();
  const ready = new Set<Reaction>();
  let scheduled = false;
  let navigating = false;
  let chain: string[] = [];
  let lastAt = 0;

  const events = router.events.subscribe((event) => {
    // Someone else navigates: the chain ends there.
    if (event.type === 'NavigationStart' && !navigating) chain = [];
  });
  // A parent route that stays on screen goes on once the page below it is there.
  const stopFollowing = ɵinjectCraftRouteActivationTracker().subscribe(() =>
    schedule(),
  );
  inject(DestroyRef).onDestroy(() => {
    events.unsubscribe();
    stopFollowing();
    ready.clear();
    installed.clear();
  });

  /** After the change under way has reached every reaction. */
  const schedule = () => {
    if (scheduled || ready.size === 0) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      // The outer page first: a page may be shown before the one around it.
      const [next] = [...installed]
        .filter((reaction) => ready.has(reaction) && reaction.page.isOnScreen())
        .sort((one, other) => one.page.rank - other.page.rank);
      if (!next) return;
      ready.delete(next);
      go(next);
    });
  };

  const go = ({ name, level, destination }: Reaction) => {
    if (!destination) return;
    const url = router.createUrlTree(destination).toString();
    if (url === router.url) {
      schedule();
      return;
    }
    // One change, one departure: what else it made ready lost to this one. A
    // page that stays, around the one left, would send the visitor on again.
    ready.clear();
    const now = temporal.now();
    if (now - lastAt > CHAIN_GAP_MS) chain = [];
    lastAt = now;
    chain.push(`${name} (${url})`);
    if (chain.length > ɵCRAFT_MAX_REDIRECTS) {
      errorHandler.handleError(ɵnavigateWhenLoopError(chain));
      chain = [];
      return;
    }
    navigating = true;
    let held = false;
    try {
      executeCraftRouterTrace(
        level.injector,
        {
          kind: 'routeStage',
          phase: 'run',
          stage: 'navigateWhen',
          reaction: name,
          url,
        },
        () =>
          router.navigate({
            ...destination,
            // Nobody asked for this step: Back must not lead to it.
            replaceUrl: destination.replaceUrl ?? true,
            ɵonHeld: () => (held = true),
          }),
      ).catch((error: unknown) => errorHandler.handleError(error));
      // Not the answer, which waits for the page: what else is ready goes on.
      queueMicrotask(() => {
        // Held by a blocker: the user decides, nothing else takes its place.
        if (held) ready.clear();
        else schedule();
      });
    } finally {
      navigating = false;
    }
  };

  /** Follows one reaction until the handle is destroyed. */
  const install = (reaction: Reaction, read: Reader): { destroy(): void } => {
    /** Set once the page has been seen with no reason to leave it. */
    let armed = false;
    let shown: string | undefined;
    installed.add(reaction);
    const watch = craftWatch(() => {
      // The same page for another order is another arrival.
      const params = JSON.stringify(reaction.level.match().params);
      if (params !== shown) armed = false;
      shown = params;
      const answer = read();
      if (answer === 'unknown') return;
      reaction.destination = answer;
      if (!answer) {
        armed = true;
        ready.delete(reaction);
        return;
      }
      if (!armed) return;
      armed = false;
      ready.add(reaction);
      untracked(schedule);
    });
    return {
      destroy: () => {
        watch.destroy();
        installed.delete(reaction);
        ready.delete(reaction);
      },
    };
  };
  return { install, errorHandler, schedule };
});

/** `'unknown'` while a value it reads is loading: that is not a reason to stay. */
type Reader = () => CraftNavigateWhenAnswer | 'unknown';

function readerOf(
  react: CraftNavigateWhenReaction,
  injector: CraftInjector,
  errorHandler: CraftErrorHandler,
): Reader {
  return () => {
    try {
      return (
        (executeYieldable(react, [], injector) as CraftNavigateWhenAnswer) ??
        undefined
      );
    } catch (error) {
      if (isCraftNotSettled(error)) {
        // Never started, as a payment nobody made: nothing to react to.
        return error.reason === 'idle' ? undefined : 'unknown';
      }
      untracked(() => errorHandler.handleError(error));
      return 'unknown';
    }
  };
}

/** Looks again at the reactions that waited, once their page may be left. */
export function ɵretryNavigateWhen(injector: CraftInjector): void {
  ɵinjectCraftAppState(CRAFT_NAVIGATE_WHEN, injector).schedule();
}

/** Follows the reactions of the routes of a page that has just been shown. */
export function ɵinstallNavigateWhen(
  levels: readonly CraftRouteLevel[],
  page: ReactionPage,
  injector: CraftInjector,
): readonly { destroy(): void }[] {
  return levels.flatMap((level) =>
    Object.entries(level.meta?.navigateWhen ?? {}).flatMap(([name, react]) => {
      if (!react) return [];
      const { install, errorHandler } = ɵinjectCraftAppState(
        CRAFT_NAVIGATE_WHEN,
        injector,
      );
      return install(
        { name, level, page, destination: undefined },
        readerOf(react, level.injector, errorHandler),
      );
    }),
  );
}
