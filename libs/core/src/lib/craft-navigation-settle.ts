import { ɵcraftIsDrawing } from './craft-drawing';
import { ɵCRAFT_MAX_REDIRECTS } from './craft-redirect-limit';
import { ɵcraftIsRouteStep } from './craft-route-step';
import { ɵcraftAppState } from './host/craft-app-state';

/** One `navigate()` or `navigateByUrl()` whose answer is not given yet. */
export interface ɵCraftNavigationWait {
  /** The address asked for, without its anchor. */
  readonly address: string;
  /** What the answer will be: the router and the outlets set it to `false`. */
  value: boolean;
  /** An outlet that waited for the page is gone, and none has taken over. */
  abandoned?: boolean;
  readonly answer: Promise<boolean>;
  readonly resolve: (value: boolean) => void;
}

/** An address as two waits are compared: its anchor names the same page. */
export function ɵcraftPageAddress(url: string): string {
  const { pathname, search } = new URL(
    `http://craft${url.startsWith('/') ? '' : '/'}${url}`,
  );
  return `${pathname}${search}`;
}

function createWait(address: string): ɵCraftNavigationWait {
  let resolve!: (value: boolean) => void;
  const answer = new Promise<boolean>((done) => (resolve = done));
  return { address, value: true, answer, resolve };
}

/** What an application does with its wait. */
export interface ɵCraftNavigationSettle {
  readonly pending: ɵCraftNavigationWait | null;
  /** The router has stopped with the application: nothing is left to tell. */
  readonly destroyed: boolean;
  redirections: string[];
  readonly returns: readonly string[];
  newRow(): void;
  /** Calls `then`, once, when nothing is on the way any more. */
  atRest(then: () => void): void;
  admit(url: string): void;
  redirect(url: string): string[];
  refuse(url: string): void;
  backTo(outlet: number, url: string): string | undefined;
  watch(
    read: () => unknown,
    tracker: {
      subscribeWaiting(listener: (waiting: boolean) => void): () => void;
    },
  ): () => void;
  handled(value: unknown): void;
  fail(wait?: ɵCraftNavigationWait | null): void;
  close(value: boolean): void;
  abandon(wait: ɵCraftNavigationWait | null): void;
  resume(wait: ɵCraftNavigationWait | null): void;
  allows(
    url: string,
    shown: () => string,
    report: (error: Error) => void,
    answers: ɵCraftNavigationWait | null | undefined,
  ): boolean;
  begin(
    url: string,
    shown: string,
    answers: ɵCraftNavigationWait | null | undefined,
  ): () => Promise<boolean>;
}

/**
 * The one wait under way of an application. It ends once the router has handled
 * the address it shows and nothing holds any more, at the next navigation, or
 * with the application.
 */
function createCraftNavigationSettle(): ɵCraftNavigationSettle {
  let pending: ɵCraftNavigationWait | null = null;
  let waiting = false;
  let scheduled = false;
  let destroyed = false;
  /** Absent while nothing matches the addresses: nobody would ever answer. */
  let location: (() => unknown) | undefined;
  /** The location the router has handled last. */
  let handled: unknown;
  /** The navigations route steps have called without the router resting. */
  let inARow = 0;
  // What the outlets share, so that refusals that send from one to another end:
  // the addresses admitted and not refused since, then the addresses redirected
  // from and gone back to: a row of refusals, until the router rests or the
  // browser or the application navigates.
  let admitted: string[] = [];
  const redirections: string[] = [];
  const returns: string[] = [];
  // Redirecting twice from one address goes round: from then on a layout
  // admitted on the way ends nothing.
  const redirected = new Set<string>();
  let goesRound = false;
  const clearRow = (): void => {
    redirections.length = 0;
    returns.length = 0;
  };
  const newRow = (): void => {
    clearRow();
    redirected.clear();
    goesRound = false;
  };

  const close = (value: boolean) => {
    const wait = pending;
    pending = null;
    wait?.resolve(value);
  };
  const idle = () => !waiting && handled === location?.();
  /** What is to be done once nothing is on the way any more. */
  const atRest = new Set<() => void>();
  /**
   * A microtask later: a redirection, or a refusal that goes back, holds nothing
   * for an instant between two addresses.
   */
  const check = () => {
    const row = redirected.size + redirections.length + returns.length;
    if ((!pending && !inARow && !row && !atRest.size) || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!idle()) return;
      inARow = 0;
      newRow();
      if (pending) close(pending.value && !pending.abandoned);
      for (const then of atRest) {
        // One that navigates leaves the others to the next rest.
        if (!idle()) break;
        atRest.delete(then);
        then();
      }
    });
  };

  return {
    get pending() {
      return pending;
    },
    get destroyed() {
      return destroyed;
    },
    redirections,
    returns: returns as readonly string[],
    newRow,
    atRest(then: () => void): void {
      atRest.add(then);
      check();
    },
    admit(url: string): void {
      admitted = [...admitted.filter((other) => other !== url), url].slice(
        -ɵCRAFT_MAX_REDIRECTS,
      );
      // Another page than those of the row ends it.
      if (
        !goesRound &&
        !redirections.includes(url) &&
        !returns.some((back) => back.endsWith(` ${url}`))
      )
        clearRow();
    },
    /** Records a redirection from `url`; returns those of the row. */
    redirect(url: string): string[] {
      goesRound ||= redirected.has(url);
      redirected.add(url);
      redirections.push(url);
      return redirections;
    },
    refuse(url: string): void {
      admitted = admitted.filter((other) => other !== url);
    },
    /**
     * Where `outlet` goes back to for `url`: there once, then, if that refusal
     * brings it back again, to the last other address admitted.
     */
    backTo(outlet: number, url: string): string | undefined {
      const been = (to: string) => returns.includes(`${outlet} ${to}`);
      const back = been(url)
        ? admitted.filter((other) => !been(other)).pop()
        : url;
      if (back !== undefined) returns.push(`${outlet} ${back}`);
      return back;
    },
    watch(
      read: () => unknown,
      tracker: {
        subscribeWaiting(listener: (waiting: boolean) => void): () => void;
      },
    ): () => void {
      location = read;
      destroyed = false;
      const stop = tracker.subscribeWaiting((value) => {
        waiting = value;
        if (!value) check();
      });
      return () => {
        stop();
        location = undefined;
        destroyed = true;
        close(false);
      };
    },
    handled(value: unknown): void {
      handled = value;
      check();
    },
    /** `wait`: only if the failure is about the one under way. */
    fail(wait: ɵCraftNavigationWait | null = pending): void {
      if (wait && wait === pending) wait.value = false;
    },
    close,
    abandon(wait: ɵCraftNavigationWait | null): void {
      if (wait) wait.abandoned = true;
    },
    resume(wait: ɵCraftNavigationWait | null): void {
      if (wait) wait.abandoned = false;
    },
    /**
     * Bounds the navigations that guards and `redirectTo` functions call one
     * after the other: two that send to each other would do it forever. The row
     * ends once the router rests, or at a navigation called from anywhere else,
     * so that someone who asks again and again is never counted.
     */
    allows(
      url: string,
      shown: () => string,
      report: (error: Error) => void,
      answers: ɵCraftNavigationWait | null | undefined,
    ): boolean {
      // A navigation of the application, even of a step, is not a way back.
      if (answers === undefined) returns.length = 0;
      if (!ɵcraftIsRouteStep()) {
        // A page being drawn, or the redirection a guard answers with, may be
        // a turn of the same loop.
        if (!ɵcraftIsDrawing() && answers === undefined) {
          inARow = 0;
          newRow();
        }
        return true;
      }
      // Going where the router already is starts nothing again.
      if (url === shown()) return true;
      inARow++;
      if (inARow === ɵCRAFT_MAX_REDIRECTS + 1) {
        report(
          new Error(
            `[craft router] The navigation to "${url}" is ignored: ${ɵCRAFT_MAX_REDIRECTS} navigations in a row were called by guards and redirectTo functions, and none came to an end. Until the router rests, those they call are ignored, without another report. Return the redirection from the guard or redirectTo instead of navigating from it.`,
          ),
        );
      }
      return inARow <= ɵCRAFT_MAX_REDIRECTS;
    },
    /**
     * A navigation to `url` starts, `shown` being the address of the router.
     * Returns what to call once the address is written: it gives the answer.
     * `answers` is the wait of the activation a guard answers for.
     */
    begin(
      url: string,
      shown: string,
      answers: ɵCraftNavigationWait | null | undefined,
    ): () => Promise<boolean> {
      const now = (value: boolean) => () => Promise.resolve(value);
      if (!location) return now(!destroyed);
      if (answers !== undefined) {
        // Another activation sends the visitor elsewhere.
        if (answers !== pending) close(false);
        return now(true);
      }
      const address = ɵcraftPageAddress(url);
      // Already on the way: the first call keeps the outcome. A guard that
      // waited for its own page would never be answered otherwise.
      if (
        pending &&
        (address === pending.address || address === ɵcraftPageAddress(shown))
      ) {
        return now(false);
      }
      close(false);
      const wait = createWait(address);
      pending = wait;
      return () => {
        if (pending === wait && idle()) close(wait.value && !wait.abandoned);
        return wait.answer;
      };
    },
  };
}

export const ɵCRAFT_NAVIGATION_SETTLE = ɵcraftAppState(
  'CraftNavigationSettle',
  createCraftNavigationSettle,
);
