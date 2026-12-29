import type {
  CraftComponentDependencies,
  CraftNavigationHandler,
} from '@craft-ts/core';
import type {
  ɵCraftAnsweredNavigationKeys,
  ɵCraftAnswersRaising,
  ɵCraftNavigationsAskedFromAbove,
  ɵCraftNavigationsOfDeps,
} from '@craft-ts/core/internal';
import {
  ɵpipeableNode,
  type CraftNodeChildren,
  type CraftNodeChildrenDependencies,
  type NavigationsNode,
} from './render/vnode';

type YieldedBy<Handlers> = Handlers[keyof Handlers] extends (
  data: never,
) => infer Answer
  ? Answer extends Generator<infer Yielded, unknown, unknown>
    ? Yielded
    : never
  : never;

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

/**
 * The names of the table no link below has. The table is still any table while
 * its handlers are being typed: nothing to check yet.
 */
type UnknownAnswersCheck<
  Handlers,
  Known extends PropertyKey,
> = string extends keyof Handlers
  ? unknown
  : [Exclude<keyof Handlers, Known>] extends [never]
    ? unknown
    : {
        [Name in Exclude<
          keyof Handlers,
          Known
        >]: `No link below is named "${Name & string}"`;
      };

/** Same reserve while the handlers are being typed. */
type RaisingAnswersCheck<Handlers> = string extends keyof Handlers
  ? unknown
  : [keyof ɵCraftAnswersRaising<Handlers>] extends [never]
    ? unknown
    : ɵCraftAnswersRaising<Handlers>;

/** Same reserve while the handlers are being typed. */
type AskedFromAboveCheck<Handlers, Needs> = string extends keyof Handlers
  ? unknown
  : Needs extends { missingProvider: infer Missing }
    ? [keyof ɵCraftNavigationsAskedFromAbove<Missing, keyof Handlers>] extends [
        never,
      ]
      ? unknown
      : ɵCraftNavigationsAskedFromAbove<Missing, keyof Handlers>
    : unknown;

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
  const Handlers extends Readonly<
    Record<string, CraftNavigationHandler<never>>
  >,
>(
  children: Children,
  handlers: Handlers &
    Partial<NavigationsOfChildren<Children>> &
    UnknownAnswersCheck<Handlers, keyof NavigationsOfChildren<Children>> &
    RaisingAnswersCheck<Handlers> &
    AskedFromAboveCheck<Handlers, NeedsOfChildren<Children>>,
): NavigationsNode<
  WithoutAnswered<
    NeedsOfChildren<Children, YieldedBy<Handlers>>,
    ɵCraftAnsweredNavigationKeys<Handlers>
  >,
  Children
> {
  return ɵpipeableNode({ kind: 'navigations', table: handlers, children });
}
