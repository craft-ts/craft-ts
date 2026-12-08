import { inject, CraftInjector } from '../host/craft-compat';
import { ɵcreateHostTaggedInjector } from '../craft-service';
import { CraftFieldTree, ɵgetOrCreateDerivedChild } from './craft-field';
import type { FieldLens } from './field-lens';
import {
  buildSubForm,
  type FormWithInsertions,
  type InsertionFormFactoryContext,
  type InsertionsFormFactory,
} from './insert-form-internals';
import {
  markNonYieldableInsertionMethod,
  type NonYieldableInsertionMethod,
} from '../yieldable';
import { rawReactiveValue } from '../reactive-read';
import type { InsertionOutputs } from '../craft-primitive-gen';
import {
  ɵexposeInsertionRecord,
  type ExposeRequestsOf,
  type ɵNestedInsertionYields,
} from '../insertion-expose-record';

type MergeInsertions<
  Insertions extends readonly unknown[],
  Acc = {},
> = Insertions extends readonly [infer Head, ...infer Tail]
  ? MergeInsertions<Tail, Acc & Head>
  : Acc;

type SubFormFieldMethodName<Name extends string> = `select${Capitalize<Name>}`;

type InsertSubFormFieldOutput<
  Sub,
  Name extends string,
  Insertions extends readonly unknown[],
> = {
  [K in SubFormFieldMethodName<Name>]: NonYieldableInsertionMethod<
    [],
    FormWithInsertions<Sub, MergeInsertions<Insertions>>
  >;
};

type InsertSubFormFieldReturn<
  Source,
  Sub,
  Name extends string,
  FormIdentifier extends string | number | unknown,
  Insertions extends readonly unknown[],
  PreviousInsertionsOutputs,
  Yielded = never,
> = InsertionsFormFactory<
  Source,
  FormIdentifier,
  {},
  PreviousInsertionsOutputs,
  | ExposeRequestsOf<InsertSubFormFieldOutput<Sub, Name, Insertions>>
  | ɵNestedInsertionYields<Yielded>
>;

// =====================================================================
//  Public API
// =====================================================================
//
// At most one insertion slot — to compose several insertions, use `craftPipe`
// inside that slot: `insertSubFormField('name', lens, (context) => craftPipe(context, m1, m2))`.

export function insertSubFormField<
  Source,
  Sub,
  const Name extends string,
  FormIdentifier extends string | number | unknown = unknown,
  PreviousInsertionsOutputs = {},
>(
  name: Name,
  lens: FieldLens<Source, Sub>,
): InsertSubFormFieldReturn<
  Source,
  Sub,
  Name,
  FormIdentifier,
  [],
  PreviousInsertionsOutputs
>;
export function insertSubFormField<
  Source,
  Sub,
  const Name extends string,
  FormIdentifier extends string | number | unknown = unknown,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
>(
  name: Name,
  lens: FieldLens<Source, Sub>,
  insertion1: InsertionsFormFactory<
    Sub,
    FormIdentifier,
    {},
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
): InsertSubFormFieldReturn<
  Source,
  Sub,
  Name,
  FormIdentifier,
  [InsertionOutputs<Insertion1Yielded>],
  PreviousInsertionsOutputs,
  Insertion1Yielded
>;

// =====================================================================
//  Implementation
// =====================================================================

export function insertSubFormField(
  name: string,
  lens: FieldLens<unknown, unknown>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  insertion1?: InsertionsFormFactory<any, any, any, any, any>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): InsertionsFormFactory<any, any, any, any, any> {
  const insertions = insertion1 ? [insertion1] : [];
  return function* insertSubFormFieldInsertion(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    context: InsertionFormFactoryContext<any, any, any>,
  ) {
    const injector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      `subForm:${name}`,
    );
    const methodName = `select${name.charAt(0).toUpperCase()}${name.slice(1)}`;

    let cachedForm:
      | FormWithInsertions<unknown, Record<string, unknown>>
      | undefined;

    const buildIfNeeded = () => {
      if (cachedForm) return cachedForm;

      const subField = ɵgetOrCreateDerivedChild(
        context.field as unknown as CraftFieldTree<unknown>,
        name,
        lens,
      ) as CraftFieldTree<unknown>;

      const subState = () => lens.read(rawReactiveValue(context.state)());
      const setSub = (next: unknown) =>
        context.update((curr: unknown) => lens.write(curr, next));

      cachedForm = buildSubForm({
        parentContext: context,
        subField,
        subState,
        setSub,
        insertions: insertions as never,
        injector,
        owner: `insertSubFormField("${name}")`,
      });

      return cachedForm;
    };

    yield* ɵexposeInsertionRecord({
      [methodName]: markNonYieldableInsertionMethod(() => buildIfNeeded()),
    });
  };
}
