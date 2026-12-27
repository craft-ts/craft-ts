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

/** The condition of the form that is given its name. */
type NamedCondition = Yieldable<[], unknown, any>;

type Condition<Name extends string> = NamedYieldableValue<Name, () => unknown>;

export interface IfOptions {
  /**
   * Holds the branch the node leaves in reserve instead of destroying it: its
   * DOM leaves the document and its effects stop, and it comes back as it was.
   */
  readonly keepAlive?: boolean;
}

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
>(
  condition: Condition<Name> & ConditionFactory,
  whenTrue: TrueBranch,
  options: IfOptions,
): IfNode<
  Name,
  // The same node as without a false branch and without options.
  CraftNodeChildrenDependencies<ConditionFactory> &
    (BranchDependencies<TrueBranch> | BranchDependencies<undefined>),
  ReturnType<TrueBranch>,
  never,
  CraftNodeChildrenDemandedSources<ConditionFactory>,
  CraftNodeChildrenSettledExceptions<ConditionFactory>
>;

export function ifNode<
  Name extends string,
  ConditionFactory extends NamedCondition,
  TrueBranch extends () => CraftNodeChildren,
>(
  conditionName: Name,
  condition: ConditionFactory,
  whenTrue: TrueBranch,
  options: IfOptions,
): IfNode<
  Name,
  // The same node as without a false branch and without options.
  CraftNodeChildrenDependencies<ConditionFactory> &
    (BranchDependencies<TrueBranch> | BranchDependencies<undefined>),
  ReturnType<TrueBranch>,
  never,
  CraftNodeChildrenDemandedSources<ConditionFactory>,
  CraftNodeChildrenSettledExceptions<ConditionFactory>
>;

export function ifNode<
  Name extends string,
  ConditionFactory extends Condition<Name>,
  TrueBranch extends () => CraftNodeChildren,
  FalseBranch extends (() => CraftNodeChildren) | undefined = undefined,
>(
  condition: Condition<Name> & ConditionFactory,
  whenTrue: TrueBranch,
  whenFalse?: FalseBranch,
  options?: IfOptions,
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
  ConditionFactory extends NamedCondition,
  TrueBranch extends () => CraftNodeChildren,
  FalseBranch extends (() => CraftNodeChildren) | undefined = undefined,
>(
  conditionName: Name,
  condition: ConditionFactory,
  whenTrue: TrueBranch,
  whenFalse?: FalseBranch,
  options?: IfOptions,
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
  whenFalseOrOptions?: (() => CraftNodeChildren) | IfOptions,
  options?: IfOptions,
): never;

export function ifNode(
  conditionOrName: Condition<string> | Yieldable<[], unknown, unknown> | string,
  conditionOrWhenTrue: NamedCondition | (() => CraftNodeChildren),
  whenTrueOrFalse?: (() => CraftNodeChildren) | IfOptions,
  whenFalseOrOptions?: (() => CraftNodeChildren) | IfOptions,
  namedOptions?: IfOptions,
): IfNode<any, any, any, any> {
  const hasExplicitName = typeof conditionOrName === 'string';
  const condition = hasExplicitName ? conditionOrWhenTrue : conditionOrName;
  const whenTrue = hasExplicitName ? whenTrueOrFalse : conditionOrWhenTrue;
  // What follows the true branch: the false branch, or the options.
  const next = hasExplicitName ? whenFalseOrOptions : whenTrueOrFalse;
  const after = hasExplicitName ? namedOptions : whenFalseOrOptions;
  const optionsFirst = typeof next === 'object' && next !== null;
  const falseBranch = optionsFirst ? undefined : next;
  const trailing = optionsFirst ? next : after;
  const options = typeof trailing === 'object' ? trailing : undefined;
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
    ...(options?.keepAlive ? { keepAlive: true as const } : {}),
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
