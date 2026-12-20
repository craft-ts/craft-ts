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
});
type Props = { readonly class: typeof fixture.shift };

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
