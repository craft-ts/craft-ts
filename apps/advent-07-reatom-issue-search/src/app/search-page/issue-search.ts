/**
 * Upstream `components/search/model.ts`, `navigation/model.ts` and
 * `githubAuth`, as one Craft service owned by the search page.
 *
 * The heart of the example is `issuesResource`:
 *
 *   computed(async () => {
 *     … read every filter atom …
 *     await wrap(sleep(250))
 *     return await wrap(searchIssues(filters))
 *   }).extend(withAsyncData())
 *
 * Reading an atom subscribes the computation to it; when one changes, Reatom
 * aborts the running computation — the 250 ms pause, or the `fetch` that
 * follows it — and starts a new one. The pause is a debounce made of
 * cancellation, and the last filters always win.
 *
 * Here the filters are `queryParams` (they live in the URL), the computation
 * is a `query` whose `params` read them, and its loader waits with
 * `craftSleep` before calling GitHub with the loader's `abortSignal`. New
 * params abort the running load: the same race, with no debounce operator.
 */
import {
  craftComputed,
  craftMethod,
  craftService,
  CraftTemporalRuntime,
  craftSleep,
  on$,
  query,
  queryParams,
  state,
} from '@craft-ts/core';
import {
  DEFAULT_FILTERS,
  EMPTY_RESPONSE,
  failureMessage,
  filterCodecs,
  foundLabel,
  issueView,
  LABELS,
  rangeLabel,
  sameSearch,
  SEARCH_DEBOUNCE_MS,
  toggleLabel,
  totalPages,
  type IssuesResponse,
  type SearchFilters,
} from './github';
import { searchIssues } from './github-api';
import {
  journalRows,
  journalTally,
  NO_ATTEMPTS,
  recordAttempt,
  attemptNews,
} from './search-journal';

/** Upstream `<Chip value="all">All</Chip>` … */
const STATE_CHOICES = [
  { value: 'all', text: 'All' },
  { value: 'open', text: 'Open' },
  { value: 'closed', text: 'Closed' },
];

const field = <Value>(
  fallbackValue: Value,
  codec: {
    decode: (value: string) => Value;
    encode: (value: Value) => string;
  },
) => ({ fallbackValue, codec });

export const { IssueSearch, provideIssueSearch } = craftService(
  { name: 'IssueSearch', providedIn: 'toProvide' },
  function* () {
    // The filter atoms of `model.ts` (`issueQuery` … `issuePerPage`). Each
    // method is the `onChange` of one control of `SearchBar`, `FilterPanel`
    // or `Pagination`. `issueMentions` and `issueSince` have no control
    // upstream: they keep their initial `''` (see `DEFAULT_FILTERS`).
    const filters = yield* queryParams(
      'filters',
      {
        state: {
          query: field(DEFAULT_FILTERS.query, filterCodecs.text),
          state: field(DEFAULT_FILTERS.state, filterCodecs.state),
          labels: field(DEFAULT_FILTERS.labels, filterCodecs.labels),
          language: field(DEFAULT_FILTERS.language, filterCodecs.text),
          author: field(DEFAULT_FILTERS.author, filterCodecs.text),
          assignee: field(DEFAULT_FILTERS.assignee, filterCodecs.text),
          sort: field(DEFAULT_FILTERS.sort, filterCodecs.sort),
          direction: field(DEFAULT_FILTERS.direction, filterCodecs.direction),
          page: field(DEFAULT_FILTERS.page, filterCodecs.page),
          perPage: field(DEFAULT_FILTERS.perPage, filterCodecs.perPage),
        },
        // `?issue=` stays; a keystroke replaces the entry instead of
        // stacking one per letter in the history.
        queryParamsHandling: 'merge',
        replaceUrl: true,
      },
      function* ({ state: current, patch }) {
        yield* craftMethod('setQuery', function* (query: string) {
          yield* patch({ query });
        });
        yield* craftMethod('setState', function* (value: string) {
          yield* patch({ state: filterCodecs.state.decode(value) });
        });
        yield* craftMethod('toggleLabel', function* (name: string) {
          const { labels } = yield* current();
          yield* patch({ labels: toggleLabel(labels, name) });
        });
        yield* craftMethod('setLanguage', function* (language: string) {
          yield* patch({ language });
        });
        yield* craftMethod('setAuthor', function* (author: string) {
          yield* patch({ author });
        });
        yield* craftMethod('setAssignee', function* (assignee: string) {
          yield* patch({ assignee });
        });
        yield* craftMethod('setSort', function* (value: string) {
          yield* patch({ sort: filterCodecs.sort.decode(value) });
        });
        yield* craftMethod('setDirection', function* (value: string) {
          yield* patch({ direction: filterCodecs.direction.decode(value) });
        });
        // "Reset to first page when changing items per page".
        yield* craftMethod('setPerPage', function* (value: string) {
          yield* patch({
            perPage: filterCodecs.perPage.decode(value),
            page: 1,
          });
        });
        yield* craftMethod('previousPage', function* () {
          const { page } = yield* current();
          yield* patch({ page: Math.max(1, page - 1) });
        });
        yield* craftMethod('nextPage', function* () {
          const { page } = yield* current();
          yield* patch({ page: page + 1 });
        });

        // The search the filters describe. Reatom re-runs `issuesResource`
        // only when an atom it read changes; here the URL also carries
        // `?issue=`, so the request keeps its identity until the search
        // itself changes (`equal: sameSearch`).
        yield* craftComputed(
          'request',
          function* (): Generator<unknown, SearchFilters, unknown> {
            return { ...DEFAULT_FILTERS, ...(yield* current()) };
          },
          { equal: sameSearch },
        );
        // `{!query && <Text>Enter a search query…</Text>}`
        yield* craftComputed('isBlank', function* () {
          return (yield* current()).query === '';
        });
        // `FilterPanel`: the state chips and the label multi-select.
        yield* craftComputed('stateChoices', function* () {
          const selected = (yield* current()).state;
          return STATE_CHOICES.map((choice) => ({
            ...choice,
            checked: choice.value === selected,
          }));
        });
        yield* craftComputed('labelChoices', function* () {
          const selected = (yield* current()).labels;
          return LABELS.map((label) => ({
            name: label.name,
            checked: selected.includes(label.name),
          }));
        });
      },
    );

    // `navigation/model.ts`: `currentPageAtom` + `issueIdAtom`, as `?issue=`.
    const navigation = yield* queryParams(
      'navigation',
      {
        state: { issue: field(0, filterCodecs.issue) },
        // The filters stay; opening an issue is a history entry (Back works).
        queryParamsHandling: 'merge',
      },
      function* ({ patch, state: opened }) {
        yield* craftMethod('open', function* (issue: number) {
          yield* patch({ issue });
        });
        yield* craftMethod('back', function* () {
          yield* patch({ issue: 0 });
        });
        yield* craftComputed('isOpen', function* () {
          return (yield* opened()).issue > 0;
        });
      },
    );

    // `githubAuth`: an optional token, sent as `Authorization: Bearer …`.
    // Upstream reads it inside the `searchIssues` action, so typing a token
    // does not search again; the loader reads it the same way.
    const githubAuth = yield* state(
      'githubAuth',
      { token: '' },
      function* ({ set, state: auth }) {
        yield* craftMethod('setToken', (token: string) => set({ token }));
        yield* craftComputed('token', function* () {
          return (yield* auth()).token;
        });
      },
    );

    // `issuesResource`.
    const issues = yield* query(
      'issues',
      {
        params: function* () {
          return yield* filters.request();
        },
        loader: function* ({ params, abortSignal }) {
          // `if (!query) return { items: [], total_count: 0, … }`: no pause.
          if (!params.query) return EMPTY_RESPONSE;
          // `await wrap(sleep(250))`: cancelled if the filters change meanwhile.
          yield* craftSleep(SEARCH_DEBOUNCE_MS, {
            owner: 'issue-search-pause',
          });
          // `await wrap(searchIssues(filters))`: aborted the same way.
          const { token } = yield* githubAuth();
          return yield* searchIssues({ filters: params, token }, abortSignal);
        },
      },
      function* ({ resource, exceptions }) {
        const response = yield* craftComputed('response', function* () {
          const value: IssuesResponse | undefined = yield* resource.value();
          return value ?? EMPTY_RESPONSE;
        });
        // `issuesError = issuesResource.error`, shown as `Error: {message}`.
        yield* craftComputed('errorMessage', function* () {
          const { list } = yield* exceptions();
          const message = list.length > 0 ? failureMessage(list[0]) : '';
          return message ? `Error: ${message}` : '';
        });
        yield* craftComputed('items', function* () {
          return (yield* response()).items.map(issueView);
        });
        // `Pagination`: `if (isIssuesLoading() || total_count === 0) return null`.
        yield* craftComputed('showPagination', function* () {
          return (
            !(yield* resource.isLoading()) &&
            (yield* response()).total_count > 0
          );
        });
      },
    );

    // Not upstream: a line per loader run, so the cancellations are visible.
    // The query says when a run starts and settles (`events$`); a run that a
    // newer one replaced never settles.
    yield* state(
      'journal',
      NO_ATTEMPTS,
      function* ({ update, state: journal }) {
        yield* on$(issues.events$, function* (event) {
          const at = yield* CraftTemporalRuntime.now();
          const request = yield* filters.request();
          yield* update((current) =>
            recordAttempt(
              current,
              attemptNews(event, request, at),
              SEARCH_DEBOUNCE_MS,
            ),
          );
        });
        yield* craftComputed('rows', function* () {
          return journalRows(yield* journal());
        });
        yield* craftComputed('tally', function* () {
          return journalTally(yield* journal());
        });
      },
    );

    // `<LoadingOverlay visible={isIssuesLoading() && !!query} />`
    yield* craftComputed('showOverlay', function* () {
      return (yield* issues.isLoading()) && (yield* filters.query()) !== '';
    });

    // `{!isIssuesLoading() && query && (<Stack>…</Stack>)}`
    yield* craftComputed('showResults', function* () {
      return !(yield* issues.isLoading()) && (yield* filters.query()) !== '';
    });

    yield* craftComputed('foundLabel', function* () {
      const { total_count } = yield* issues.response();
      return foundLabel(total_count, yield* filters.query());
    });

    // `Pagination`: hidden while loading or when nothing was found.
    yield* craftComputed('pagination', function* () {
      const total = (yield* issues.response()).total_count;
      const { page, perPage } = yield* filters();
      const pages = totalPages(total, perPage);
      return {
        range: rangeLabel(page, perPage, total),
        position: `Page ${page} / ${pages}`,
        perPage: String(perPage),
        isFirst: page <= 1,
        isLast: page >= pages,
      };
    });

    // `IssuePage`: the issue from the current results, by its number.
    const openIssue = yield* craftComputed('openIssue', function* () {
      const { issue } = yield* navigation();
      return (yield* issues.items()).find(
        (candidate) => candidate.number === issue,
      );
    });
    yield* craftComputed('detailFound', function* () {
      return (yield* openIssue()) !== undefined;
    });
    yield* craftComputed('detailHeading', function* () {
      const { issue: wanted } = yield* navigation();
      const issue = (yield* issues.items()).find(
        (candidate) => candidate.number === wanted,
      );
      return issue?.title ?? `Issue #${wanted} is not in the current results`;
    });
    yield* craftComputed('detailFacts', function* () {
      const issue = yield* openIssue();
      return issue
        ? [
            `Issue #${issue.number} · ${issue.repository}`,
            `Status: ${issue.state}`,
            `Author: ${issue.login}`,
            `Created At: ${issue.createdAt}`,
            `Updated At: ${issue.updatedAt}`,
            issue.comments,
          ]
        : [];
    });
    yield* craftComputed('detailBody', function* () {
      return (yield* openIssue())?.body ?? '';
    });
    yield* craftComputed('detailUrl', function* () {
      return (yield* openIssue())?.htmlUrl ?? '';
    });
  },
);
