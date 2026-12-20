import { asyncSlot, craftStyles } from '@craft-ts/style';
import { div } from '../index';
import type {
  CraftNodeChildren,
  CraftNodeChildrenHandledExceptionCodes,
  CraftNodeDependencies,
  ElementNode,
} from './render/vnode';

const fixture = craftStyles('asyncSlotFixture', {
  shift: [asyncSlot.shift('fixture: this spec is not about layout')],
  overlay: [asyncSlot.overlay],
});
type Props = { readonly class: typeof fixture.shift };
type OverlayProps = { readonly class: typeof fixture.overlay };

/**
 * Puts a feedback where a template may show one. For the specs whose subject is
 * not layout: `craftComponent` refuses an `asyncStateNode` without a slot, and
 * the slot they would otherwise each declare is not what they test.
 *
 * The result is typed as `div({ class }, child)` would be; the generic call
 * cannot be inferred inside a generic function, hence the explicit type.
 */
export const slotted = <const Child extends CraftNodeChildren>(
  child: Child,
): ElementNode<
  CraftNodeDependencies<Props, Child>,
  'div',
  Props,
  Child,
  string | undefined,
  string,
  CraftNodeChildrenHandledExceptionCodes<Child>,
  never
> => div({ class: fixture.shift }, child as never) as never;

/** Like {@link slotted}, with an `asyncSlot.overlay`: the feedback lies over. */
export const overlaid = <const Child extends CraftNodeChildren>(
  child: Child,
): ElementNode<
  CraftNodeDependencies<OverlayProps, Child>,
  'div',
  OverlayProps,
  Child,
  string | undefined,
  string,
  CraftNodeChildrenHandledExceptionCodes<Child>,
  never
> => div({ class: fixture.overlay }, child as never) as never;
