import {
  craftNodeDirective,
  craftUntracked,
  executeYieldable,
  type CraftCallbackYields,
  type CraftNodeDirective,
  type CraftNodeDirectiveYieldsCarrier,
} from '@craft-ts/core';
import {
  ɵinjectCraftNodeEffectFactoryIn,
  type ɵCraftNodeDirectiveReadsCarrier,
} from '@craft-ts/core/internal';
import {
  ɵattachWhenLive,
  ɵemit,
  ɵisServer,
  ɵobserverOf,
} from './element-directive';
import {
  ɵobserveVisibility,
  type CraftVisibilityOptions,
  type ɵIntersectionObserverConstructor,
} from './element-visibility';

/**
 * Calls `onReachEnd` when its element, placed after the last item, comes into
 * view.
 *
 * While `reachEndEnabled` is false nothing is observed. When it becomes true
 * again the element is measured anew, so a list that is still too short asks for
 * more and a list that has grown past the view does not. Make it false while a
 * load runs: it is what lets the next one be asked for, and it is what stops
 * them when there is nothing left.
 *
 * One call per appearance: nothing repeats while the element stays in view and
 * the condition stays true.
 *
 * ```ts
 * div({}).pipe(
 *   reachEnd({ reachEndEnabled: () => true, onReachEnd: () => undefined }),
 * );
 * ```
 */
export function reachEnd<
  ReachResult,
  EnabledResult extends
    | boolean
    | Generator<unknown, boolean, unknown> = boolean,
>(
  options: Omit<CraftVisibilityOptions, 'threshold'> &
    Readonly<{
      /** Read reactively; true when absent. */
      reachEndEnabled?: () => EnabledResult;
      onReachEnd: (element: Element) => ReachResult;
    }>,
): CraftNodeDirective<Readonly<Record<never, never>>> &
  CraftNodeDirectiveYieldsCarrier<CraftCallbackYields<ReachResult>> &
  ɵCraftNodeDirectiveReadsCarrier<CraftCallbackYields<EnabledResult>> {
  return craftNodeDirective('reachEnd', [], (context) => {
    if (ɵisServer()) return;
    const { element, injector } = context;
    const Observer = ɵobserverOf<ɵIntersectionObserverConstructor>(
      'IntersectionObserver',
      element,
    );
    if (!Observer) return;
    const nodeEffect = ɵinjectCraftNodeEffectFactoryIn(injector);
    const enabled = () =>
      options.reachEndEnabled
        ? executeYieldable(options.reachEndEnabled, [], injector) === true
        : true;

    return ɵattachWhenLive(() => {
      let stop: (() => void) | undefined;
      const observe = () => {
        let wasVisible = false;
        return ɵobserveVisibility(
          'reachEnd',
          Observer,
          element,
          options,
          ({ isVisible }) => {
            const entered = isVisible && !wasVisible;
            wasVisible = isVisible;
            // The condition may have changed before the effect has run.
            if (entered && craftUntracked(enabled))
              ɵemit(context, 'reachEnd', {}, options.onReachEnd, [element]);
          },
        );
      };
      const effect = nodeEffect('reachEnd', () => {
        if (enabled()) stop ??= craftUntracked(observe);
        else {
          stop?.();
          stop = undefined;
        }
      });
      return () => {
        effect.destroy();
        stop?.();
      };
    });
  });
}
