import {
  DestroyRef,
  CraftInjector,
  inject,
  isSignal,
  runInCraftContext,
  untracked,
} from './host/craft-compat';
import { untilDestroyed } from './stream-kernel';
import { InsertionsStateFactory } from './query.core';
import { ɵcreateHostTaggedInjector } from './craft-service';
import { Source$ as SourceDollarType, source$ } from './source$';
import { MergeObject } from './util/types/util.type';
import { FilterSource, IsEmptyObject } from './util/util.type';
import { capitalize, isHiddenSourceExposure } from './util/util';
import {
  provideInsertionSnapshotRegistry,
  ɵinjectInsertionSnapshotRegistry,
  snapshotSelectProxy,
} from './take-app-snapshot';
import { injectFnWrapper } from './fn-wrapper';
import type { InsertionOutputs } from './craft-primitive-gen';
import {
  ɵcreateInsertionInjector,
  ɵexecuteInsertion,
} from './insertion-runtime';
import {
  ɵexposeInsertionRecord,
  type ExposeRequestsOf,
} from './insertion-expose-record';

export type { ExposeRequestsOf } from './insertion-expose-record';
import { ɵprovidePrimitiveMethodRuntimeContext } from './primitive-method-runtime-context';
import {
  createYieldableInsertionMethod,
  isCraftMethod,
  isNonYieldableInsertionMethod,
  markNonYieldableInsertionMethod,
  yieldableInvocation,
  type NonYieldableInsertionMethod,
  type YieldableInsertionMethods,
} from './yieldable';
import {
  createYieldableReactiveValue,
  isYieldableReactiveValue,
  rawReactiveValue,
} from './reactive-read';
import { craftLinkedSignal } from './host/craft-linked-signal';
import type { ɵOpaqueObject } from './util/opaque-object.type';

function readInsertionState(state: () => unknown): unknown {
  return isYieldableReactiveValue(state) ? rawReactiveValue(state)() : state();
}

export type SelectedTarget<
  StateType,
  Name extends string,
> = StateType extends readonly (infer Item)[]
  ? Extract<Item, object>
  : StateType extends ɵOpaqueObject
    ? never
    : StateType extends object
      ? Name extends keyof StateType
        ? StateType[Name]
        : never
      : never;

type MergeInsertions<
  Insertions extends readonly unknown[],
  Acc = {},
> = Insertions extends readonly [infer Head, ...infer Tail]
  ? MergeInsertions<Tail, Acc & Head>
  : Acc;

type Source$Method<SourceType> = [SourceType] extends [void]
  ? () => Generator<never, void, unknown>
  : (value: SourceType) => Generator<never, void, unknown>;

function isSource$(value: unknown): value is SourceDollarType<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'emit' in value &&
    typeof (value as SourceDollarType<unknown>).emit === 'function' &&
    'subscribe' in value &&
    typeof (value as SourceDollarType<unknown>).subscribe === 'function'
  );
}

/** A `source$` an insertion exposes: emitted through a yieldable method. */
type ExposedSource$<SourceType> = {
  emit: (value: SourceType) => unknown;
  subscribe: (callback: (value: SourceType) => void) => unknown;
};

type ExposedInsertions<Insertions> = YieldableInsertionMethods<
  MergeObject<
    IsEmptyObject<Insertions> extends true ? {} : FilterSource<Insertions>,
    {
      [K in keyof FilterSource<Insertions> as FilterSource<Insertions>[K] extends ExposedSource$<any>
        ? K
        : never]: FilterSource<Insertions>[K] extends ExposedSource$<
        infer SourceType
      >
        ? Source$Method<SourceType>
        : never;
    }
  >
>;

type SelectItemMethodName<Name extends string> = `select${Capitalize<Name>}`;
type SelectPropertyMethodName<Name extends string> =
  `select${Capitalize<Name>}`;

type SelectedItem<StateType> = StateType extends readonly (infer Item)[]
  ? Extract<Item, object>
  : never;

export type ArraySelectedOutput<StateType, Insertions> = MergeObject<
  SelectedItem<StateType>,
  ExposedInsertions<Insertions>
>;

type ObjectSelectedOutput<
  StateType,
  Name extends string,
  Insertions,
> = StateType extends ɵOpaqueObject
  ? never
  : StateType extends object
    ? Name extends keyof StateType & string
      ? [Extract<StateType[Name], object>] extends [never]
        ? ExposedInsertions<Insertions>
        : MergeObject<
            Extract<StateType[Name], object>,
            ExposedInsertions<Insertions>
          >
      : never
    : never;

type ArrayInsertSelectOutput<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
> = {
  [K in SelectItemMethodName<Name>]: NonYieldableInsertionMethod<
    [id: number],
    ArraySelectedOutput<StateType, MergeInsertions<Insertions>> | undefined
  >;
} & {
  items: NonYieldableInsertionMethod<
    [],
    Array<ArraySelectedOutput<StateType, MergeInsertions<Insertions>>>
  >;
};

type ObjectInsertSelectOutput<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
> = {
  [K in SelectPropertyMethodName<Name>]: NonYieldableInsertionMethod<
    [],
    ObjectSelectedOutput<StateType, Name, MergeInsertions<Insertions>>
  >;
};

export type InsertSelectOutput<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
> = StateType extends readonly object[]
  ? ArrayInsertSelectOutput<StateType, Name, Insertions>
  : ObjectInsertSelectOutput<StateType, Name, Insertions>;

/** What `insertSelect(name, insertion)` yields: its select method(s). */
export type InsertSelectYielded<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
> = ExposeRequestsOf<InsertSelectOutput<StateType, Name, Insertions>>;

type InsertSelectReturn<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
  PreviousInsertionsOutputs,
> = InsertionsStateFactory<
  StateType,
  {},
  PreviousInsertionsOutputs,
  InsertSelectYielded<StateType, Name, Insertions>
>;

type PathSegment = string | number | symbol;
type TuplePath = readonly PathSegment[];
type FlatCrossLayerEvent<
  Payload,
  LeafItem,
  LeafIndex extends PathSegment,
  Path extends TuplePath,
> = {
  payload: Payload;
  path: Path;
  leaf: {
    item: LeafItem;
    index: LeafIndex;
  };
};

function isFlatCrossLayerEvent(
  value: unknown,
): value is FlatCrossLayerEvent<unknown, unknown, PathSegment, TuplePath> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'payload' in value &&
    'path' in value &&
    'leaf' in value &&
    Array.isArray((value as { path?: unknown }).path) &&
    typeof (value as { leaf?: unknown }).leaf === 'object' &&
    (value as { leaf?: unknown }).leaf !== null &&
    'item' in ((value as { leaf: object }).leaf as object) &&
    'index' in ((value as { leaf: object }).leaf as object)
  );
}

const INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE =
  'insertSelect generators can only yield craftService dependencies or exposed dependency helpers.';
const INSERT_SELECT_APP_START_ERROR_MESSAGE =
  'insertSelect generators do not support onAppStart(...).';

function createInsertSelectItemRuntime(
  entityName: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...itemInsertions: InsertionsStateFactory<any, any, any, any>[]
) {
  return (
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any
    context: any,
  ) => {
    const {
      state,
      update,
      insertions: previousInsertions,
      __primitiveKind: primitiveKind = 'state',
    } = context;
    const insertionSnapshotRegistry = ɵinjectInsertionSnapshotRegistry();
    const injector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      `selectEntity:${entityName}`,
      [provideInsertionSnapshotRegistry(null)],
    );
    const selectItemMethodName = `select${capitalize(entityName)}`;
    const selectedStateById = new Map<number, unknown>();
    const inheritedInsertions =
      (previousInsertions as Record<string, unknown> | undefined) ?? {};

    const select = (id: number) => {
      const currentState = readInsertionState(state);
      if (!Array.isArray(currentState)) {
        return undefined;
      }
      return currentState[id];
    };

    const selectItem = (id: number) => {
      const cached = selectedStateById.get(id);
      if (cached) {
        return cached;
      }

      const selectedStateValue = select(id);
      if (selectedStateValue === undefined) {
        return undefined;
      }

      const selectedStateSignal = craftLinkedSignal({
        source: () => select(id),
        computation: (selected) => selected,
        injector,
      });
      const itemInjector = ɵcreateHostTaggedInjector(
        injector,
        `selectItem:${id}`,
      );

      const { rawInsertionsOutput, exposedInsertionsOutput } =
        itemInsertions.reduce(
          (acc, insertion) => {
            const insertionContext = {
              state: createYieldableReactiveValue(
                selectedStateSignal,
                'state',
                { primitive: 'insertSelect', path: `${entityName}.state` },
              ),
              __primitiveKind: primitiveKind,
              set: (newState: unknown) =>
                yieldableInvocation(
                  (() => {
                    update((currentState: unknown) => {
                      if (!Array.isArray(currentState)) {
                        return currentState;
                      }

                      if (
                        id < 0 ||
                        id >= currentState.length ||
                        !Number.isInteger(id)
                      ) {
                        return currentState;
                      }

                      const nextState = [...currentState];
                      nextState[id] = newState;
                      return nextState;
                    });
                    return newState;
                  })(),
                ),
              update: (updateFn: (currentState: unknown) => unknown) =>
                yieldableInvocation(
                  (() => {
                    const currentSelectedState = select(id);
                    if (currentSelectedState === undefined) {
                      return undefined;
                    }

                    const nextState = updateFn(currentSelectedState);
                    update((currentState: unknown) => {
                      if (!Array.isArray(currentState)) {
                        return currentState;
                      }

                      if (
                        id < 0 ||
                        id >= currentState.length ||
                        !Number.isInteger(id)
                      ) {
                        return currentState;
                      }

                      const nextRootState = [...currentState];
                      nextRootState[id] = nextState;
                      return nextRootState;
                    });

                    return nextState;
                  })(),
                ),
              patch: (patchFn: (currentState: unknown) => Partial<unknown>) =>
                yieldableInvocation(
                  (() => {
                    const currentSelectedState = select(id);
                    if (currentSelectedState === undefined) {
                      return undefined;
                    }

                    const nextState = {
                      ...(currentSelectedState as object),
                      ...patchFn(currentSelectedState),
                    };
                    update((currentState: unknown) => {
                      if (!Array.isArray(currentState)) {
                        return currentState;
                      }

                      if (
                        id < 0 ||
                        id >= currentState.length ||
                        !Number.isInteger(id)
                      ) {
                        return currentState;
                      }

                      const nextRootState = [...currentState];
                      nextRootState[id] = nextState;
                      return nextRootState;
                    });

                    return nextState;
                  })(),
                ),
              insertions: Object.entries(acc.rawInsertionsOutput).reduce(
                (previous, [key, value]) => {
                  if (isSource$(value)) previous[key] = value;
                  return previous;
                },
                {
                  ...inheritedInsertions,
                  ...acc.exposedInsertionsOutput,
                } as Record<string, unknown>,
              ) as never,
            };
            const insertionInjector = ɵcreateInsertionInjector(
              itemInjector,
              (method) =>
                ɵprovidePrimitiveMethodRuntimeContext(
                  primitiveKind,
                  { ...insertionContext, state: selectedStateSignal },
                  method,
                ),
            );
            const nextRawInsertions = ɵexecuteInsertion(
              insertion as (context: unknown) => unknown,
              [insertionContext],
              insertionInjector,
              {
                owner: `insertSelect("${entityName}")`,
                invalidYieldErrorMessage:
                  INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage:
                  INSERT_SELECT_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  INSERT_SELECT_APP_START_ERROR_MESSAGE,
              },
              itemInjector,
            );

            const nextExposedInsertions = Object.entries(
              nextRawInsertions,
            ).reduce(
              (exposedAcc, [key, value]) => {
                if (isSource$(value)) {
                  const localSource = value;
                  const sourceInjector = ɵcreateHostTaggedInjector(
                    itemInjector,
                    `source:${key}`,
                  );
                  const wrappedEmit = runInCraftContext(sourceInjector, () =>
                    injectFnWrapper()((payload: unknown) =>
                      localSource.emit(payload as never),
                    ),
                  );
                  exposedAcc[key] = createYieldableInsertionMethod(
                    (payload: unknown) => wrappedEmit(payload),
                    {
                      injector: sourceInjector,
                      invalidYieldErrorMessage:
                        INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                      multipleAppStartErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                      onAppStartNotSupportedErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                    },
                  );
                  return exposedAcc;
                }

                // A listener or a derived source reader is hidden; a
                // readonly source$ or fromEventToSource$ is exposed as is.
                if (isHiddenSourceExposure(value)) {
                  return exposedAcc;
                }

                if (isCraftMethod(value)) {
                  // A craftMethod yielded by the insertion already owns its
                  // `method:<name>` injector and replay registration; only
                  // its result becomes a yieldable invocation.
                  exposedAcc[key] = createYieldableInsertionMethod(
                    value as (...args: unknown[]) => unknown,
                    {
                      injector: insertionInjector,
                      invalidYieldErrorMessage:
                        INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                      multipleAppStartErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                      onAppStartNotSupportedErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                    },
                  );
                  return exposedAcc;
                }

                if (
                  typeof value === 'function' &&
                  !isSignal(value) &&
                  !isYieldableReactiveValue(value) &&
                  !isNonYieldableInsertionMethod(value)
                ) {
                  const methodInjector = ɵcreateHostTaggedInjector(
                    itemInjector,
                    `method:${key}`,
                    [
                      ɵprovidePrimitiveMethodRuntimeContext(
                        primitiveKind,
                        { ...insertionContext, state: selectedStateSignal },
                        value as (...args: never[]) => unknown,
                      ),
                    ],
                  );
                  const wrappedFn = runInCraftContext(methodInjector, () =>
                    injectFnWrapper()(value as (...args: unknown[]) => unknown),
                  );
                  exposedAcc[key] = createYieldableInsertionMethod(wrappedFn, {
                    injector: methodInjector,
                    invalidYieldErrorMessage:
                      INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage:
                      INSERT_SELECT_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      INSERT_SELECT_APP_START_ERROR_MESSAGE,
                  });
                } else {
                  exposedAcc[key] = value;
                }
                return exposedAcc;
              },
              {} as Record<string, unknown>,
            );

            return {
              rawInsertionsOutput: {
                ...acc.rawInsertionsOutput,
                ...nextRawInsertions,
              },
              exposedInsertionsOutput: {
                ...acc.exposedInsertionsOutput,
                ...nextExposedInsertions,
              },
            };
          },
          {
            rawInsertionsOutput: {} as Record<string, unknown>,
            exposedInsertionsOutput: {} as Record<string, unknown>,
          },
        );

      const stateProxy = new Proxy(exposedInsertionsOutput, {
        get(target, property, receiver) {
          if (Reflect.has(target, property)) {
            return Reflect.get(target, property, receiver);
          }

          // Read through the per-item signal, NOT `select(id)`.
          //
          // `select(id)` reads the whole array and then indexes it, so a
          // template binding that reached a field this way subscribed to the
          // ENTIRE collection: any write to any item re-ran every binding. A
          // 16x16 grid spent ~400ms of a single paint re-evaluating all 256
          // cells — and re-evaluated them again on changes that touched no
          // cell at all.
          //
          // `selectedStateSignal` recomputes off the same array but keeps its
          // previous value when this item is untouched, so it only notifies
          // the readers of the item that actually changed.
          const stateValue = selectedStateSignal();
          if (!stateValue || typeof stateValue !== 'object') {
            return undefined;
          }

          return Reflect.get(stateValue as object, property);
        },
      });

      selectedStateById.set(id, stateProxy);
      return stateProxy;
    };

    const items = () => {
      const currentState = readInsertionState(state);
      if (!Array.isArray(currentState)) {
        return [];
      }

      return currentState.reduce<unknown[]>((acc, _unused, index) => {
        const selectedItem = selectItem(index);
        if (selectedItem !== undefined) {
          acc.push(selectedItem);
        }
        return acc;
      }, []);
    };

    const currentState = readInsertionState(state);
    if (Array.isArray(currentState) && currentState.length > 0) {
      selectItem(0);
    }

    if (insertionSnapshotRegistry) {
      const destroyRef = inject(DestroyRef);
      untilDestroyed(insertionSnapshotRegistry.trigger$, destroyRef).subscribe({
        next: () => {
          const rawState = readInsertionState(state);
          if (!Array.isArray(rawState)) return;
          const snapshot = rawState.map((rawItem, i) => {
            const proxy = selectItem(i);
            return snapshotSelectProxy(proxy, rawItem);
          });
          insertionSnapshotRegistry.allInsertionSnapshot$.next({
            key: selectItemMethodName,
            value: snapshot,
          });
        },
      });
    }

    return {
      [selectItemMethodName]: markNonYieldableInsertionMethod(selectItem),
      items: markNonYieldableInsertionMethod(items),
    };
  };
}

function createInsertSelectPropertyRuntime(
  propertyKey: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...propertyInsertions: InsertionsStateFactory<any, any, any, any>[]
) {
  return (
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any
    context: any,
  ) => {
    const {
      state,
      update,
      insertions: previousInsertions,
      __primitiveKind: primitiveKind = 'state',
    } = context;
    const insertionSnapshotRegistry = ɵinjectInsertionSnapshotRegistry();
    const injector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      `selectProperty:${propertyKey}`,
      [provideInsertionSnapshotRegistry(null)],
    );
    let selectedPropertyProxy: unknown;
    const crossLayerSourcesByKey = new Map<string, SourceDollarType<unknown>>();
    const selectPropertyMethodName = `select${capitalize(propertyKey)}`;
    const inheritedInsertions =
      (previousInsertions as Record<string, unknown> | undefined) ?? {};

    const getOrCreateCrossLayerSource = (key: string) => {
      const sourceValue = crossLayerSourcesByKey.get(key);
      if (sourceValue) {
        return sourceValue;
      }
      const newSource = source$<unknown, string>(key);
      crossLayerSourcesByKey.set(key, newSource);
      return newSource;
    };

    const selectProperty = () => {
      const currentState = readInsertionState(state);
      if (!currentState || typeof currentState !== 'object') {
        return undefined;
      }
      return (currentState as Record<string, unknown>)[propertyKey];
    };

    const setProperty = (newProperty: unknown) => {
      update((currentState: unknown) => {
        if (!currentState || typeof currentState !== 'object') {
          return currentState;
        }

        return {
          ...(currentState as Record<string, unknown>),
          [propertyKey]: newProperty,
        };
      });
      return newProperty;
    };

    const updateProperty = (
      updateFn: (currentProperty: unknown) => unknown,
    ) => {
      const nextProperty = updateFn(selectProperty());
      setProperty(nextProperty);
      return nextProperty;
    };

    const selectPropertyItem = () => {
      if (selectedPropertyProxy) {
        return selectedPropertyProxy;
      }

      const selectedPropertySignal = craftLinkedSignal({
        source: selectProperty,
        computation: (selected) => selected,
        injector,
      });

      const { rawInsertionsOutput, exposedInsertionsOutput } =
        propertyInsertions.reduce(
          (acc, insertion) => {
            const insertionContext = {
              state: createYieldableReactiveValue(
                selectedPropertySignal,
                'state',
                { primitive: 'insertSelect', path: `${propertyKey}.state` },
              ),
              __primitiveKind: primitiveKind,
              set: (newState: unknown) => {
                setProperty(newState);
                return yieldableInvocation(newState);
              },
              update: (updateFn: (currentState: unknown) => unknown) => {
                return yieldableInvocation(updateProperty(updateFn));
              },
              patch: (patchFn: (currentState: unknown) => Partial<unknown>) => {
                return yieldableInvocation(
                  updateProperty((current) => ({
                    ...(current as object),
                    ...patchFn(current),
                  })),
                );
              },
              insertions: Object.entries(acc.rawInsertionsOutput).reduce(
                (previous, [key, value]) => {
                  if (isSource$(value)) previous[key] = value;
                  return previous;
                },
                {
                  ...inheritedInsertions,
                  ...acc.exposedInsertionsOutput,
                } as Record<string, unknown>,
              ) as never,
            };
            const insertionInjector = ɵcreateInsertionInjector(
              injector,
              (method) =>
                ɵprovidePrimitiveMethodRuntimeContext(
                  primitiveKind,
                  { ...insertionContext, state: selectedPropertySignal },
                  method,
                ),
            );
            const nextRawInsertions = ɵexecuteInsertion(
              insertion as (context: unknown) => unknown,
              [insertionContext],
              insertionInjector,
              {
                owner: `insertSelect("${propertyKey}")`,
                invalidYieldErrorMessage:
                  INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage:
                  INSERT_SELECT_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  INSERT_SELECT_APP_START_ERROR_MESSAGE,
              },
              injector,
            );

            const nextExposedInsertions = Object.entries(
              nextRawInsertions,
            ).reduce(
              (exposedAcc, [key, value]) => {
                if (isSource$(value)) {
                  const localSource = value;
                  const crossLayerSource = getOrCreateCrossLayerSource(key);

                  localSource.subscribe((payload) => {
                    const propertyAtEmit = selectProperty();
                    if (isFlatCrossLayerEvent(payload)) {
                      crossLayerSource.emit({
                        payload: payload.payload,
                        path: [propertyKey, ...payload.path],
                        leaf: payload.leaf,
                      });
                      return;
                    }

                    crossLayerSource.emit({
                      payload,
                      path: [propertyKey],
                      leaf: {
                        item: propertyAtEmit,
                        index: propertyKey,
                      },
                    });
                  });

                  const sourceInjector = ɵcreateHostTaggedInjector(
                    injector,
                    `source:${key}`,
                  );
                  const wrappedEmit = runInCraftContext(sourceInjector, () =>
                    injectFnWrapper()((payload: unknown) =>
                      localSource.emit(payload as never),
                    ),
                  );
                  exposedAcc[key] = createYieldableInsertionMethod(
                    (payload: unknown) => wrappedEmit(payload),
                    {
                      injector: sourceInjector,
                      invalidYieldErrorMessage:
                        INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                      multipleAppStartErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                      onAppStartNotSupportedErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                    },
                  );
                  return exposedAcc;
                }

                // A listener or a derived source reader is hidden; a
                // readonly source$ or fromEventToSource$ is exposed as is.
                if (isHiddenSourceExposure(value)) {
                  return exposedAcc;
                }

                if (isCraftMethod(value)) {
                  // A craftMethod yielded by the insertion already owns its
                  // `method:<name>` injector and replay registration; only
                  // its result becomes a yieldable invocation.
                  exposedAcc[key] = createYieldableInsertionMethod(
                    value as (...args: unknown[]) => unknown,
                    {
                      injector: insertionInjector,
                      invalidYieldErrorMessage:
                        INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                      multipleAppStartErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                      onAppStartNotSupportedErrorMessage:
                        INSERT_SELECT_APP_START_ERROR_MESSAGE,
                    },
                  );
                  return exposedAcc;
                }

                if (
                  typeof value === 'function' &&
                  !isSignal(value) &&
                  !isYieldableReactiveValue(value) &&
                  !isNonYieldableInsertionMethod(value)
                ) {
                  const methodInjector = ɵcreateHostTaggedInjector(
                    injector,
                    `method:${key}`,
                    [
                      ɵprovidePrimitiveMethodRuntimeContext(
                        primitiveKind,
                        { ...insertionContext, state: selectedPropertySignal },
                        value as (...args: never[]) => unknown,
                      ),
                    ],
                  );
                  const wrappedFn = runInCraftContext(methodInjector, () =>
                    injectFnWrapper()(value as (...args: unknown[]) => unknown),
                  );
                  exposedAcc[key] = createYieldableInsertionMethod(wrappedFn, {
                    injector: methodInjector,
                    invalidYieldErrorMessage:
                      INSERT_SELECT_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage:
                      INSERT_SELECT_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      INSERT_SELECT_APP_START_ERROR_MESSAGE,
                  });
                } else {
                  exposedAcc[key] = value;
                }
                return exposedAcc;
              },
              {} as Record<string, unknown>,
            );

            return {
              rawInsertionsOutput: {
                ...acc.rawInsertionsOutput,
                ...nextRawInsertions,
              },
              exposedInsertionsOutput: {
                ...acc.exposedInsertionsOutput,
                ...nextExposedInsertions,
              },
            };
          },
          {
            rawInsertionsOutput: {} as Record<string, unknown>,
            exposedInsertionsOutput: {} as Record<string, unknown>,
          },
        );

      selectedPropertyProxy = new Proxy(exposedInsertionsOutput, {
        get(target, property, receiver) {
          if (Reflect.has(target, property)) {
            return Reflect.get(target, property, receiver);
          }

          const currentProperty = selectProperty();
          if (!currentProperty || typeof currentProperty !== 'object') {
            return undefined;
          }

          return Reflect.get(currentProperty as object, property);
        },
      });

      return selectedPropertyProxy;
    };

    // Ensure cross-layer sources are available for subsequent state insertions.
    selectPropertyItem();

    if (insertionSnapshotRegistry) {
      const destroyRef = inject(DestroyRef);
      untilDestroyed(insertionSnapshotRegistry.trigger$, destroyRef).subscribe({
        next: () => {
          const proxy = selectPropertyItem();
          const rawPropertyValue = readInsertionState(state) as Record<
            string,
            unknown
          >;
          const rawPropValue =
            rawPropertyValue &&
            typeof rawPropertyValue === 'object' &&
            propertyKey in rawPropertyValue
              ? rawPropertyValue[propertyKey]
              : undefined;
          insertionSnapshotRegistry.allInsertionSnapshot$.next({
            key: selectPropertyMethodName,
            value: snapshotSelectProxy(proxy, rawPropValue),
          });
        },
      });
    }

    return {
      [selectPropertyMethodName]:
        markNonYieldableInsertionMethod(selectPropertyItem),
      ...Object.fromEntries(crossLayerSourcesByKey.entries()),
    };
  };
}

function createDeferredInsertSelectRuntime(
  entityName: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...insertions: InsertionsStateFactory<any, any, any, any>[]
) {
  return (
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any
    context: any,
  ) => {
    const selectMethodName = `select${capitalize(entityName)}`;
    const runtimeInjector = inject(CraftInjector);
    let activeIsArray: boolean | undefined;
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any
    let activeRuntime: any;

    const getActiveRuntime = () => {
      // Untracked on purpose. Whether the state is an array picks which runtime
      // to build — a structural question, not a value this selector depends on.
      // Reading it tracked subscribed EVERY caller to the whole collection, so
      // a template binding that selected one item re-ran whenever any item
      // changed, and even when something unrelated did.
      const isArray = Array.isArray(
        untracked(() => readInsertionState(context.state)),
      );
      if (activeRuntime && activeIsArray === isArray) {
        return activeRuntime;
      }

      activeIsArray = isArray;
      activeRuntime = runInCraftContext(runtimeInjector, () =>
        isArray
          ? createInsertSelectItemRuntime(entityName, ...insertions)(context)
          : createInsertSelectPropertyRuntime(
              entityName,
              ...insertions,
            )(context),
      );
      return activeRuntime;
    };

    const select = (...args: unknown[]) =>
      getActiveRuntime()[selectMethodName](...args);

    return {
      [selectMethodName]: markNonYieldableInsertionMethod(select),
      items: markNonYieldableInsertionMethod(
        () => getActiveRuntime().items?.() ?? [],
      ),
    };
  };
}

type IsArray<T> = T extends any[] ? true : false;

/**
 * Unified selector insertion for nested object properties and array items.
 *
 * `insertSelect` lets you compose nested insertions with the same API regardless
 * of whether the current state is an object or an array.
 *
 * You interact with the selected sub-state through generated methods like:
 * - `selectCell()` for object properties
 * - `selectCell(index)` for array items
 * The returned selection exposes both the original state fields and the
 * insertion methods/computed values.
 *
 * @example
 * ```ts
 * const board = yield* state(
 *   {
 *     cell: { color: 'white', paintCount: 0 },
 *   },
 *   insertSelect('cell', function* ({ update }) {
 *     yield* craftMethod('paintBlack', () =>
 *       update((cell) => ({
 *         ...cell,
 *         color: 'black',
 *         paintCount: cell.paintCount + 1,
 *       })),
 *     );
 *   }),
 * ));
 *
 * yield* board.selectCell().paintBlack();
 * console.log(board.selectCell().color); // 'black'
 * ```
 *
 * @example
 * ```ts
 * const cells = yield* state(
 *   [{ color: 'white', paintCount: 0 }],
 *   insertSelect('cell', function* ({ update }) {
 *     yield* craftMethod('paint', () =>
 *       update((cell) => ({
 *         ...cell,
 *         color: 'black',
 *         paintCount: cell.paintCount + 1,
 *       })),
 *     );
 *   }),
 * ));
 *
 * const cell = cells.selectCell(0);
 * if (cell) yield* cell.paint();
 * console.log(cells.selectCell(0)?.paintCount); // 1
 * ```
 *
 * `insertSelect` accepts a SINGLE nested insertion. To attach several (or to
 * chain another `insertSelect` alongside other members), re-pass the selected
 * context through `craftPipe` — contextual typing is preserved at every
 * nesting level:
 *
 * @example
 * ```ts
 * insertSelect('grid', function* (gridContext) {
 *   yield* craftPipe(
 *     gridContext,
 *     function* ({ state, update }) {
 *       yield* craftMethod('addRow', () =>
 *         update((grid) => [...grid, createNextRow(grid)]),
 *       );
 *       yield* craftComputed('rowIndexes', function* () {
 *         return (yield* state()).map((_row, index) => index);
 *       });
 *     },
 *     insertSelect('row', function* ({ update }) {
 *       // ...
 *     }),
 *   );
 * });
 * ```
 *
 * `insertSelect` itself also composes as a member of an `insertStatePipe` at
 * the primitive level:
 *
 * @example
 * ```ts
 * state(initialCells, insertStatePipe(
 *     insertQueryCache(craftUnique({
 *       storeName: 'app',
 *       key: 'cells',
 *     })),
 *     insertSelect('cell', function* ({ update }) {
 *       yield* craftMethod('paint', () =>
 *         update((cell) => ({ ...cell, painted: true })),
 *       );
 *     }),
 *   ),
 * );
 * ```
 */
export function insertSelect<
  StateType,
  const Name extends AutoCompleteName & string,
  PreviousInsertionsOutputs = {},
  Insertions1Yielded = never,
  AutoCompleteName = NoInfer<StateType> extends readonly object[]
    ? string
    : keyof NoInfer<StateType>,
>(
  name: Name,
  insertion1: InsertionsStateFactory<
    SelectedTarget<StateType, Name>,
    {},
    PreviousInsertionsOutputs,
    Insertions1Yielded
  >,
): InsertSelectReturn<
  StateType,
  Name,
  [InsertionOutputs<Insertions1Yielded>],
  PreviousInsertionsOutputs
>;

export function insertSelect(
  name: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...insertions: InsertionsStateFactory<any, any, any, any>[]
): any {
  return function* insertSelectInsertion(
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any
    context: any,
  ): Generator<unknown, void, unknown> {
    // Driven by the primitive's insertion runtime inside its insertion
    // injector: inject() is available on this first synchronous segment.
    const currentState = readInsertionState(context.state);
    const exposed: Record<string, unknown> =
      currentState === undefined &&
      context.__primitiveKind &&
      context.__primitiveKind !== 'state'
        ? createDeferredInsertSelectRuntime(name, ...insertions)(context)
        : Array.isArray(currentState)
          ? createInsertSelectItemRuntime(name, ...insertions)(context)
          : createInsertSelectPropertyRuntime(name, ...insertions)(context);
    // An insertion's API is what it yields: expose the select method(s) (and
    // the cross-layer sources of a property selection) under their names.
    yield* ɵexposeInsertionRecord(exposed);
  };
}
