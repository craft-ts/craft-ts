import {
  CraftInjector,
  DestroyRef,
  ɵdataEffect,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { untracked } from './host/craft-signal';
import { craftComputed } from './craft-computed';
import {
  ɵentityCacheWriter,
  type CraftEntityCache,
  type EntityCacheId,
  type EntityCacheWriter,
} from './craft-entity-cache';
import { craftExpose, type CraftExposeRequest } from './craft-primitive-gen';
import { craftUse } from './craft-use';
import type { CraftSettledBrand } from './craft-settled';
import type {
  InsertionByIdParams,
  InsertionParams,
  ResourceExceptionConstraints,
} from './query.core';
import type { GetServiceOutput, GetServiceYields } from './craft-service';
import type {
  ResourceAttemptEvent,
  ResourceAttemptEvents,
} from './resource-attempt-events';
import {
  rawReactiveFacade,
  type YieldableReactiveValue,
} from './reactive-read';
import type { CraftResourceRef } from './util/craft-resource-ref';

/** The cache a service exposes, whatever the service is named. */
type CacheOf<Service> =
  GetServiceOutput<Service> extends { readonly entityCache: infer Cache }
    ? Cache
    : never;

/** Every shape the cache declares to have seen. */
type SeenOf<Service> =
  CacheOf<Service> extends CraftEntityCache<infer _Entity, infer Seen>
    ? Seen
    : never;

/**
 * What a detail displays. It is a replaced source: the cached version stands in
 * while the query loads, so `asyncStateNode` demands no `loading`. The seed
 * answers loading, never an exception: it still carries the codes of its query,
 * so a template that reads it answers them, as it does for the placeholder of a
 * page. Inside an `insertQueryPipe` the codes reach it too, but the pipe does
 * not know the name of the query, so it declares no source. Without a cached
 * version it is `undefined` until the query has its own value.
 */
type EntityReader<
  Seen,
  Name extends string,
  Exceptions,
> = YieldableReactiveValue<Seen | undefined, 'entity'> &
  CraftSettledBrand<Name, Exceptions, string, string, Name>;

/**
 * `craftPipe` hides its context from inference, which leaves the name of the
 * query `never`: the context of the query would then be refused.
 */
type NameOfQuery<Name extends string> = [Name] extends [never] ? string : Name;

type EntityRequest<Seen, Name extends string, Exceptions> = CraftExposeRequest<
  'entity',
  EntityReader<Seen, Name, Exceptions>
>;

/** The entities of a list, each one as the cache holds it. */
type EntitiesRequest<Seen> = CraftExposeRequest<
  'entities',
  YieldableReactiveValue<readonly Seen[], 'entities'>
>;

/** A query whose value is not part of the shapes the cache declares. */
type WriterOutsideTheCache<State, Seen> = [NonNullable<State>] extends [Seen]
  ? unknown
  : {
      readonly 'the value of this query is not one of the shapes the entity cache declares': NonNullable<State>;
    };

/**
 * What a list reads of its query: the events of its attempts. It names no
 * exception, so a list fits any slot, with or without an identifier.
 */
type QueryContext<State, Params> = {
  readonly events$: ResourceAttemptEvents<State, Params>;
};

/**
 * Makes a query read and feed the entity cache of a service.
 *
 * **List** — `entities` says which entities the query's value holds. They enter
 * the cache each time the query receives a value. The list exposes `entities`:
 * the same entities, each one as the cache now holds it, so a rename received
 * by a detail reaches the list that shows it.
 *
 * **Detail** — `entity` says which entity the query is about, by id, from its
 * params. The query's value is that entity, and it enters the cache the same
 * way. The query exposes `entity`: while it has no value of its own, the cached
 * version stands in as a seed — the loader still runs, once, and replaces it —
 * then it follows the cache. A seed is never written back.
 *
 * Only queries write the cache: a mutation reaches it through the query that
 * reacts to it (`insertReactOnMutation`), and the new value of that query is
 * what enters the cache.
 *
 * **Eviction** — an entity that a query's value loses after a reaction (a
 * `update`, `patch` or `optimistic*` write, or a `reload` a mutation asked for)
 * leaves the cache. One it loses by an ordinary reload or by a change of page
 * stays.
 *
 * Each query is checked against the shapes the cache declares: a value outside
 * the union is a compile error.
 *
 * ```ts
 * yield* query(
 *   'usersRequest',
 *   { params: () => true, loader },
 *   insertEntityCache(UsersCache, { entities: (users) => users }),
 * );
 *
 * yield* query(
 *   'userRequest',
 *   { params, loader },
 *   insertEntityCache(UsersCache, { entity: ({ params }) => params }),
 * );
 * ```
 */
export function insertEntityCache<
  Service,
  QueryResourceState extends object | undefined,
  QueryResourceParams,
>(
  service: Service,
  options: {
    readonly entities: (
      value: NonNullable<NoInfer<QueryResourceState>>,
    ) => readonly SeenOf<NoInfer<Service>>[];
    readonly entity?: never;
  },
): (
  context: QueryContext<QueryResourceState, QueryResourceParams>,
) => Generator<
  GetServiceYields<Service> | EntitiesRequest<SeenOf<Service>>,
  void,
  unknown
>;
export function insertEntityCache<
  Service,
  QueryResourceState extends object | undefined,
  QueryResourceParams,
  PrimitiveName extends string,
>(
  service: Service,
  options: {
    readonly entity: (context: {
      readonly params: NonNullable<NoInfer<QueryResourceParams>>;
    }) => EntityCacheId;
    readonly entities?: never;
  } & WriterOutsideTheCache<
    NoInfer<QueryResourceState>,
    NoInfer<SeenOf<Service>>
  >,
): <
  Exceptions extends ResourceExceptionConstraints,
  Previous,
  Group extends string,
>(
  context:
    | InsertionParams<
        QueryResourceState,
        QueryResourceParams,
        Exceptions,
        NoInfer<Previous>,
        NameOfQuery<PrimitiveName>
      >
    | InsertionByIdParams<
        Group,
        QueryResourceState,
        QueryResourceParams,
        Exceptions,
        NoInfer<Previous>,
        NameOfQuery<PrimitiveName>
      >,
) => Generator<
  | GetServiceYields<Service>
  | EntityRequest<
      SeenOf<Service>,
      NameOfQuery<PrimitiveName>,
      Exceptions['params'] | Exceptions['loader']
    >,
  void,
  unknown
>;
export function insertEntityCache(
  service: unknown,
  options: {
    readonly entities?: (value: never) => readonly unknown[];
    readonly entity?: (context: { readonly params: never }) => EntityCacheId;
  },
): unknown {
  return function* (rawContext: unknown) {
    const injector = inject(CraftInjector);
    const destroyRef = inject(DestroyRef);
    const output = (yield* (
      service as () => Generator<unknown, { entityCache?: unknown }, unknown>
    )()) as { entityCache?: CraftEntityCache<unknown, unknown> };
    const writer = output.entityCache && ɵentityCacheWriter(output.entityCache);
    if (!writer) {
      throw new TypeError(
        'insertEntityCache: the service does not declare an entity cache. ' +
          'Add `yield* craftEntityCache(name, { id })` to its factory.',
      );
    }
    const target = queryTarget(rawContext);
    const isList = options.entities !== undefined;
    const written = (value: unknown): readonly unknown[] =>
      isList
        ? (options.entities as (value: unknown) => readonly unknown[])(value)
        : [value];

    runInCraftContext(injector, () => {
      trackEntries(target, writer, written, destroyRef);
    });

    if (options.entities) {
      yield* craftExpose(
        'entities',
        craftUse(
          craftComputed('entities', () => {
            const ref = target.selected();
            const value = ref?.value();
            if (value === undefined) return NO_ENTITIES;
            return written(value).map(
              (item) => writer.get(writer.id(item)) ?? item,
            );
          }),
        ),
      );
      return;
    }

    const entityOf = options.entity as (context: {
      params: unknown;
    }) => EntityCacheId;
    const entity = craftUse(
      craftComputed('entity', function* () {
        const ref = target.selected();
        const params = target.params();
        const status = ref?.status() ?? 'idle';
        if (ref && (status === 'error' || target.hasException())) {
          return yield* target.settledState();
        }
        const cached =
          params == null ? undefined : writer.get(entityOf({ params }));
        const own = ref?.value();
        // The cache holds the latest version received, the query's own value
        // included; it stands in while the query has no value of its own.
        return cached ?? own;
      }),
    );
    yield* craftExpose('entity', entity);
  };
}

const NO_ENTITIES: readonly never[] = [];

type Ref = CraftResourceRef<unknown, unknown>;
type ResourceMap = () => Partial<Record<string, Ref>>;

type QueryTarget = {
  readonly events$: ResourceAttemptEvents;
  /** Every resource of the query, by key (`''` when it has a single one). */
  all(): readonly (readonly [string, Ref | undefined])[];
  params(): unknown;
  /** The resource the params in force select. */
  selected(): Ref | undefined;
  hasException(): boolean;
  settledState(): Generator<unknown, unknown, unknown>;
};

/** The query an insertion is added to, whether it has one resource or one per key. */
function queryTarget(rawContext: unknown): QueryTarget {
  const context = rawContext as {
    readonly events$: ResourceAttemptEvents;
    readonly resource?: unknown;
    readonly resourceById?: unknown;
    readonly resourceParamsSrc: unknown;
    readonly identifier?: (params: unknown) => string;
    readonly hasException: unknown;
    readonly exceptions: unknown;
    readonly settledState: () => Generator<unknown, unknown, unknown>;
  };
  const byId = context.resourceById !== undefined;
  const resources = byId
    ? (rawReactiveFacade(context.resourceById as never) as ResourceMap)
    : undefined;
  const single = byId
    ? undefined
    : (rawReactiveFacade(context.resource as never) as Ref);
  const params = rawReactiveFacade(
    context.resourceParamsSrc as never,
  ) as () => unknown;
  const keyOfParams = (): string | undefined => {
    const current = params();
    return current == null ? undefined : context.identifier?.(current);
  };
  return {
    events$: context.events$,
    all: () =>
      resources ? Object.entries(resources()) : [['', single] as const],
    params,
    selected: () => {
      if (!resources) return single;
      const key = keyOfParams();
      return key === undefined ? undefined : resources()[key];
    },
    hasException: () => {
      if (!byId) {
        return (
          rawReactiveFacade(context.hasException as never) as () => boolean
        )();
      }
      const key = keyOfParams();
      const exceptions = (
        rawReactiveFacade(context.exceptions as never) as () => {
          params?: object;
          loader?: Partial<Record<string, unknown>>;
        }
      )();
      return (
        Object.keys(exceptions.params ?? {}).length > 0 ||
        (key !== undefined && exceptions.loader?.[key] !== undefined)
      );
    },
    settledState: () => context.settledState(),
  };
}

/**
 * Feeds the cache from every value the query receives, and evicts what a
 * reaction removes from it.
 */
function trackEntries(
  target: QueryTarget,
  writer: EntityCacheWriter<unknown>,
  written: (value: unknown) => readonly unknown[],
  destroyRef: DestroyRef,
): void {
  // What each resource last gave the cache: the value, and its ids.
  const known = new Map<
    string,
    { readonly value: unknown; readonly ids: ReadonlySet<EntityCacheId> }
  >();
  // Whether the attempt in flight of a resource was asked for by a mutation.
  const reactionReload = new Map<string, boolean>();

  const subscription = target.events$.subscribe(
    (event: ResourceAttemptEvent) => {
      const key = event.identifier ?? '';
      reactionReload.set(
        key,
        event.type === 'started' && event.cause === 'mutation',
      );
    },
  );
  destroyRef.onDestroy(() => subscription.unsubscribe());

  ɵdataEffect(() => {
    const present = new Set<string>();
    for (const [key, ref] of target.all()) {
      if (!ref) continue;
      present.add(key);
      const value = ref.value();
      const status = ref.status();
      if (value === undefined) continue;
      // `idle`, `loading` and `reloading` hold a default or a stale value, not
      // a version that was just received.
      if (status !== 'resolved' && status !== 'local') continue;
      untracked(() => {
        const previous = known.get(key);
        if (previous && Object.is(previous.value, value)) return;
        const received = written(value);
        const ids = new Set(received.map((item) => writer.id(item)));
        // A write (`update`, `patch`, `optimistic*`) or a reload a mutation
        // asked for: what the value loses is gone for good.
        const reaction = status === 'local' || reactionReload.get(key) === true;
        if (reaction && previous) {
          writer.evict([...previous.ids].filter((id) => !ids.has(id)));
        }
        writer.write(received);
        known.set(key, { value, ids });
      });
    }
    untracked(() => {
      for (const key of known.keys()) if (!present.has(key)) known.delete(key);
    });
  });
}
