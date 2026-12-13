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
 * Upstream switches between the search and an issue with atoms
 * (`currentPageAtom`, `issueIdAtom`). Here both are the same route, and the
 * open issue is a query parameter (`#/search?query=…&issue=123`): the filters
 * and the results stay when the issue closes.
 */
export const { issueSearchRoutes } = craftRoutes('issueSearch', [
  { path: '', redirectTo: '/search' },
  craftRoute(
    'search',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./search-page/search-page')).then(
          (entry) => entry.SearchPage,
        ),
      ),
    },
    // The search query captures its failures and the page prints them, like
    // upstream `Error: {issuesError()?.message}`: the page stays usable, and
    // the next keystroke searches again.
    {
      GithubSearchFailed: craftExceptionHandler(function* ({ noop }) {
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
  { path: '**', redirectTo: '/search' },
]);

assertExhaustiveRouteExceptions(issueSearchRoutes);

type _CanRunSearch = CanRun<
  RouteCheckedDI<
    ComponentDepsOf<(typeof import('./search-page/search-page'))['SearchPage']>,
    never,
    never,
    'component: search'
  >
>;
