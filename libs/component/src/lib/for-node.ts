import type {
  CraftNodeChildrenDependencies,
  CraftNodeChildrenAsyncSources,
  CraftNodeChildrenSettledExceptions,
  CraftNodeChildren,
  ForNode,
} from './render/vnode';
import { CRAFT_NODE, pipeCraftNode } from './render/vnode';
import {
  YIELDABLE_VALUE,
  type DeepYieldableMarker,
  type DeepYieldableValue,
  type ReactiveReadRequest,
  type Yieldable,
} from '@craft-ts/core';

export interface ForOptions<Item, Key> {
  readonly track: (item: Item, index: number) => Key;
  readonly empty?: () => CraftNodeChildren;
  /**
   * Holds the rows whose key leaves the list in reserve instead of destroying
   * them: their DOM leaves the document, their effects stop, and a key that
   * comes back gets the same row. `true` holds up to 100 rows; `max` sets that
   * number. Beyond it the row held for the longest is destroyed.
   */
  readonly keepAlive?: boolean | { readonly max: number };
}

/**
 * The rows `keepAlive: true` holds. A choice, not a measure: it covers a
 * filtered list of one screen, and bounds a list whose keys never come back.
 */
const DEFAULT_KEPT_ROWS = 100;

function keptRows(keepAlive: ForOptions<never, unknown>['keepAlive']): number {
  if (!keepAlive) return 0;
  if (keepAlive === true) return DEFAULT_KEPT_ROWS;
  const { max } = keepAlive;
  if (max !== Infinity && !(Number.isInteger(max) && max >= 0)) {
    throw new Error(
      `forNode(...): keepAlive.max must be a positive integer, 0 or Infinity, not ${String(max)}.`,
    );
  }
  return max;
}

type CallbackDependencies<Callback> = Callback extends (
  ...args: any[]
) => infer Output
  ? CraftNodeChildrenDependencies<Output>
  : {};

type EmptyDependencies<Options> = Options extends {
  readonly empty?: infer Empty;
}
  ? CallbackDependencies<NonNullable<Empty>>
  : {};

type SourceName<Source> = Source extends {
  readonly [YIELDABLE_VALUE]: infer Name extends string;
}
  ? Name
  : undefined;

type ForSource =
  | readonly unknown[]
  | null
  | undefined
  | (() => readonly unknown[] | null | undefined)
  | Generator<any, readonly unknown[] | null | undefined, any>
  | (() => Generator<any, readonly unknown[] | null | undefined, any>);

type ForItemFromValue<Value> = [NonNullable<Value>] extends [never]
  ? never
  : NonNullable<Value> extends (...args: any[]) => infer Result
    ? ForItemFromValue<Result>
    : NonNullable<Value> extends Generator<any, infer Result, any>
      ? ForItemFromValue<Result>
      : NonNullable<Value> extends readonly (infer Item)[]
        ? Item
        : never;

// A source typed `any` opts out of typing: its items inherit the source's own
// type instead of degrading to `unknown`. The library itself introduces none.
type IsAny<Value> = 0 extends 1 & Value ? true : false;

type ForItem<Source> =
  IsAny<Source> extends true
    ? Source
    : [NonNullable<Source>] extends [never]
      ? unknown
      : ForItemFromValue<Source>;

type DeepForItemPath<Source> =
  SourceName<Source> extends string
    ? `${SourceName<Source>}.item`
    : 'forNode.item';

// The reader handed to the row template names what it yields. An `unknown` yield
// would absorb every service requested by the same generator.
type ForReader<Value> = Yieldable<[], Value, ReactiveReadRequest<Value>>;

type ForItemInput<Source> =
  IsAny<Source> extends true
    ? ForReader<ForItem<Source>>
    : [Source] extends [DeepYieldableMarker]
      ? DeepYieldableValue<ForItem<Source>, Source, DeepForItemPath<Source>>
      : ForReader<ForItem<Source>>;

// Only the collection binding is evaluated here. Elements of a static array
// are data, not child bindings until the row template renders them.
type SourceBinding<Source> = Exclude<Source, readonly unknown[]>;

type ForResult<
  Source,
  Key,
  Options extends ForOptions<any, Key>,
  ItemTemplate extends (...args: any[]) => CraftNodeChildren,
  Name extends string | undefined = SourceName<Source>,
> = ForNode<
  ForItem<Source>,
  Key,
  // The source is always read: its services add to those of the callbacks.
  CraftNodeChildrenDependencies<SourceBinding<Source>> &
    (CallbackDependencies<ItemTemplate> | EmptyDependencies<Options>),
  Name,
  ReturnType<ItemTemplate>,
  Options extends { readonly empty?: (...args: any[]) => infer Empty }
    ? Empty
    : never,
  undefined,
  CraftNodeChildrenAsyncSources<SourceBinding<Source>>,
  CraftNodeChildrenSettledExceptions<SourceBinding<Source>>
>;

export function forNode<
  Name extends string,
  Source extends ForSource,
  Key,
  Options extends ForOptions<NoInfer<ForItem<Source>>, Key>,
  ItemTemplate extends (
    item: NoInfer<ForItemInput<Source>>,
    index: ForReader<number>,
  ) => CraftNodeChildren,
>(
  source: Source & { readonly [YIELDABLE_VALUE]: Name },
  options: Options,
  itemTemplate: ItemTemplate,
): ForResult<Source, Key, Options, ItemTemplate, Name>;

export function forNode<
  Source extends ForSource,
  Key,
  Options extends ForOptions<NoInfer<ForItem<Source>>, Key>,
  ItemTemplate extends (
    item: NoInfer<ForItemInput<Source>>,
    index: ForReader<number>,
  ) => CraftNodeChildren,
>(
  source: Source & ForSource,
  options: Options,
  itemTemplate: ItemTemplate,
): ForResult<Source, Key, Options, ItemTemplate>;

export function forNode<
  Source extends ForSource,
  Key,
  Options extends ForOptions<ForItem<Source>, Key>,
  ItemTemplate extends (
    item: ForItemInput<Source>,
    index: ForReader<number>,
  ) => CraftNodeChildren,
>(
  source: Source & ForSource,
  options: Options,
  itemTemplate: ItemTemplate,
): ForResult<Source, Key, Options, ItemTemplate> {
  const sourceName =
    typeof source === 'function' &&
    typeof (source as { readonly [YIELDABLE_VALUE]?: unknown })[
      YIELDABLE_VALUE
    ] === 'string'
      ? (source as unknown as { readonly [YIELDABLE_VALUE]: string })[
          YIELDABLE_VALUE
        ]
      : undefined;

  const kept = keptRows(options.keepAlive);
  const node = {
    kind: 'for' as const,
    [CRAFT_NODE]: true,
    source: source as ForNode<ForItem<Source>, Key>['source'],
    sourceName: sourceName as SourceName<Source> | undefined,
    track: options.track,
    empty: options.empty as
      | (() => Options extends {
          readonly empty?: (...args: any[]) => infer Empty;
        }
          ? Empty
          : never)
      | undefined,
    itemTemplate: itemTemplate as unknown as (
      item: ForItemInput<Source>,
      index: ForReader<number>,
    ) => ReturnType<ItemTemplate>,
    ...(kept ? { keepAlive: kept } : {}),
  };
  Object.defineProperty(node, 'pipe', {
    value: (directive: unknown) =>
      pipeCraftNode(node as unknown as ForNode, directive as never),
    enumerable: false,
  });

  return node as unknown as ForResult<Source, Key, Options, ItemTemplate>;
}

export type { ScheduleForDirective } from './for-scheduling';
export {
  ForScheduler,
  provideForScheduler,
  ɵinjectForSchedulerIn,
  FrameForScheduler,
  SyncForScheduler,
  createForScheduler,
  scheduleFor,
} from './for-scheduling';
