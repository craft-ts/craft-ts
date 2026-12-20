/**
 * What an e2e test needs to know to prove a feedback did not move the layout:
 * which loading / reloading feedback was really shown, and by whom.
 *
 * Inert unless the page holds an array at `globalThis.__craftShownFeedback`
 * (a Playwright init script sets it): nothing is allocated or recorded in a
 * normal run. The architecture rule `layout-stable` reads the proofs built on
 * this list — see `expectStableLayout` in `@craft-ts/dev-tools/layout-proof`.
 */
export type ShownAsyncFeedback = {
  /** The component whose template declares the feedback. */
  readonly component: string | undefined;
  /** The declared names of the sources, as the notices carry them. */
  readonly sources: readonly string[];
  readonly phase: 'loading' | 'reloading';
};

type ProbeHost = { __craftShownFeedback?: ShownAsyncFeedback[] };

export function reportShownAsyncFeedback(
  component: string | undefined,
  sources: readonly string[],
  phase: 'loading' | 'reloading',
): void {
  const log = (globalThis as ProbeHost).__craftShownFeedback;
  if (!Array.isArray(log)) return;
  log.push({ component, sources: [...sources], phase });
}
