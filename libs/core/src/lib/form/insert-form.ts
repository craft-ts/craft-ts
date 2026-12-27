import {
  computed,
  DestroyRef,
  inject,
  CraftInjector,
  runInCraftContext,
  Signal,
  untracked,
} from '../host/craft-compat';
import { ɵcreateHostTaggedInjector } from '../craft-service';
import {
  InsertionStateFactoryContext,
  InsertionsStateFactory,
} from '../query.core';
import { createCraftFieldTree, CraftFieldTree } from './craft-field';
import {
  craftLinkedSignal,
  type CraftLinkedSignal,
} from '../host/craft-linked-signal';
import {
  createFormExceptions,
  createSubmissionController,
  executeFormInsertions,
  validatedFormValueSymbol,
} from './insert-form-internals';
import type {
  FormWithInsertions,
  InsertionsFormFactory,
  ValidatedFormValue,
} from './insert-form-internals';
import {
  markNonYieldableInsertionMethod,
  yieldableInvocation,
  type NonYieldableInsertionMethod,
} from '../yieldable';
import type { YieldableInsertionWrite } from '../query.core';
import {
  createYieldableReactiveValue,
  rawReactiveValue,
} from '../reactive-read';
import type { InsertionOutputs } from '../craft-primitive-gen';
import {
  ɵexposeInsertionRecord,
  type ExposeRequestsOf,
  type ɵNestedInsertionYields,
} from '../insertion-expose-record';

export { validatedFormValueSymbol } from './insert-form-internals';
export type {
  FormWithInsertions,
  InsertionFormFactoryContext,
  InsertionsFormFactory,
  ValidatedFormValue,
} from './insert-form-internals';

type ExtractItemType<T> = T extends readonly (infer Item)[] ? Item : never;

type InsertFormSimpleOutput<StateType, Insertions> = {
  form: FormWithInsertions<StateType, Insertions>;
};

type InsertFormParallelOutput<StateType, Insertions> = {
  forms: Signal<FormWithInsertions<ExtractItemType<StateType>, Insertions>[]>;
  select: NonYieldableInsertionMethod<
    [formIdentifier: string | number],
    FormWithInsertions<ExtractItemType<StateType>, Insertions> | undefined
  >;
};

type InsertFormSimpleReturn<
  StateType,
  Insertions,
  PreviousInsertionsOutputs,
  Yielded = never,
> = InsertionsStateFactory<
  StateType,
  {},
  PreviousInsertionsOutputs,
  | ExposeRequestsOf<InsertFormSimpleOutput<StateType, Insertions>>
  | ɵNestedInsertionYields<Yielded>
>;

type InsertFormParallelReturn<
  StateType,
  Insertions,
  PreviousInsertionsOutputs,
  Yielded = never,
> = InsertionsStateFactory<
  StateType,
  {},
  PreviousInsertionsOutputs,
  | ExposeRequestsOf<InsertFormParallelOutput<StateType, Insertions>>
  | ɵNestedInsertionYields<Yielded>
>;

type ParallelInsertFormConfig<
  ItemType,
  GroupIdentifier extends string | number,
> = {
  identifier: (context: { item: ItemType; index: number }) => GroupIdentifier;
};

function isParallelInsertFormConfig(
  value: unknown,
): value is ParallelInsertFormConfig<unknown, string | number> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'identifier' in value &&
    typeof (value as ParallelInsertFormConfig<unknown, string | number>)
      .identifier === 'function'
  );
}

function buildSimpleForm<Model>(
  context: InsertionStateFactoryContext<Model, Record<string, unknown>>,
  formInsertions: InsertionsFormFactory<
    Model,
    unknown,
    Record<string, unknown>,
    Record<string, unknown>,
    unknown
  >[],
  inheritedInsertions: Record<string, unknown>,
  injector: CraftInjector,
  formIdentifier: string | number | unknown,
): FormWithInsertions<Model, Record<string, unknown>> {
  const submission = createSubmissionController();
  const rawState = rawReactiveValue(context.state);
  const fieldState = craftLinkedSignal({
    source: rawState,
    computation: (current) => current,
    injector,
  });
  const field = createCraftFieldTree<Model>({
    read: () => rawState(),
    set: (next: Model) => context.set(next),
    asReadonly: () => fieldState,
  });

  const { rawInsertionsOutput, exposedInsertionsOutput } =
    executeFormInsertions(formInsertions, {
      field,
      state: rawState,
      submission,
      set: (newState: Model) => context.set(newState),
      update: (fn: (current: Model) => Model) => context.update(fn),
      patch: (fn: (current: Model) => Partial<Model>) =>
        context.patch(fn as (current: Model) => Partial<Model>),
      inheritedInsertions,
      injector,
      formIdentifier,
    });

  const formExceptions = createFormExceptions(
    rawInsertionsOutput,
    exposedInsertionsOutput,
  );

  const validatedFormValue = computed<ValidatedFormValue<Model>>(() => {
    if (!field.valid()) return undefined;
    const value = field.value() as Model;
    if (value && typeof value === 'object') {
      return Object.assign(value as object, {
        [validatedFormValueSymbol]: true,
      }) as unknown as ValidatedFormValue<Model>;
    }
    return value as ValidatedFormValue<Model>;
  });

  // Merge insertion outputs onto the field tree proxy. We use a wrapping object
  // because the proxy's `set` trap doesn't store new properties on the target.
  // `Object.assign` would not work on the proxy, so we wrap.
  const merged = wrapFieldWithExtras<Model>(field, {
    ...exposedInsertionsOutput,
    ...formExceptions,
    reset: () => {
      submission.reset();
      field.reset();
    },
    hasAttemptedSubmit: submission.hasAttemptedSubmit,
    submitting: submission.submitting,
    isValid: createYieldableReactiveValue(field.valid, 'isValid', {
      primitive: 'form',
      path: 'form.isValid',
    }),
    validatedFormValue,
  });

  return merged as unknown as FormWithInsertions<
    Model,
    Record<string, unknown>
  >;
}

/**
 * Wraps a CraftFieldTree<T> in an outer Proxy that overlays a record of extras
 * (insertion outputs, submit signals, ...) on top. Property reads are checked
 * against the extras first, falling back to the field tree.
 */
function wrapFieldWithExtras<T>(
  field: CraftFieldTree<T>,
  extras: Record<string, unknown>,
): CraftFieldTree<T> {
  return new Proxy(field as unknown as object, {
    get(_target, prop, receiver) {
      if (typeof prop === 'string' && prop in extras) {
        return extras[prop];
      }
      return Reflect.get(field as object, prop, receiver);
    },
    has(_target, prop) {
      if (typeof prop === 'string' && prop in extras) return true;
      return prop in (field as object);
    },
    ownKeys() {
      return [
        ...new Set([
          ...Reflect.ownKeys(field as object),
          ...Object.keys(extras),
        ]),
      ];
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === 'string' && prop in extras) {
        return {
          enumerable: true,
          configurable: true,
          value: extras[prop],
          writable: false,
        };
      }
      return Object.getOwnPropertyDescriptor(field, prop);
    },
  }) as unknown as CraftFieldTree<T>;
}

function findItemIndexByIdentifier<Item>(
  state: readonly Item[],
  formIdentifier: string | number,
  identifier: (context: { item: Item; index: number }) => string | number,
) {
  return state.findIndex((item, index) => {
    return identifier({ item, index }) === formIdentifier;
  });
}

// =====================================================================
//  Public API — overload signatures (simple mode)
// =====================================================================

export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
>(): InsertFormSimpleReturn<StateType, {}, PreviousInsertionsOutputs>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded>,
  PreviousInsertionsOutputs,
  Insertion1Yielded
>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> & InsertionOutputs<Insertion2Yielded>,
  PreviousInsertionsOutputs,
  Insertion1Yielded | Insertion2Yielded
>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded>,
  PreviousInsertionsOutputs,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded
>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion4Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded>,
    Insertion4Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded> &
    InsertionOutputs<Insertion4Yielded>,
  PreviousInsertionsOutputs,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded | Insertion4Yielded
>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion4Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion5Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded>,
    Insertion5Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded> &
    InsertionOutputs<Insertion4Yielded> &
    InsertionOutputs<Insertion5Yielded>,
  PreviousInsertionsOutputs,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion4Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion5Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded>,
    Insertion5Yielded
  >,
  insertion6: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion6Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded> &
      InsertionOutputs<Insertion5Yielded>,
    Insertion6Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded> &
    InsertionOutputs<Insertion4Yielded> &
    InsertionOutputs<Insertion5Yielded> &
    InsertionOutputs<Insertion6Yielded>,
  PreviousInsertionsOutputs,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion4Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion5Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded>,
    Insertion5Yielded
  >,
  insertion6: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion6Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded> &
      InsertionOutputs<Insertion5Yielded>,
    Insertion6Yielded
  >,
  insertion7: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion7Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded> &
      InsertionOutputs<Insertion5Yielded> &
      InsertionOutputs<Insertion6Yielded>,
    Insertion7Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded> &
    InsertionOutputs<Insertion4Yielded> &
    InsertionOutputs<Insertion5Yielded> &
    InsertionOutputs<Insertion6Yielded> &
    InsertionOutputs<Insertion7Yielded>,
  PreviousInsertionsOutputs,
  | Insertion1Yielded
  | Insertion2Yielded
  | Insertion3Yielded
  | Insertion4Yielded
  | Insertion5Yielded
  | Insertion6Yielded
  | Insertion7Yielded
>;
export function insertForm<
  StateType,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
  Insertion5Yielded = never,
  Insertion6Yielded = never,
  Insertion7Yielded = never,
  Insertion8Yielded = never,
>(
  insertion1: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion4Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded>,
    Insertion4Yielded
  >,
  insertion5: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion5Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded>,
    Insertion5Yielded
  >,
  insertion6: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion6Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded> &
      InsertionOutputs<Insertion5Yielded>,
    Insertion6Yielded
  >,
  insertion7: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion7Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded> &
      InsertionOutputs<Insertion5Yielded> &
      InsertionOutputs<Insertion6Yielded>,
    Insertion7Yielded
  >,
  insertion8: InsertionsFormFactory<
    StateType,
    unknown,
    InsertionOutputs<Insertion8Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded> &
      InsertionOutputs<Insertion4Yielded> &
      InsertionOutputs<Insertion5Yielded> &
      InsertionOutputs<Insertion6Yielded> &
      InsertionOutputs<Insertion7Yielded>,
    Insertion8Yielded
  >,
): InsertFormSimpleReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded> &
    InsertionOutputs<Insertion4Yielded> &
    InsertionOutputs<Insertion5Yielded> &
    InsertionOutputs<Insertion6Yielded> &
    InsertionOutputs<Insertion7Yielded> &
    InsertionOutputs<Insertion8Yielded>,
  PreviousInsertionsOutputs
>;

// =====================================================================
//  Public API — overload signatures (parallel mode)
// =====================================================================

export function insertForm<
  StateType extends readonly unknown[],
  GroupIdentifier extends string | number,
  PreviousInsertionsOutputs = {},
>(
  config: ParallelInsertFormConfig<ExtractItemType<StateType>, GroupIdentifier>,
): InsertFormParallelReturn<StateType, {}, PreviousInsertionsOutputs>;
export function insertForm<
  StateType extends readonly unknown[],
  GroupIdentifier extends string | number,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
>(
  config: ParallelInsertFormConfig<ExtractItemType<StateType>, GroupIdentifier>,
  insertion1: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
): InsertFormParallelReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded>,
  PreviousInsertionsOutputs,
  Insertion1Yielded
>;
export function insertForm<
  StateType extends readonly unknown[],
  GroupIdentifier extends string | number,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
>(
  config: ParallelInsertFormConfig<ExtractItemType<StateType>, GroupIdentifier>,
  insertion1: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): InsertFormParallelReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> & InsertionOutputs<Insertion2Yielded>,
  PreviousInsertionsOutputs,
  Insertion1Yielded | Insertion2Yielded
>;
export function insertForm<
  StateType extends readonly unknown[],
  GroupIdentifier extends string | number,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
>(
  config: ParallelInsertFormConfig<ExtractItemType<StateType>, GroupIdentifier>,
  insertion1: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
): InsertFormParallelReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded>,
  PreviousInsertionsOutputs,
  Insertion1Yielded | Insertion2Yielded | Insertion3Yielded
>;
export function insertForm<
  StateType extends readonly unknown[],
  GroupIdentifier extends string | number,
  PreviousInsertionsOutputs = {},
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  Insertion3Yielded = never,
  Insertion4Yielded = never,
>(
  config: ParallelInsertFormConfig<ExtractItemType<StateType>, GroupIdentifier>,
  insertion1: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
  insertion3: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion3Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded>,
    Insertion3Yielded
  >,
  insertion4: InsertionsFormFactory<
    ExtractItemType<StateType>,
    GroupIdentifier,
    InsertionOutputs<Insertion4Yielded>,
    PreviousInsertionsOutputs &
      InsertionOutputs<Insertion1Yielded> &
      InsertionOutputs<Insertion2Yielded> &
      InsertionOutputs<Insertion3Yielded>,
    Insertion4Yielded
  >,
): InsertFormParallelReturn<
  StateType,
  InsertionOutputs<Insertion1Yielded> &
    InsertionOutputs<Insertion2Yielded> &
    InsertionOutputs<Insertion3Yielded> &
    InsertionOutputs<Insertion4Yielded>,
  PreviousInsertionsOutputs
>;

/** Nine insertions or more: says how to combine them. */
export function insertForm<StateType, PreviousInsertionsOutputs = {}>(
  ...insertions: [
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >,
    ...InsertionsFormFactory<
      StateType,
      unknown,
      {},
      PreviousInsertionsOutputs,
      unknown
    >[],
  ]
): 'ERROR: insertForm takes 8 insertions at most — combine them with several yield* selectFormTree(context, …) in one insertion';

// =====================================================================
//  Implementation
// =====================================================================

// oxlint-disable-next-line @typescript-eslint/no-explicit-any
export function insertForm(...args: any[]): any {
  const hasParallelConfig = isParallelInsertFormConfig(args[0]);
  const parallelConfig = hasParallelConfig ? args[0] : undefined;
  const formInsertions = (
    hasParallelConfig ? args.slice(1) : args
  ) as InsertionsFormFactory<
    unknown,
    unknown,
    Record<string, unknown>,
    Record<string, unknown>,
    unknown
  >[];

  return function* insertFormInsertion(
    context: InsertionStateFactoryContext<unknown, Record<string, unknown>>,
  ): Generator<unknown, void, unknown> {
    // Driven by the primitive's insertion runtime: the form is built on this
    // first synchronous segment (inject() available), then exposed.
    yield* ɵexposeInsertionRecord(buildInsertForm(context));
  };

  function buildInsertForm(
    context: InsertionStateFactoryContext<unknown, Record<string, unknown>>,
  ): Record<string, unknown> {
    const inheritedInsertions =
      (context.insertions as Record<string, unknown> | undefined) ?? {};
    const formInjector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      'form',
    );

    if (!parallelConfig) {
      const form = buildSimpleForm<unknown>(
        context,
        formInsertions,
        inheritedInsertions,
        formInjector,
        undefined,
      );
      return { form };
    }

    type ParallelEntry = {
      formIdentifier: string | number;
      form: FormWithInsertions<unknown, Record<string, unknown>>;
      itemState: CraftLinkedSignal<unknown>;
      itemInjector: CraftInjector;
    };

    const formsByIdentifier = new Map<string | number, ParallelEntry>();
    const identifier = parallelConfig.identifier;
    const evictEntry = (formIdentifier: string | number): void => {
      const entry = formsByIdentifier.get(formIdentifier);
      entry?.itemState.destroy();
      if (entry && !entry.itemInjector.destroyed) {
        entry.itemInjector.destroy();
      }
      formsByIdentifier.delete(formIdentifier);
    };

    const selectItem = (formIdentifier: string | number) => {
      const currentState = rawReactiveValue(context.state)();
      if (!Array.isArray(currentState)) return undefined;
      const index = findItemIndexByIdentifier(
        currentState,
        formIdentifier,
        identifier,
      );
      if (index === -1) return undefined;
      return currentState[index];
    };

    const setItem = (formIdentifier: string | number, nextItem: unknown) => {
      context.update((currentState: unknown) => {
        if (!Array.isArray(currentState)) return currentState;
        const index = findItemIndexByIdentifier(
          currentState,
          formIdentifier,
          identifier,
        );
        if (index === -1) return currentState;
        const nextState = [...currentState];
        nextState[index] = nextItem;
        return nextState;
      });
      return nextItem;
    };

    const getOrCreateEntry = (
      formIdentifier: string | number,
    ): ParallelEntry => {
      const existing = formsByIdentifier.get(formIdentifier);
      if (existing) return existing;

      const itemState = craftLinkedSignal({
        source: () => selectItem(formIdentifier),
        computation: (current) => current,
        injector: formInjector,
      });
      const itemContext: InsertionStateFactoryContext<
        unknown,
        Record<string, unknown>
      > = {
        state: createYieldableReactiveValue(itemState, 'state', {
          primitive: 'form',
          path: `form.${String(formIdentifier)}.state`,
        }),
        set: (next: unknown) => {
          setItem(formIdentifier, next);
          return yieldableInvocation(next);
        },
        update: (fn: (curr: unknown) => unknown) => {
          const next = fn(selectItem(formIdentifier));
          setItem(formIdentifier, next);
          return yieldableInvocation(next);
        },
        patch: (fn: (curr: unknown) => Partial<unknown>) => {
          const curr = selectItem(formIdentifier);
          const partial = fn(curr);
          const next =
            curr && typeof curr === 'object' && !Array.isArray(curr)
              ? { ...(curr as object), ...partial }
              : partial;
          setItem(formIdentifier, next);
          return yieldableInvocation(next);
        },
        insertions: inheritedInsertions as Record<string, unknown> as never,
      };

      // Per-item tagged injector so DI inside this entry is scoped under
      // `form/<identifier>`, mirroring the pattern in `insertSelect`.
      const itemInjector = ɵcreateHostTaggedInjector(
        formInjector,
        `formItem:${formIdentifier}`,
      ) as CraftInjector;
      // `getOrCreateEntry` runs in the `formsSignal` computation, so
      // `ɵcreateHostTaggedInjector` cannot see an ambient DestroyRef.
      // Bind remaining rows to the form injector so host teardown
      // destroys them even when they were never evicted.
      formInjector.get(DestroyRef).onDestroy(() => {
        if (!itemInjector.destroyed) {
          itemInjector.destroy();
        }
      });

      // `buildSimpleForm` may create effects (e.g. via insertFormSubmit). When
      // `getOrCreateEntry` is invoked from within a reactive context (such as
      // the `linkedSignal` below), where effect creation is forbidden.
      // We wrap construction in `untracked` to detach from the surrounding
      // reactive context.
      const form = untracked(() =>
        runInCraftContext(itemInjector, () =>
          buildSimpleForm(
            itemContext,
            formInsertions,
            inheritedInsertions,
            itemInjector,
            formIdentifier,
          ),
        ),
      );
      const entry: ParallelEntry = {
        formIdentifier,
        form,
        itemState,
        itemInjector,
      };
      formsByIdentifier.set(formIdentifier, entry);
      return entry;
    };

    const formsSignal = craftLinkedSignal({
      source: () => rawReactiveValue(context.state)(),
      injector: formInjector,
      computation: (currentState) => {
        if (!Array.isArray(currentState)) {
          for (const cachedId of [...formsByIdentifier.keys()]) {
            evictEntry(cachedId);
          }
          return [] as ParallelEntry[];
        }

        const seen = new Set<string | number>();
        const entries = currentState.map((item, index) => {
          const id = identifier({ item, index });
          if (seen.has(id)) {
            throw new Error(
              `Duplicate form identifier "${String(id)}" in state.`,
            );
          }
          seen.add(id);
          return getOrCreateEntry(id);
        });

        for (const cachedId of [...formsByIdentifier.keys()]) {
          if (!seen.has(cachedId)) evictEntry(cachedId);
        }

        return entries;
      },
    });

    return {
      forms: computed(() => formsSignal().map((entry) => entry.form)),
      select: markNonYieldableInsertionMethod(
        (formIdentifier: string | number) => {
          const selected = formsSignal().find(
            (entry) => entry.formIdentifier === formIdentifier,
          );
          return selected?.form;
        },
      ),
    };
  }
}
