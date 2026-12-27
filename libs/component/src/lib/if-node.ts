import { CRAFT_NODE } from './render/vnode';
import { YIELDABLE_VALUE, type NamedYieldableValue } from '@craft-ts/core';
import type { Yieldable } from '@craft-ts/core';
import type {
  CraftNodeChildren,
  CraftNodeChildrenDependencies,
  CraftNodeChildrenDemandedSources,
  CraftNodeChildrenSettledExceptions,
  IfNode,
} from './render/vnode';

type Condition<Name extends string> = NamedYieldableValue<Name, () => unknown>;

type BranchDependencies<Branch> = Branch extends (
  ...args: any[]
) => infer Output
  ? CraftNodeChildrenDependencies<Output>
  : {};

/** Creates a conditionally rendered Craft template block. */
export function ifNode<
  Name extends string,
  ConditionFactory extends Condition<Name>,
  TrueBranch extends () => CraftNodeChildren,
  FalseBranch extends (() => CraftNodeChildren) | undefined = undefined,
>(
  condition: Condition<Name> & ConditionFactory,
  whenTrue: TrueBranch,
  whenFalse?: FalseBranch,
): IfNode<
  Name,
  // The condition is always read: its services add to those of the branches.
  CraftNodeChildrenDependencies<ConditionFactory> &
    (BranchDependencies<TrueBranch> | BranchDependencies<FalseBranch>),
  ReturnType<TrueBranch>,
  FalseBranch extends (...args: any[]) => infer False ? False : never,
  CraftNodeChildrenDemandedSources<ConditionFactory>,
  CraftNodeChildrenSettledExceptions<ConditionFactory>
>;

export function ifNode<
  Name extends string,
  ConditionFactory extends Yieldable<[], unknown, any>,
  TrueBranch extends () => CraftNodeChildren,
  FalseBranch extends (() => CraftNodeChildren) | undefined = undefined,
>(
  conditionName: Name,
  condition: ConditionFactory,
  whenTrue: TrueBranch,
  whenFalse?: FalseBranch,
): IfNode<
  Name,
  CraftNodeChildrenDependencies<ConditionFactory> &
    (BranchDependencies<TrueBranch> | BranchDependencies<FalseBranch>),
  ReturnType<TrueBranch>,
  FalseBranch extends (...args: any[]) => infer False ? False : never,
  CraftNodeChildrenDemandedSources<ConditionFactory>,
  CraftNodeChildrenSettledExceptions<ConditionFactory>
>;

/**
 * Only there to make the refusal readable: a condition that reaches this
 * signature has no name of its own.
 */
export function ifNode(
  condition: Yieldable<[], unknown, unknown> & {
    readonly ERROR_ifNode_condition_has_no_name: "give it one as the first argument: ifNode('name', condition, whenTrue, whenFalse)";
  },
  whenTrue: () => CraftNodeChildren,
  whenFalse?: () => CraftNodeChildren,
): never;

export function ifNode(
  conditionOrName: Condition<string> | Yieldable<[], unknown, unknown> | string,
  conditionOrWhenTrue: Yieldable<[], unknown, any> | (() => CraftNodeChildren),
  whenTrueOrFalse:
    | (() => CraftNodeChildren)
    | (() => CraftNodeChildren)
    | undefined,
  whenFalse?: (() => CraftNodeChildren) | undefined,
): IfNode<any, any, any, any> {
  const hasExplicitName = typeof conditionOrName === 'string';
  const condition = hasExplicitName ? conditionOrWhenTrue : conditionOrName;
  const whenTrue = hasExplicitName ? whenTrueOrFalse : conditionOrWhenTrue;
  const falseBranch = hasExplicitName ? whenFalse : whenTrueOrFalse;
  const conditionName = hasExplicitName
    ? conditionOrName
    : getConditionName(condition);

  if (typeof condition !== 'function' || typeof whenTrue !== 'function') {
    throw new Error('ifNode(...) requires a condition and a true branch.');
  }

  return {
    kind: 'if',
    [CRAFT_NODE]: true,
    condition: condition as () => boolean,
    conditionName,
    whenTrue: whenTrue as () => CraftNodeChildren,
    whenFalse: falseBranch as (() => CraftNodeChildren) | undefined,
  };
}

function getConditionName(condition: unknown): string {
  const conditionName = (
    condition as unknown as {
      readonly [YIELDABLE_VALUE]?: unknown;
    }
  )[YIELDABLE_VALUE];
  if (typeof conditionName !== 'string') {
    throw new Error(
      'ifNode(...) requires a named Craft reactive value as its condition.',
    );
  }
  return conditionName;
}
