import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';

/**
 * Upstream routes `/:login` and `/:login/:name`. Here the page is one route
 * and the place is a query parameter (`#/?target=gaearon/redux`): the cache
 * is owned by the page, so it outlives every navigation inside it.
 */
export const { githubBrowserRoutes } = craftRoutes('githubBrowser', [
  craftRoute(
    '',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./browser-page/browser-page')).then(
          (entry) => entry.BrowserPage,
        ),
      ),
    },
    // The queries capture their failures and the page prints them, like
    // upstream (`Couldn’t load …` and the red banner): the page stays usable.
    {
      GithubRequestFailed: craftExceptionHandler(function* ({ noop }) {
        return noop();
      }),
      HttpError: craftExceptionHandler(function* ({ noop }) {
        return noop();
      }),
      HttpResponseDecodeError: craftExceptionHandler(function* ({ noop }) {
        return noop();
      }),
    },
  ),
  { path: '**', redirectTo: '' },
]);

assertExhaustiveRouteExceptions(githubBrowserRoutes);

type _CanRunBrowser = CanRun<
  RouteCheckedDI<
    ComponentDepsOf<
      (typeof import('./browser-page/browser-page'))['BrowserPage']
    >,
    never,
    never,
    'component: '
  >
>;
