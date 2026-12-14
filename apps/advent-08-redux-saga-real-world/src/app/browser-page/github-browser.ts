/**
 * Upstream `store.js`, `reducers/`, `sagas/index.js` and `actions/`, as one
 * Craft service owned by the page.
 *
 * Upstream's data layer is four watchers (`watchLoadUserPage`, …) that `take`
 * an action, `select` the cache, and `fork` a fetch only when the cache lacks
 * what the page needs (`requiredFields`). The fetch `put`s REQUEST / SUCCESS /
 * FAILURE actions that three reducers fold into one normalized cache.
 *
 * Here the cache is one `state`, and the sagas' decision is the `params` of two
 * queries that live in its insertion:
 *
 *   - `needsDetail` reads the place and the cache: the profile or repo to
 *     fetch, or nothing when the cache has the required fields;
 *   - `needsPage` reads the place, the lists and the "Load More" clicks: the
 *     next page of the current list, or nothing when it is cached.
 *
 * The saga's two `fork`s run side by side because the two queries do. A
 * response that lands is folded into the cache by the cache's own `on$`; once
 * the cache is complete, the params turn `undefined` and the query stays idle.
 */
import {
  craftComputed,
  craftMethod,
  craftService,
  on$,
  query,
  queryParams,
  state,
} from '@craft-ts/core';
import {
  askMore,
  cacheNote,
  cacheTally,
  cardOf,
  detailPath,
  detailToLoad,
  dismissError,
  failRequest,
  failureMessage,
  journalRows,
  listKey,
  listMode,
  listOf,
  loadingLabel,
  NO_CACHE,
  pageHeadline,
  pagePath,
  pageToLoad,
  parsePlace,
  requestLabel,
  rowsOf,
  sameDetail,
  samePage,
  storeDetail,
  storePage,
  targetCodec,
  type DetailRequest,
  type LandedPage,
  type Normalized,
  type PageRequest,
} from './github';
import { fetchDetail, fetchPage } from './github-api';

export const { GithubBrowser, provideGithubBrowser } = craftService(
  { name: 'GithubBrowser', providedIn: 'toProvide' },
  function* () {
    // `Explore`: `navigate(`/${value}`)`. The place is the address, so Back
    // and a shared link work; each "Go" is a history entry.
    const explore = yield* queryParams(
      'explore',
      {
        state: {
          target: { fallbackValue: '', codec: targetCodec },
        },
        queryParamsHandling: 'merge',
      },
      function* ({ patch, state: current }) {
        // One method per control: each is a history entry for the address.
        yield* craftMethod('submit', function* (target: string) {
          yield* patch({ target });
        });
        yield* craftMethod('openOwner', function* (target: string) {
          yield* patch({ target });
        });
        yield* craftMethod('openRow', function* (target: string) {
          yield* patch({ target });
        });
        yield* craftMethod('openRowOwner', function* (target: string) {
          yield* patch({ target });
        });
        yield* craftComputed('place', function* () {
          return parsePlace((yield* current()).target);
        });
      },
    );

    // `state.entities` + `state.pagination` + `state.errorMessage`, and the
    // two sagas that fill them: a query per `fork`.
    const cache = yield* state(
      'cache',
      NO_CACHE,
      function* ({ update, state: current }) {
        // `loadUser` / `loadRepo`: unless the cache has the required fields.
        const needsDetail = yield* craftComputed(
          'needsDetail',
          function* (): Generator<unknown, DetailRequest | undefined, unknown> {
            return detailToLoad(
              yield* explore.place(),
              (yield* current()).entities,
            );
          },
          { equal: sameDetail },
        );
        // `loadStarred` / `loadContributors`: the next page, unless cached.
        const needsPage = yield* craftComputed(
          'needsPage',
          function* (): Generator<unknown, PageRequest | undefined, unknown> {
            const { lists, wanted } = yield* current();
            return pageToLoad(yield* explore.place(), lists, wanted);
          },
          { equal: samePage },
        );

        const details = yield* query(
          'details',
          {
            params: function* () {
              return yield* needsDetail();
            },
            loader: function* ({ params, abortSignal }) {
              // Typed `| undefined` because `params` can be, but an idle query
              // (the cache has what the page needs) never calls its loader.
              if (!params) return undefined;
              return yield* fetchDetail(params, abortSignal);
            },
          },
          function* ({ exceptions }) {
            // `loadErrors.users[login]`: shown instead of "Loading…".
            yield* craftComputed('errorMessage', function* () {
              const { list } = yield* exceptions();
              return list.length > 0 ? failureMessage(list[0]) : '';
            });
          },
        );
        const pages = yield* query(
          'pages',
          {
            params: function* () {
              return yield* needsPage();
            },
            loader: function* ({ params, abortSignal }) {
              if (!params) return undefined;
              return yield* fetchPage(params, abortSignal);
            },
          },
          function* ({ exceptions }) {
            yield* craftComputed('errorMessage', function* () {
              const { list } = yield* exceptions();
              return list.length > 0 ? failureMessage(list[0]) : '';
            });
          },
        );

        // The reducers: a response that lands is folded into the cache, a
        // refusal raises the banner.
        yield* on$(details.events$, function* (event) {
          const request = yield* needsDetail();
          const label = request ? requestLabel(detailPath(request)) : '';
          if (event.type === 'resolved' && event.value) {
            const found: Normalized = event.value;
            yield* update((known) => storeDetail(known, found, label));
          }
          if (event.type === 'failed') {
            const message = failureMessage(event.error);
            yield* update((known) => failRequest(known, label, message));
          }
        });
        yield* on$(pages.events$, function* (event) {
          const request = yield* needsPage();
          const label = request
            ? requestLabel(pagePath(request), request.page)
            : '';
          if (event.type === 'resolved' && event.value) {
            const landed: LandedPage = event.value;
            yield* update((known) => storePage(known, landed, label));
          }
          if (event.type === 'failed') {
            const message = failureMessage(event.error);
            yield* update((known) => failRequest(known, label, message));
          }
        });

        // `loadMoreStarred(login)` / `loadMoreContributors(fullName)`.
        yield* craftMethod('loadMore', function* () {
          const list = listOf(yield* explore.place());
          if (list) {
            yield* update((known) => askMore(known, list.kind, list.id));
          }
        });
        // `RESET_ERROR_MESSAGE` ("Dismiss").
        yield* craftMethod('dismiss', function* () {
          yield* update(dismissError);
        });

        yield* craftComputed('entities', function* () {
          return (yield* current()).entities;
        });
        yield* craftComputed('lists', function* () {
          return (yield* current()).lists;
        });
        yield* craftComputed('errorMessage', function* () {
          return (yield* current()).errorMessage;
        });
        yield* craftComputed('detailError', function* () {
          return yield* details.errorMessage();
        });
        yield* craftComputed('isLoadingPage', function* () {
          return yield* pages.isLoading();
        });
        yield* craftComputed('pageFailed', function* () {
          return (yield* pages.errorMessage()) !== '';
        });
        yield* craftComputed('isBusy', function* () {
          return (yield* details.isLoading()) || (yield* pages.isLoading());
        });
        yield* craftComputed('journalRows', function* () {
          return journalRows(yield* current());
        });
        yield* craftComputed('tally', function* () {
          return cacheTally(yield* current());
        });
      },
    );

    // `UserPage` / `RepoPage`: what the cache can already show.
    const card = yield* craftComputed('card', function* () {
      return cardOf(yield* explore.place(), yield* cache.entities());
    });
    const headline = yield* craftComputed('headline', function* () {
      return pageHeadline(
        yield* explore.place(),
        yield* card(),
        yield* cache.detailError(),
      );
    });
    yield* craftComputed('headlineText', function* () {
      return (yield* headline()).text;
    });
    yield* craftComputed('hasHeadline', function* () {
      return (yield* headline()).state !== 'ready';
    });
    // Upstream returns the message alone: no list under "Couldn’t load …".
    yield* craftComputed('isReady', function* () {
      return (yield* headline()).state === 'ready';
    });
    // At most one: `forNode` binds the card's fields directly.
    yield* craftComputed('cards', function* () {
      const shown = yield* card();
      return shown ? [shown] : [];
    });
    yield* craftComputed('cacheNote', function* () {
      const place = yield* explore.place();
      const target = listOf(place);
      const lists = yield* cache.lists();
      return cacheNote(
        place,
        yield* card(),
        target !== undefined && listKey(target.kind, target.id) in lists,
        yield* cache.isBusy(),
      );
    });

    // `List.jsx`: `isFetching` is "a page is loading, or nothing was asked yet".
    const list = yield* craftComputed('list', function* () {
      const place = yield* explore.place();
      const target = listOf(place);
      const lists = yield* cache.lists();
      const known = target ? lists[listKey(target.kind, target.id)] : undefined;
      const rows = rowsOf(
        target?.kind,
        known?.ids ?? [],
        yield* cache.entities(),
      );
      const isFetching =
        (yield* cache.isLoadingPage()) ||
        (target !== undefined &&
          known === undefined &&
          !(yield* cache.pageFailed()));
      return {
        rows,
        isFetching,
        mode: listMode(rows.length, isFetching, known?.nextPage),
        hasMore: known !== undefined && known.pageCount > 0 && !!known.nextPage,
        loadingLabel: loadingLabel(place),
      };
    });
    yield* craftComputed('rows', function* () {
      return (yield* list()).rows;
    });
    yield* craftComputed('isLoadingList', function* () {
      return (yield* list()).mode === 'loading';
    });
    yield* craftComputed('isEmptyList', function* () {
      return (yield* list()).mode === 'empty';
    });
    yield* craftComputed('hasMore', function* () {
      return (yield* list()).hasMore;
    });
    yield* craftComputed('isFetching', function* () {
      return (yield* list()).isFetching;
    });
    yield* craftComputed('loadingLabel', function* () {
      return (yield* list()).loadingLabel;
    });
    yield* craftComputed('moreLabel', function* () {
      return (yield* list()).isFetching ? 'Loading...' : 'Load More';
    });
  },
);
