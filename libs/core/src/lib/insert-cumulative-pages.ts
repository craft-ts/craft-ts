import { computed, ɵdataEffect, signal, untracked } from './host/craft-compat';
import type { Signal } from './host/craft-compat';
import { craftExpose } from './craft-primitive-gen';
import type { ExposeRequestsOfRecord } from './insertion-exposure';
import type { QueryPrefetchOptions } from './insert-query-prefetch';
import type {
  InsertionByIdParams,
  ResourceExceptionConstraints,
} from './query.core';
import {
  ɵdeclareCumulativePages,
  ɵWRITABLE_PARAMS_VIEW,
} from './query-cache-policy';
import { rawReactiveFacade } from './reactive-read';

/** The item type of a page that is itself a list. */
type PageItem<Page> = Page extends readonly (infer Item)[] ? Item : never;

export type CumulativePagesOptions<Params, Page, Item = PageItem<Page>> = {
  /**
   * Derive the next request from the last page of the extent. Returning
   * `undefined` means there is no further page (`hasFurtherPages()` is then
   * `false`). Same contract as the `next` of `insertQueryPrefetch`.
   */
  readonly next: QueryPrefetchOptions<Params, Page>['next'];
} & ([Page] extends [readonly unknown[]]
  ? {
      /** The items of one page. Defaults to the page itself, a list. */
      readonly items?: (page: Page) => readonly Item[];
    }
  : {
      /** The items of one page. */
      readonly items: (page: Page) => readonly Item[];
    });

/**
 * Outputs produced by {@link insertCumulativePages}.
 *
 * - `pages`: the pages of the extent, in the order they were asked for, those
 *   not loaded yet left out.
 * - `items`: the items of those pages, concatenated.
 * - `hasFurtherPages`: whether `next` gives a request after the last page.
 * - `isExtending`: whether a page added to the extent is still loading.
 * - `extend`: asks for one more page — a write of the extent, like
 *   `queryParams.patch`; the query loads it because its params changed.
 */
export type CumulativePagesOutputs<Page, Item> = {
  pages: Signal<readonly Page[]>;
  items: Signal<readonly Item[]>;
  hasFurtherPages: Signal<boolean>;
  isExtending: Signal<boolean>;
  extend: () => void;
};

/**
 * Cumulative pagination ("load more") of a query with an `identifier`: the
 * extent is the list of pages asked for so far, each one kept alive by its own
 * entry. `extend` writes the next page's params to the query params — the query
 * loads it because its params changed, nothing is triggered. Changing the params
 * any other way (a new filter) starts a new extent.
 *
 * Params that cannot be written (a state, a function, a generator) are left as
 * they are: the query keeps the extent's request beside them until they change.
 * A query connected to a source cannot be extended. The query also cannot use a
 * finite `insertQueryCache({ gcTime })`: it would destroy the pages on screen,
 * so the composition throws.
 *
 * @example
 * ```ts
 * const page = signal({ cursor: 0 });
 * const feed = yield* query(
 *   'feed',
 *   {
 *     params: page,
 *     identifier: ({ cursor }) => String(cursor),
 *     loader: ({ params }) => loadFeed(params.cursor),
 *   },
 *   insertCumulativePages<{ cursor: number }, Feed>({
 *     next: ({ value }) =>
 *       value.nextCursor === undefined
 *         ? undefined
 *         : { cursor: value.nextCursor },
 *     items: (feedPage) => feedPage.rows,
 *   }),
 * );
 * const rows = yield* feed.items();
 * ```
 */
export function insertCumulativePages<
  Params,
  Page extends object,
  Item = PageItem<Page>,
>(options: CumulativePagesOptions<Params, Page, Item>) {
  return function* <
    Identifier extends string,
    Exceptions extends ResourceExceptionConstraints,
    Previous,
    Name extends string,
  >(
    context: InsertionByIdParams<
      Identifier,
      Page,
      Params,
      Exceptions,
      NoInfer<Previous>,
      Name
    >,
  ): Generator<
    ExposeRequestsOfRecord<CumulativePagesOutputs<Page, Item>>,
    void,
    unknown
  > {
    if (!('resourceById' in context)) {
      throw new TypeError('insertCumulativePages requires a query identifier.');
    }
    const { identifier, resourceById, resourceParamsSrc } = context;
    ɵdeclareCumulativePages(resourceById);
    const resources = rawReactiveFacade(resourceById);
    const source = rawReactiveFacade(resourceParamsSrc);
    // Params that cannot be written keep the extent's request beside them.
    const params = isWritable(source) ? source : writableViewOf(source);
    if (!params) {
      throw new TypeError(
        'insertCumulativePages cannot extend a query connected to a source: pass `params`, or a `method` you call.',
      );
    }
    const itemsOf =
      options.items ?? ((page: Page) => page as unknown as readonly Item[]);
    // The ids of the pages asked for, in order. Only `extend` appends to it.
    const extent = signal<readonly string[]>([]);

    // A params change that `extend` did not make (a new filter) restarts the
    // extent; going back to a page of the extent drops the pages after it.
    ɵdataEffect(() => {
      const current = params();
      const id = current == null ? undefined : identifier(current);
      untracked(() => {
        if (id === undefined) return;
        const ids = extent();
        const at = ids.indexOf(id);
        if (at === -1) extent.set([id]);
        else if (at < ids.length - 1) extent.set(ids.slice(0, at + 1));
      });
    });

    const pages = computed((): readonly Page[] => {
      const entries = resources();
      const loaded: Page[] = [];
      for (const id of extent()) {
        const value = entries[id as Identifier]?.value();
        if (value !== undefined) loaded.push(value);
      }
      return loaded;
    });
    const items = computed((): readonly Item[] => pages().flatMap(itemsOf));
    const last = computed(() => resources()[extent().at(-1) as Identifier]);
    const hasFurtherPages = computed(() => {
      const resource = last();
      const value = resource?.value();
      const current = resource?.paramSrc();
      if (value === undefined || current == null) return false;
      return options.next({ params: current, value }) !== undefined;
    });
    const isExtending = computed(() => {
      const resource = last();
      return (
        extent().length > 1 &&
        resource?.status() === 'loading' &&
        resource.value() === undefined
      );
    });
    const extend = () => {
      const resource = untracked(last);
      const value = resource?.value();
      const current = resource?.paramSrc();
      if (value === undefined || current == null) return;
      const next = options.next({ params: current, value });
      if (next === undefined) return;
      extent.update((ids) => [...ids, identifier(next)]);
      params.set(next);
    };

    yield* craftExpose('pages', pages);
    yield* craftExpose('items', items);
    yield* craftExpose('hasFurtherPages', hasFurtherPages);
    yield* craftExpose('isExtending', isExtending);
    yield* craftExpose('extend', extend);
  };
}

function writableViewOf<Params>(
  params: Signal<Params | undefined>,
):
  | (Signal<Params | undefined> & { set(value: Params | undefined): void })
  | undefined {
  return ɵWRITABLE_PARAMS_VIEW in params &&
    typeof params[ɵWRITABLE_PARAMS_VIEW] === 'function'
    ? params[ɵWRITABLE_PARAMS_VIEW]()
    : undefined;
}

function isWritable<Params>(
  params: Signal<Params | undefined>,
): params is Signal<Params | undefined> & {
  set(value: Params | undefined): void;
} {
  return 'set' in params && typeof params.set === 'function';
}
