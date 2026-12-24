/**
 * What each run of a component body creates — effects, queries, states,
 * `onDestroy` callbacks — belongs to that run. The next one replaces it.
 */

import {
  ɵcreatePreparedChildInjector,
  ɵprepareChildInjectorProviders,
  ɵrunCraftCleanups,
} from '@craft-ts/core/internal';
import { type CraftInjector, untracked } from '../../host-runtime';

const PASS_PROVIDERS = ɵprepareChildInjectorProviders([]);

/**
 * One injector per run of the body, below the component's own: a service the
 * body yields is still found, built and kept by the component, only what the
 * body creates itself is released with the run.
 */
export class BodyPasses {
  /** The run on screen. */
  private shown: CraftInjector | undefined;
  /** The last run that failed: released late, see {@link run}. */
  private failed: CraftInjector | undefined;

  /**
   * Runs the body and shows what it returns, then releases the previous run.
   * In that order: until the new children are in place, the old ones may still
   * read the previous run. A run that fails is kept until the next one
   * succeeds or fails: the exception it raised may be read from what it created.
   */
  run<T>(
    owner: CraftInjector,
    body: (injector: CraftInjector) => T,
    show: (rendered: T) => void,
  ): void {
    const pass = ɵcreatePreparedChildInjector(PASS_PROVIDERS, owner);
    try {
      show(body(pass));
    } catch (error) {
      const previous = this.failed;
      this.failed = pass;
      release(previous);
      throw error;
    }
    const { shown, failed } = this;
    this.shown = pass;
    this.failed = undefined;
    release(shown, failed);
  }
}

function release(...passes: (CraftInjector | undefined)[]): void {
  if (passes.every((pass) => pass === undefined)) return;
  untracked(() =>
    ɵrunCraftCleanups(passes.map((pass) => () => pass?.destroy())),
  );
}
