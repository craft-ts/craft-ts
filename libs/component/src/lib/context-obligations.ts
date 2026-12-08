import type { UnmetRequirements } from '@craft-ts/core';
import type {
  CraftNodeChildren,
  CraftNodeChildrenChannels,
} from './render/vnode';

type UnmetContext<Children> = UnmetRequirements<
  CraftNodeChildrenChannels<Children>
>;

type ContextSatisfied<Children> = [UnmetContext<Children>] extends [never]
  ? unknown
  : { readonly [Message in UnmetContext<Children>]: never };

/**
 * Checks the inferred context requirements of this subtree, without relying on
 * an ancestor outside it. Returns the same children and preserves their type.
 */
export function assertContextSatisfied<
  const Children extends CraftNodeChildren,
>(children: Children & ContextSatisfied<NoInfer<Children>>): Children {
  return children;
}
