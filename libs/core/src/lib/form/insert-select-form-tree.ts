import {
  computed,
  DestroyRef,
  inject,
  CraftInjector,
  runInCraftContext,
  untracked,
} from '../host/craft-compat';
import { craftWatch } from '../host/craft-signal';
import { ɵcreateHostTaggedInjector } from '../craft-service';
import { markNonYieldableInsertionMethod } from '../yieldable';
import {
  ɵgetOrCreateDerivedChild,
  ɵevictDerivedChild,
  type CraftFieldTree,
} from './craft-field';
import {
  buildSubForm,
  type FormWithInsertions,
  type InsertionFormFactoryContext,
  type InsertionsFormFactory,
} from './insert-form-internals';
import type { NonYieldableInsertionMethod } from '../yieldable';
import { rawReactiveValue } from '../reactive-read';
import type { InsertionOutputs } from '../craft-primitive-gen';
import {
  ɵexposeInsertionRecord,
  type ExposeRequestsOf,
  type ɵNestedInsertionYields,
} from '../insertion-expose-record';
import type { ɵOpaqueObject } from '../util/opaque-object.type';

type EmptyFormOutputs = Record<never, never>;
// Runtime dispatch erases the types proved by the public overloads above it.
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type RuntimeFormInsertion = InsertionsFormFactory<any, any, any, any, any>;
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type RuntimeFormContext = InsertionFormFactoryContext<any, any, any>;

type RuntimeSubFormOptions = Parameters<typeof buildSubForm<unknown>>[0];

function buildSelectedSubForm(
  options: Omit<RuntimeSubFormOptions, 'insertions'> & {
    insertions: RuntimeFormInsertion[];
  },
) {
  // The selector overloads have already matched every insertion to this model.
  return buildSubForm<unknown>({
    ...options,
    insertions:
      options.insertions as unknown as RuntimeSubFormOptions['insertions'],
  });
}

type ExtractItemType<T> = T extends readonly (infer Item)[] ? Item : never;

type MergeInsertions<
  Insertions extends readonly unknown[],
  Acc = EmptyFormOutputs,
> = Insertions extends readonly [infer Head, ...infer Tail]
  ? MergeInsertions<Tail, Acc & Head>
  : Acc;

type SelectedFormTreeTarget<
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

type MaybeFormWithInsertions<Model, Insertions, Path extends string> = [
  Model,
] extends [never]
  ? never
  : undefined extends Model
    ? FormWithInsertions<NonNullable<Model>, Insertions, Path> | undefined
    : FormWithInsertions<Model, Insertions, Path>;

type SelectFormTreeMethodName<Name extends string> =
  `select${Capitalize<Name>}`;

type ArrayInsertSelectFormTreeOutput<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
  Identifier extends string | number = number,
> = {
  [K in SelectFormTreeMethodName<Name>]: NonYieldableInsertionMethod<
    [id: Identifier],
    | FormWithInsertions<
        ExtractItemType<StateType>,
        MergeInsertions<Insertions>,
        '[]'
      >
    | undefined
  >;
} & {
  items: NonYieldableInsertionMethod<
    [],
    Array<
      FormWithInsertions<
        ExtractItemType<StateType>,
        MergeInsertions<Insertions>,
        '[]'
      >
    >
  >;
};

type ObjectInsertSelectFormTreeOutput<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
> = {
  [K in SelectFormTreeMethodName<Name>]: NonYieldableInsertionMethod<
    [],
    MaybeFormWithInsertions<
      StateType extends ɵOpaqueObject
        ? never
        : StateType extends object
          ? Name extends keyof StateType
            ? StateType[Name]
            : never
          : never,
      MergeInsertions<Insertions>,
      Name
    >
  >;
};

type InsertSelectFormTreeReturn<
  StateType,
  Name extends string,
  FormIdentifier extends string | number | unknown,
  Insertions extends readonly unknown[],
  PreviousInsertionsOutputs,
  Yielded = never,
> = InsertionsFormFactory<
  StateType,
  FormIdentifier,
  EmptyFormOutputs,
  PreviousInsertionsOutputs,
  SelectFormTreeYielded<StateType, Name, Insertions, Yielded>
>;

/** What a form-tree selection yields: its select method(s), plus the nested insertions' dependencies. */
type SelectFormTreeYielded<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
  Yielded,
> =
  | ExposeRequestsOf<SelectFormTreeOutput<StateType, Name, Insertions>>
  | ɵNestedInsertionYields<Yielded>;

type SelectFormTreeOutput<
  StateType,
  Name extends string,
  Insertions extends readonly unknown[],
> = StateType extends readonly unknown[]
  ? ArrayInsertSelectFormTreeOutput<StateType, Name, Insertions>
  : ObjectInsertSelectFormTreeOutput<StateType, Name, Insertions>;

function createObjectRuntime(
  propertyKey: string,
  insertions: RuntimeFormInsertion[],
) {
  return (context: RuntimeFormContext) => {
    const injector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      `selectProperty:${propertyKey}`,
    );
    const methodName = `select${propertyKey.charAt(0).toUpperCase()}${propertyKey.slice(1)}`;

    let cachedForm:
      | FormWithInsertions<unknown, Record<string, unknown>>
      | undefined;
    let cachedSubFieldKey: object | undefined;

    const buildIfNeeded = () => {
      const subField = (context.field as unknown as Record<string, unknown>)[
        propertyKey
      ] as CraftFieldTree<unknown> | undefined;
      if (!subField) return undefined;
      if (cachedSubFieldKey === (subField as unknown as object))
        return cachedForm;

      const subState = () => {
        const curr = rawReactiveValue(context.state)();
        return curr && typeof curr === 'object'
          ? (curr as Record<string, unknown>)[propertyKey]
          : undefined;
      };
      const setSub = (next: unknown) => {
        context.update((curr: unknown) => {
          if (!curr || typeof curr !== 'object') return curr;
          return { ...(curr as Record<string, unknown>), [propertyKey]: next };
        });
      };

      cachedForm = buildSelectedSubForm({
        parentContext: context,
        subField,
        subState,
        setSub,
        insertions,
        injector,
        owner: `insertSelectFormTree("${propertyKey}")`,
      });
      cachedSubFieldKey = subField as unknown as object;
      return cachedForm;
    };

    return {
      [methodName]: markNonYieldableInsertionMethod(() => buildIfNeeded()),
    };
  };
}

function createArrayItemRuntime(
  entityName: string,
  insertions: RuntimeFormInsertion[],
) {
  return (context: RuntimeFormContext) => {
    const injector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      `selectEntity:${entityName}`,
    );
    const methodName = `select${entityName.charAt(0).toUpperCase()}${entityName.slice(1)}`;
    const cache = new Map<
      number,
      FormWithInsertions<unknown, Record<string, unknown>>
    >();

    const buildItemForm = (id: number) => {
      const tree = context.field as unknown as {
        item?: (index: number) => CraftFieldTree<unknown> | undefined;
      };
      const subField = tree.item ? tree.item(id) : undefined;
      if (!subField) return undefined;

      const cached = cache.get(id);
      if (cached) return cached;

      const itemInjector = ɵcreateHostTaggedInjector(
        injector,
        `selectItem:${id}`,
      );
      const subState = () => {
        const curr = rawReactiveValue(context.state)();
        if (!Array.isArray(curr)) return undefined;
        return curr[id];
      };
      const setSub = (next: unknown) => {
        context.update((curr: unknown) => {
          if (!Array.isArray(curr)) return curr;
          if (id < 0 || id >= curr.length || !Number.isInteger(id)) return curr;
          const nextArr = [...curr];
          nextArr[id] = next;
          return nextArr;
        });
      };

      const form = buildSelectedSubForm({
        parentContext: context,
        subField,
        subState,
        setSub,
        insertions,
        injector: itemInjector,
        owner: `insertSelectFormTree("${entityName}")`,
      });
      cache.set(id, form);
      return form;
    };

    const items = () => {
      const curr = rawReactiveValue(context.state)();
      if (!Array.isArray(curr)) return [];
      return curr
        .map((_unused, index) => buildItemForm(index))
        .filter(
          (f): f is FormWithInsertions<unknown, Record<string, unknown>> => !!f,
        );
    };

    return {
      [methodName]: markNonYieldableInsertionMethod(buildItemForm),
      items: markNonYieldableInsertionMethod(items),
    };
  };
}

type Key = string | number;
type KeyedSelection<Item, Identifier extends Key> = {
  /** Stable and unique within this array. Do not use the position or editable text. */
  identifier: (context: { item: Item }) => Identifier;
};

function createKeyedArrayRuntime(
  entityName: string,
  config: KeyedSelection<unknown, Key>,
  insertions: RuntimeFormInsertion[],
  context: RuntimeFormContext,
): Record<string, unknown> {
  const injector = inject(CraftInjector);
  const parent = context.field as CraftFieldTree<unknown[]>;
  const raw = rawReactiveValue(context.state);
  const cache = new Map<
    Key,
    {
      form: FormWithInsertions<unknown, Record<string, unknown>>;
      injector: CraftInjector;
      retire(): void;
    }
  >();
  const indices = computed(() => {
    const result = new Map<Key, number>();
    const current = raw();
    if (!Array.isArray(current)) return result;
    current.forEach((item, index) => {
      const key = config.identifier({ item });
      if (result.has(key)) {
        throw new Error(
          `Duplicate form identifier "${String(key)}" in ${entityName}.`,
        );
      }
      result.set(key, index);
    });
    return result;
  });
  const evict = (id: Key) => {
    const entry = cache.get(id);
    if (!entry) return;
    cache.delete(id);
    entry.retire();
    if (!entry.injector.destroyed) entry.injector.destroy();
  };
  const watch = craftWatch(() => {
    const next = indices();
    untracked(() => {
      for (const id of cache.keys()) if (!next.has(id)) evict(id);
    });
  });
  injector.get(DestroyRef).onDestroy(() => {
    watch.destroy();
    for (const id of cache.keys()) evict(id);
  });

  function select(id: Key) {
    if (!indices().has(id)) return undefined;
    const cached = cache.get(id);
    if (cached) return cached.form;
    return untracked(() => {
      let active = true;
      const segment = `key:${entityName}:${typeof id}:${String(id)}`;
      const read = (items: unknown[]) => {
        const index = active ? indices().get(id) : undefined;
        return index === undefined ? undefined : items?.[index];
      };
      const write = (items: unknown[], value: unknown) => {
        if (!active || !Array.isArray(items)) return items;
        // Resolve against the snapshot actually being written, never a saved index.
        const index = items.findIndex(
          (item) => config.identifier({ item }) === id,
        );
        if (index < 0 || !Object.is(config.identifier({ item: value }), id))
          return items;
        if (Object.is(items[index], value)) return items;
        return items.map((item, i) => (i === index ? value : item));
      };
      const field = ɵgetOrCreateDerivedChild(parent, segment, {
        read,
        write,
        isActive: () => active && indices().has(id),
      });
      const childInjector = runInCraftContext(injector, () =>
        ɵcreateHostTaggedInjector(injector, `selectItem:${String(id)}`),
      );
      const form = runInCraftContext(childInjector, () =>
        buildSelectedSubForm({
          parentContext: context,
          subField: field,
          subState: () => read(raw()),
          setSub: (next) =>
            context.update((items: unknown[]) => write(items, next)),
          insertions,
          injector: childInjector,
          owner: `insertSelectFormTree("${entityName}")`,
        }),
      );
      cache.set(id, {
        form,
        injector: childInjector,
        retire: () => {
          active = false;
          ɵevictDerivedChild(parent, segment, field);
        },
      });
      return form;
    });
  }
  const method = `select${entityName.charAt(0).toUpperCase()}${entityName.slice(1)}`;
  return {
    [method]: markNonYieldableInsertionMethod(select),
    items: markNonYieldableInsertionMethod(() =>
      [...indices().keys()].flatMap((key) => {
        const form = select(key);
        return form ? [form] : [];
      }),
    ),
  };
}

// =====================================================================
//  Public API
// =====================================================================
//
// Positional selection supports one or two insertion slots. The keyed variant
// takes an optional insertion; use craftPipe inside it to compose more.

export function insertSelectFormTree<
  StateType,
  const Name extends AutoCompleteName & string,
  FormIdentifier extends string | number | unknown = unknown,
  PreviousInsertionsOutputs = EmptyFormOutputs,
  Insertion1Yielded = never,
  AutoCompleteName = NoInfer<StateType> extends readonly object[]
    ? string
    : keyof NoInfer<StateType>,
>(
  name: Name,
  insertion1: InsertionsFormFactory<
    SelectedFormTreeTarget<StateType, Name>,
    FormIdentifier,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
): InsertSelectFormTreeReturn<
  StateType,
  Name,
  FormIdentifier,
  [InsertionOutputs<Insertion1Yielded>],
  PreviousInsertionsOutputs,
  Insertion1Yielded
>;

export function insertSelectFormTree<
  StateType,
  const Name extends AutoCompleteName & string,
  FormIdentifier extends string | number | unknown = unknown,
  PreviousInsertionsOutputs = EmptyFormOutputs,
  Insertion1Yielded = never,
  Insertion2Yielded = never,
  AutoCompleteName = NoInfer<StateType> extends readonly object[]
    ? string
    : keyof NoInfer<StateType>,
>(
  name: Name,
  insertion1: InsertionsFormFactory<
    SelectedFormTreeTarget<StateType, Name>,
    FormIdentifier,
    InsertionOutputs<Insertion1Yielded>,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
  insertion2: InsertionsFormFactory<
    SelectedFormTreeTarget<StateType, Name>,
    FormIdentifier,
    InsertionOutputs<Insertion2Yielded>,
    PreviousInsertionsOutputs & InsertionOutputs<Insertion1Yielded>,
    Insertion2Yielded
  >,
): InsertSelectFormTreeReturn<
  StateType,
  Name,
  FormIdentifier,
  [InsertionOutputs<Insertion1Yielded>, InsertionOutputs<Insertion2Yielded>],
  PreviousInsertionsOutputs,
  Insertion1Yielded | Insertion2Yielded
>;

/** Select entries in a nested array by stable identity, rather than position. */
export function insertSelectFormTree<
  StateType extends readonly object[],
  const Name extends string,
  Identifier extends Key,
  FormIdentifier = unknown,
  PreviousInsertionsOutputs = EmptyFormOutputs,
  InsertionYielded = never,
>(
  name: Name,
  config: KeyedSelection<ExtractItemType<StateType>, Identifier>,
  insertion?: InsertionsFormFactory<
    ExtractItemType<StateType>,
    FormIdentifier,
    EmptyFormOutputs,
    PreviousInsertionsOutputs,
    InsertionYielded
  >,
): InsertionsFormFactory<
  StateType,
  FormIdentifier,
  EmptyFormOutputs,
  PreviousInsertionsOutputs,
  | ExposeRequestsOf<
      ArrayInsertSelectFormTreeOutput<
        StateType,
        Name,
        [InsertionOutputs<InsertionYielded>],
        Identifier
      >
    >
  | ɵNestedInsertionYields<InsertionYielded>
>;

// =====================================================================
//  Implementation
// =====================================================================

export function insertSelectFormTree(
  name: string,
  insertionOrConfig: RuntimeFormInsertion | KeyedSelection<never, Key>,
  insertion2?: RuntimeFormInsertion,
): RuntimeFormInsertion {
  const keyed =
    typeof insertionOrConfig === 'object' ? insertionOrConfig : undefined;
  const insertions = [insertionOrConfig, insertion2].filter(
    (value) => typeof value === 'function',
  );
  return function* insertSelectFormTreeInsertion(context: RuntimeFormContext) {
    yield* ɵexposeInsertionRecord(
      keyed
        ? createKeyedArrayRuntime(
            name,
            keyed as KeyedSelection<unknown, Key>,
            insertions,
            context,
          )
        : createRuntime(name, insertions, context),
    );
  };
}

function createRuntime(
  name: string,
  insertions: RuntimeFormInsertion[],
  context: RuntimeFormContext,
): Record<string, unknown> {
  const currentState = rawReactiveValue(context.state)();
  return Array.isArray(currentState)
    ? createArrayItemRuntime(name, insertions)(context)
    : createObjectRuntime(name, insertions)(context);
}

// =====================================================================
//  Public API — `selectFormTree` (context-first variant)
// =====================================================================
//
// Yielded from inside an insertion — `yield* selectFormTree(context, 'name', fn)`
// exposes the selection's select method(s), like `insertSelectFormTree`.
// Single insertion slot only — to compose several insertions, use `craftPipe`
// inside that slot:
// `yield* selectFormTree(context, 'name', function* (c) { yield* craftPipe(c, m1, m2); })`.
// The keyed variant takes `{ identifier }`, then an optional insertion.

export function selectFormTree<
  StateType,
  const Name extends AutoCompleteName & string,
  FormIdentifier extends string | number | unknown = unknown,
  PreviousInsertionsOutputs = EmptyFormOutputs,
  Insertion1Yielded = never,
  AutoCompleteName = NoInfer<StateType> extends readonly object[]
    ? string
    : keyof NoInfer<StateType>,
>(
  context: InsertionFormFactoryContext<
    StateType,
    PreviousInsertionsOutputs,
    FormIdentifier
  >,
  name: Name,
  insertion1: InsertionsFormFactory<
    SelectedFormTreeTarget<StateType, Name>,
    FormIdentifier,
    EmptyFormOutputs,
    PreviousInsertionsOutputs,
    Insertion1Yielded
  >,
): Generator<
  SelectFormTreeYielded<
    StateType,
    Name,
    [InsertionOutputs<Insertion1Yielded>],
    Insertion1Yielded
  >,
  void,
  unknown
>;

/** Select entries in a nested array by stable identity, rather than position. */
export function selectFormTree<
  StateType extends readonly object[],
  const Name extends string,
  Identifier extends Key,
  FormIdentifier = unknown,
  PreviousInsertionsOutputs = EmptyFormOutputs,
  InsertionYielded = never,
>(
  context: InsertionFormFactoryContext<
    StateType,
    PreviousInsertionsOutputs,
    FormIdentifier
  >,
  name: Name,
  config: KeyedSelection<ExtractItemType<StateType>, Identifier>,
  insertion?: InsertionsFormFactory<
    ExtractItemType<StateType>,
    FormIdentifier,
    EmptyFormOutputs,
    PreviousInsertionsOutputs,
    InsertionYielded
  >,
): Generator<
  | ExposeRequestsOf<
      ArrayInsertSelectFormTreeOutput<
        StateType,
        Name,
        [InsertionOutputs<InsertionYielded>],
        Identifier
      >
    >
  | ɵNestedInsertionYields<InsertionYielded>,
  void,
  unknown
>;

// =====================================================================
//  Implementation
// =====================================================================

export function selectFormTree(
  context: RuntimeFormContext,
  name: string,
  insertionOrConfig: RuntimeFormInsertion | KeyedSelection<unknown, Key>,
  insertion?: RuntimeFormInsertion,
) {
  return (function* () {
    yield* ɵexposeInsertionRecord(
      typeof insertionOrConfig === 'object'
        ? createKeyedArrayRuntime(
            name,
            insertionOrConfig,
            insertion ? [insertion] : [],
            context,
          )
        : createRuntime(name, [insertionOrConfig], context),
    );
  })();
}
