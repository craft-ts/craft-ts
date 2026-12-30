import type {
  CraftComponentDependencies,
  CraftNavigationHandler,
} from '@craft-ts/core';
import type {
  ɵCraftAnswerChoice,
  ɵCraftAnsweredNavigationKeys,
  ɵCraftAnswersCheck,
  ɵCraftAnswerYields,
  ɵCraftNavigationsAskedFromAbove,
  ɵCraftNavigationsOfDeps,
  ɵCraftRefusedTable,
  ɵCraftTableContext,
  ɵCraftTableRefusal,
} from '@craft-ts/core/internal';
import {
  ɵpipeableNode,
  type CraftNodeChildren,
  type CraftNodeChildrenDependencies,
  type NavigationsNode,
} from './render/vnode';

/** What a component rendering these children, and only them, would need. */
export type NeedsOfChildren<
  Children,
  Yielded = never,
> = CraftComponentDependencies<
  Yielded,
  unknown,
  readonly [],
  {},
  CraftNodeChildrenDependencies<Children>
>;

export type NavigationsOfChildren<Children> = ɵCraftNavigationsOfDeps<
  NeedsOfChildren<Children>
>;

/** The needs, without the navigations answered here. */
type WithoutAnswered<Needs, Answered extends PropertyKey> = Needs extends {
  missingProvider: infer Missing;
}
  ? Omit<Needs, 'missingProvider'> & {
      missingProvider: Omit<Missing, Answered>;
    }
  : never;

/** The names of the table no link below has. */
type UnknownAnswersCheck<Handlers, Known extends PropertyKey> = [
  Exclude<keyof Handlers, Known>,
] extends [never]
  ? unknown
  : {
      [Name in Exclude<
        keyof Handlers,
        Known
      >]: `No link below is named "${Name & string}"`;
    };

type AskedFromAboveCheck<Handlers, Needs> = Needs extends {
  missingProvider: infer Missing;
}
  ? [keyof ɵCraftNavigationsAskedFromAbove<Missing, keyof Handlers>] extends [
      never,
    ]
    ? unknown
    : ɵCraftNavigationsAskedFromAbove<Missing, keyof Handlers>
  : unknown;

/**
 * The table that cannot be read is refused before what it says is checked. The
 * only `string` names left are those of the constraint, which TypeScript shows
 * while the handlers are being typed: nothing to check yet.
 */
type AnswersTableCheck<Handlers, Children> = [
  AnswersRefusal<Handlers, Children>,
] extends [never]
  ? string extends keyof Handlers
    ? unknown
    : UnknownAnswersCheck<Handlers, keyof NavigationsOfChildren<Children>> &
        ɵCraftAnswersCheck<Handlers> &
        AskedFromAboveCheck<Handlers, NeedsOfChildren<Children>>
  : ɵCraftRefusedTable<AnswersRefusal<Handlers, Children>>;

type AnswersRefusal<Handlers, Children> = ɵCraftTableRefusal<
  Handlers,
  ɵCraftAnswerChoice,
  keyof NavigationsOfChildren<Children>
>;

/**
 * Answers navigations of `children` before the route does: a layout answers for
 * its menu, a dialog for its close link. A navigation left out of the table goes
 * on rising to the route.
 *
 * ```ts
 * handleNavigations(ProductCard({ product }), {
 *   openProduct: ({ productId }) => ({ to: 'produit/:productId', params: { productId } }),
 * })
 * ```
 */
export function handleNavigations<
  const Children extends CraftNodeChildren,
  const Handlers extends ɵCraftTableContext<CraftNavigationHandler<never>>,
>(
  children: Children,
  handlers: Handlers &
    // `NoInfer`: the type of an empty table would be lost, and nothing refused.
    NoInfer<
      AnswersTableCheck<Handlers, Children> &
        Partial<NavigationsOfChildren<Children>>
    >,
): NavigationsNode<
  WithoutAnswered<
    NeedsOfChildren<Children, ɵCraftAnswerYields<Handlers[keyof Handlers]>>,
    ɵCraftAnsweredNavigationKeys<Handlers>
  >,
  Children
> {
  return ɵpipeableNode({ kind: 'navigations', table: handlers, children });
}
