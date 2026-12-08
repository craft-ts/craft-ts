import { inject, CraftInjector } from '../host/craft-compat';
import { ɵcreateHostTaggedInjector } from '../craft-service';
import type { InsertionOutputs } from '../craft-primitive-gen';
import { ɵexecuteInsertion } from '../insertion-runtime';
import { ɵexposeInsertionRecord } from '../insertion-expose-record';
import type {
  FormWithInsertions,
  InsertionFormFactoryContext,
  InsertionsFormFactory,
} from './insert-form-internals';

declare const formTreeNeedBrand: unique symbol;

/**
 * Phantom-typed marker returned by `formTreeNeed<T>()`. Carries `T` only at
 * the type level so `makeFormTreeInsert` can extract the required parent shape
 * via inference on its branded argument, leaving the insertion-argument
 * generics free to flow contextual types in the usual way.
 */
export type FormTreeNeed<T> = { readonly [formTreeNeedBrand]: T };

export function formTreeNeed<T>(): FormTreeNeed<T> {
  return undefined as unknown as FormTreeNeed<T>;
}

type InsertTreeKey<HostName extends string> = `insert${HostName}Tree`;
type TreeKey<HostName extends string> = `${HostName}Tree`;

type MakeFormTreeInsertReturn<HostName extends string, NeedShape, Yielded> = {
  // The tree's insertion re-exposes what the wrapped insertion yields.
  [K in InsertTreeKey<HostName>]: <
    ParentState extends NeedShape,
    FormIdentifier extends string | number | unknown = unknown,
    PreviousInsertionsOutputs = {},
  >() => InsertionsFormFactory<
    ParentState,
    FormIdentifier,
    {},
    PreviousInsertionsOutputs,
    Yielded
  >;
} & {
  [K in TreeKey<HostName>]: FormWithInsertions<
    NeedShape,
    InsertionOutputs<Yielded>
  >;
};

const FORM_TREE_INSERTION_INVALID_YIELD_ERROR_MESSAGE =
  'makeFormTreeInsert generators can only yield craftService dependencies or exposed dependency helpers.';
const FORM_TREE_INSERTION_APP_START_ERROR_MESSAGE =
  'makeFormTreeInsert generators do not support onAppStart(...).';

// =====================================================================
//  Public API
// =====================================================================
//
// Single insertion slot only — to compose several insertions, use `craftPipe`
// inside that slot: `makeFormTreeInsert('Host', needShape, (context) => craftPipe(context, m1, m2))`.

export function makeFormTreeInsert<
  const HostName extends string,
  NeedShape,
  Insertion1Yielded = never,
>(
  hostName: HostName,
  needShape: FormTreeNeed<NeedShape>,
  insertion1: InsertionsFormFactory<
    NeedShape,
    unknown,
    {},
    {},
    Insertion1Yielded
  >,
): MakeFormTreeInsertReturn<HostName, NeedShape, Insertion1Yielded>;

// =====================================================================
//  Implementation
// =====================================================================

export function makeFormTreeInsert(
  hostName: string,
  _needShape: FormTreeNeed<unknown>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  insertion1: InsertionsFormFactory<any, any, any, any, any>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const factory = () => {
    return function* formTreeInsertion(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      parentContext: InsertionFormFactoryContext<any, any, any>,
    ) {
      const taggedInjector = ɵcreateHostTaggedInjector(
        inject(CraftInjector),
        `formTree:${hostName}`,
      );

      // The wrapped insertion runs under `formTree:<host>`; what it exposes
      // is re-exposed as the tree insertion's own API.
      const exposed = ɵexecuteInsertion(
        insertion1 as (context: unknown) => unknown,
        [
          {
            ...parentContext,
            insertions: {
              ...(parentContext.insertions as Record<string, unknown>),
            } as never,
          },
        ],
        taggedInjector,
        {
          owner: `makeFormTreeInsert("${hostName}")`,
          invalidYieldErrorMessage:
            FORM_TREE_INSERTION_INVALID_YIELD_ERROR_MESSAGE,
          multipleAppStartErrorMessage:
            FORM_TREE_INSERTION_APP_START_ERROR_MESSAGE,
          onAppStartNotSupportedErrorMessage:
            FORM_TREE_INSERTION_APP_START_ERROR_MESSAGE,
        },
      );
      yield* ɵexposeInsertionRecord(exposed);
    };
  };

  return {
    [`insert${hostName}Tree`]: factory,
    [`${hostName}Tree`]: undefined,
  };
}
