/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-explicit-any */
import type {
  InsertionStateFactoryContext,
  InsertionsStateFactory,
} from './query.core';
import {
  insertSelect,
  type InsertSelectYielded,
  type SelectedTarget,
} from './insert-select';
import type { InsertionOutputs } from './craft-primitive-gen';

type ResourceSelectAutoCompleteName<StateType> =
  NoInfer<StateType> extends readonly object[]
    ? string
    : keyof NoInfer<StateType>;

type ResolveResourceState<StateType> = StateType extends readonly unknown[]
  ? StateType
  : StateType extends object
    ? { [Key in keyof StateType]: StateType[Key] }
    : StateType;

type ResourceSelectInsertionReturn<
  ResourceState extends object | undefined,
  Name extends string,
  InsertionOutput,
  PreviousInsertionsOutputs = {},
> = ResourceSelectInsertionFactorySignature<
  ResourceState,
  ResourceState,
  Name,
  InsertionOutput,
  PreviousInsertionsOutputs
> &
  ResourceSelectInsertionFactorySignature<
    object | undefined,
    ResourceState,
    Name,
    InsertionOutput,
    PreviousInsertionsOutputs
  >;

type ResourceSelectInsertionFactorySignature<
  ContextState extends object | undefined,
  OutputState extends object | undefined,
  Name extends string,
  InsertionOutput,
  PreviousInsertionsOutputs,
> = (
  context: Pick<
    InsertionStateFactoryContext<ContextState, PreviousInsertionsOutputs>,
    'state' | 'insertions'
  >,
) => Generator<
  InsertSelectYielded<
    ResolveResourceState<OutputState>,
    Name,
    [InsertionOutput]
  >,
  void,
  unknown
>;

/**
 * Selects a nested property or an item in an array returned by a resource
 * primitive and attaches state-style insertions to that selection.
 *
 * The resource must be non-grouped. Grouped resources expose a collection of
 * resource refs through `resourceById`; selecting inside that collection needs
 * to happen after `select(id)` and is intentionally rejected here rather than
 * receiving an ambiguous state shape.
 *
 * The selected insertion deliberately receives the same context as
 * `insertSelect`: `state`, `set`, `update`, `patch`, and previous insertions.
 * Like any insertion, it is a generator exposing what it yields. The outer
 * resource still keeps its query/mutation/asyncProcess runtime kind for method
 * wrappers.
 */
export function insertSelectResource<
  ResourceState extends object | undefined,
  const Name extends ResourceSelectAutoCompleteName<ResourceState> & string,
  PreviousInsertionsOutputs = {},
  Yielded = never,
>(
  name: Name,
  insertion: InsertionsStateFactory<
    SelectedTarget<ResourceState, Name>,
    {},
    PreviousInsertionsOutputs,
    Yielded
  >,
): ResourceSelectInsertionReturn<
  ResourceState,
  Name,
  InsertionOutputs<Yielded>,
  PreviousInsertionsOutputs
>;

export function insertSelectResource(name: string, insertion: any): any {
  return function* insertSelectResourceInsertion(
    context: any,
  ): Generator<unknown, void, unknown> {
    if (context.resourceById) {
      throw new Error(
        'insertSelectResource does not support grouped resources; select the resource instance first.',
      );
    }

    yield* (insertSelect as any)(
      name,
      insertion,
    )({
      state: context.state,
      set: context.set,
      update: context.update,
      patch:
        context.patch ??
        ((patchFn: (current: unknown) => object) =>
          context.update((current: any) => ({
            ...(current as object),
            ...patchFn(current),
          }))),
      insertions: context.insertions,
      __primitiveKind: context.__primitiveKind,
    } as any);
  };
}

/** Alias semantically scoped to query resources. */
export const insertQuerySelect = insertSelectResource;

/** Alias semantically scoped to mutation resources. */
export const insertMutationSelect = insertSelectResource;

/** Alias semantically scoped to asyncProcess resources. */
export const insertAsyncProcessSelect = insertSelectResource;
