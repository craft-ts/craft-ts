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
import { ɵpushDismissLayer } from './dismiss-layers';
import { ɵattachWhenLive, ɵemit, ɵisServer } from './element-directive';

export type CraftDismissal = Readonly<{
  /** A press released outside the element, or the Escape key. */
  reason: 'escape' | 'outside';
  event: Event;
}>;

/**
 * Calls `onDismiss` when the person presses outside its element or presses
 * Escape. It only asks: closing is up to the application.
 *
 * Nested menus: Escape reaches the one on top; a press dismisses every layer
 * above the one it lands in, so all of them when it lands in none. Put the
 * button that toggles a menu inside the dismissable element, or its press counts
 * as outside.
 *
 * A press inside an iframe is not seen: its document is another one.
 *
 * ```ts
 * div({}).pipe(dismissable({ onDismiss: ({ reason }) => reason }));
 * ```
 */
export function dismissable<
  DismissResult,
  EnabledResult extends
    | boolean
    | Generator<unknown, boolean, unknown> = boolean,
>(
  options: Readonly<{
    /** Read reactively; true when absent. */
    dismissEnabled?: () => EnabledResult;
    onDismiss: (dismissal: CraftDismissal, element: Element) => DismissResult;
  }>,
): CraftNodeDirective<Readonly<Record<never, never>>> &
  CraftNodeDirectiveYieldsCarrier<CraftCallbackYields<DismissResult>> &
  ɵCraftNodeDirectiveReadsCarrier<CraftCallbackYields<EnabledResult>> {
  return craftNodeDirective('dismissable', [], (context) => {
    if (ɵisServer()) return;
    const { element, injector } = context;
    const nodeEffect = ɵinjectCraftNodeEffectFactoryIn(injector);
    const enabled = () =>
      options.dismissEnabled
        ? executeYieldable(options.dismissEnabled, [], injector) === true
        : true;

    return ɵattachWhenLive(() => {
      let remove: (() => void) | undefined;
      const push = () =>
        ɵpushDismissLayer({
          element,
          dismiss: (reason, event) =>
            ɵemit(context, 'dismiss', { reason }, options.onDismiss, [
              { reason, event },
              element,
            ]),
        });
      const effect = nodeEffect('dismissable', () => {
        if (enabled()) remove ??= craftUntracked(push);
        else {
          remove?.();
          remove = undefined;
        }
      });
      return () => {
        effect.destroy();
        remove?.();
      };
    });
  });
}
