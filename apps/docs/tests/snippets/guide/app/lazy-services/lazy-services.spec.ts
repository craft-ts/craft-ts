// @vitest-environment jsdom
import { CraftRouterOutlet } from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import {
  provideCraftRouter,
  type CraftRouteExceptionType,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

import type { Result } from './search';

// #region service
import {
  asyncProcess,
  craftLazy,
  craftService,
  craftUntilSettled,
} from '@craft-ts/core';

export const { Search, provideSearch } = craftService(
  { name: 'Search', providedIn: 'toProvide' },
  function* () {
    // `searchModule.method(true)` loads the chunk; call it early to prefetch
    const searchModule = yield* asyncProcess('searchModule', {
      method: (prefetch: true) => prefetch,
      loader: function* () {
        return yield* craftLazy(({ withRetry }) =>
          withRetry(import('./search')),
        );
      },
    });

    // run a search on a user action: searchResult.method(q) sets the params
    yield* asyncProcess('searchResult', {
      method: (q: string) => q,
      loader: function* ({ params: q }) {
        const { search } = yield* craftUntilSettled(searchModule); // wait for the chunk
        return yield* search(q);
      },
    });
  },
);
// #endregion service

// #region template
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  span,
} from '@craft-ts/component';
import { withProviders } from '@craft-ts/core';
import { ui } from './lazy-services.style';

export const SearchBox = craftComponent('SearchBox', () =>
  div([
    button(
      'search',
      {
        type: 'button',
        focus: function* () {
          yield* Search.searchModule.method(true);
        },
        click: function* () {
          yield* Search.searchResult.method('craft');
        },
      },
      'Search',
    ),
    div({ class: ui.status }, [
      asyncStateNode(Search.searchResult, {
        idle: () => span('Type to search'),
        loading: () => span('Loading…'),
        exception: {
          CRAFT_LAZY_LOAD_ERROR: () => span('The search could not be loaded.'),
          E1: () => span('Enter a query.'),
          E2: () => span('Unsupported query.'),
        },
      }),
    ]),
    forNode(
      Search.searchResult.settledValue,
      { track: (result) => result.id, empty: () => span('No results') },
      (result) =>
        span(function* () {
          return (yield* result()).label;
        }),
    ),
  ]),
).pipe(withProviders(() => [provideSearch()]));
// #endregion template

// #region route
import {
  catchTag,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
} from '@craft-ts/core';
import { loadCraftComponent } from '@craft-ts/component';

export const { searchRoutes } = craftRoutes('search', [
  craftRoute(
    'search',
    {
      ...loadCraftComponent(async () => SearchBox),
      canActivate: function* () {
        const { search } = yield* craftLazy(({ withRetry }) =>
          withRetry(import('./search')),
        );
        yield* search('craft'); // may raise E1 | E2
        return true;
      },
    },
    {
      // one handler per code the guard can produce
      CRAFT_LAZY_LOAD_ERROR: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/offline');
      }),
      E1: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/');
      }),
      E2: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ).withProviders(() => [provideSearch()]),
]);
// #endregion route

export const { Recovering, provideRecovering } = craftService(
  { name: 'Recovering', providedIn: 'toProvide' },
  function* () {
    yield* asyncProcess('withFallback', {
      method: (load: true) => load,
      // #region fallback
      loader: function* () {
        return yield* craftLazy(({ withRetry }) =>
          withRetry(import('./search')),
        ).pipe(
          catchTag('CRAFT_LAZY_LOAD_ERROR', function* () {
            return yield* craftLazy(({ withRetry }) =>
              withRetry(import('./search-fallback')),
            );
          }),
        );
      },
      // #endregion fallback
    });

    const searchModule = yield* asyncProcess('searchModule', {
      method: (prefetch: true) => prefetch,
      loader: function* () {
        return yield* craftLazy(({ withRetry }) =>
          withRetry(import('./search')),
        );
      },
    });

    yield* asyncProcess('searchResult', {
      method: (q: string) => q,
      // #region business
      loader: function* ({ params: q }) {
        const { search } = yield* craftUntilSettled(searchModule);
        return yield* search(q).pipe(
          catchTag('E1', function* () {
            const none: Result[] = [];
            return none;
          }),
          // E2 stays in searchResult.exception()
        );
      },
      // #endregion business
    });
  },
);

// #region retry
import { craftAppConfig, provideCraftLazyLoadRetry } from '@craft-ts/core';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    provideCraftLazyLoadRetry({
      attempts: 2,
      delayMs: (_error, context) => 250 * context.attempt,
      shouldRetry: (error) => error instanceof TypeError,
    }),
  ]),
);
// #endregion retry

afterEach(() => document.body.replaceChildren());

describe('guide/app/lazy-services.md', () => {
  it('prefetches the module on focus, then runs a search', async () => {
    const rendered = await renderCraftComponent(SearchBox, {});
    const element = document.body.querySelector('button')!;
    element.focus();
    element.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.body.textContent).toContain('Result for craft');
  });

  it('runs the guard, which loads the chunk, then opens the route', async () => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(searchRoutes.toRoutes()) as never,
    });
    const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
    await router?.navigateByUrl('/search');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.body.textContent).toContain('Type to search');
  });
});

declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    search: {
      E2: CraftRouteExceptionType<typeof searchRoutes, 'search', 'E2'>;
    };
  }
}
