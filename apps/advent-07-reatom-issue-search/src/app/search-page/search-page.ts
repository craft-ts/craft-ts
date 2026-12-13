import {
  a,
  aside,
  craftComponent,
  div,
  forNode,
  header,
  heading,
  headingSection,
  ifNode,
  input,
  label,
  li,
  main,
  p,
  safeUrl,
  section,
  span,
  ul,
  withProviders,
} from '@craft-ts/component';
import { eventValue } from './dom-events';
import { IssueSearch, provideIssueSearch } from './issue-search';
import { search } from './issue-search.style';
import { FilterPanel } from './filter-panel';
import { IssueCard } from './issue-card';
import { IssueDetail } from './issue-detail';
import { Pagination } from './pagination';
import { SearchBar } from './search-bar';
import { SearchJournalPanel } from './search-journal-panel';

const SOURCE_URL =
  'https://github.com/reatom/reatom/tree/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search';

const MAPPING = [
  {
    upstream: '12 atoms (issueQuery … issuePerPage)',
    port: 'queryParams filters (dans l’URL), une méthode par contrôle',
  },
  {
    upstream: 'computed(async () => …).extend(withAsyncData())',
    port: 'query issues : params lit filters.request (equal: sameSearch)',
  },
  {
    upstream: 'await wrap(sleep(250))',
    port: 'craftSleep(250) dans le loader, annulé par de nouveaux params',
  },
  {
    upstream: 'abortVar.get()?.signal → fetch',
    port: 'abortSignal du loader → CraftHttpClient',
  },
  {
    upstream: '!issuesResource.ready() / issuesResource.error',
    port: 'issues.isLoading() / exceptions() → issues.errorMessage',
  },
  {
    upstream: 'currentPageAtom + issueIdAtom',
    port: 'queryParams navigation : ?issue=123 sur la même route',
  },
];

/** Upstream `app.tsx` + `AppShell` + `SearchPage.tsx`. */
export const SearchPage = craftComponent('SearchPage', () =>
  main({ class: search.root }, [
    header({ class: search.masthead }, [
      p({ class: search.eyebrow }, 'Avent CraftTS / 07'),
      p({ class: search.eyebrow }, '13 déc. 2026'),
    ]),
    section({ class: search.intro }, [
      p({ class: search.accentLabel }, 'Reatom → CraftTS'),
      heading({ class: search.title }, 'GitHub Issues Search'),
      p(
        { class: search.lede },
        'L’exemple « react-search » de Reatom : chaque frappe ou filtre relance la recherche, qui attend 250 ms puis interroge l’API GitHub. Une nouvelle frappe annule la recherche en cours — la pause comme la requête déjà partie : seuls les derniers filtres arrivent à l’écran. Le journal de droite montre chaque recherche annulée.',
      ),
    ]),
    div(
      { class: search.workbench },
      headingSection([
        FilterPanel(),
        section(
          { class: search.panel, 'aria-label': 'Résultats' },
          // Upstream `app.tsx`: `currentPage === 'issueDetail' && <IssuePage />`.
          ifNode(
            'issueOpen',
            IssueSearch.navigation.isOpen,
            () => IssueDetail(),
            () => [
              SearchBar(),
              ifNode('searching', IssueSearch.showOverlay, () =>
                p(
                  {
                    class: search.status,
                    role: 'status',
                    'data-testid': 'loading',
                  },
                  'Recherche…',
                ),
              ),
              ifNode('searchFailed', IssueSearch.issues.errorMessage, () =>
                p(
                  { class: search.error, 'data-testid': 'error' },
                  IssueSearch.issues.errorMessage,
                ),
              ),
              ifNode(
                'hasResults',
                IssueSearch.showResults,
                () =>
                  div({ class: search.panel }, [
                    p(
                      { class: search.found, 'data-testid': 'found' },
                      IssueSearch.foundLabel,
                    ),
                    div(
                      { class: search.list, 'data-testid': 'issue-list' },
                      forNode(
                        IssueSearch.issues.items,
                        {
                          track: (issue) => issue.id,
                          empty: () =>
                            p({ class: search.hint }, 'No issues found.'),
                        },
                        (issue) => IssueCard({ issue }),
                      ),
                    ),
                    ifNode('paginated', IssueSearch.issues.showPagination, () =>
                      Pagination(),
                    ),
                  ]),
                () =>
                  ifNode('idle', IssueSearch.filters.isBlank, () =>
                    p(
                      { class: search.hint, 'data-testid': 'empty-query' },
                      'Enter a search query to find GitHub issues',
                    ),
                  ),
              ),
            ],
          ),
        ),
        aside({ class: search.panel, 'aria-label': 'Inspecteur' }, [
          SearchJournalPanel(),
          label({ class: search.field, htmlFor: 'github-token' }, [
            span({ class: search.accentLabel }, 'GitHub token (optionnel)'),
            input('githubToken', {
              id: 'github-token',
              type: 'password',
              class: search.control,
              placeholder: 'ghp_…',
              autocomplete: 'off',
              value: IssueSearch.githubAuth.token,
              *input(event: Event) {
                yield* IssueSearch.githubAuth.setToken(eventValue(event));
              },
            }),
          ]),
          p({ class: search.accentLabel }, 'Amont → portage'),
          ul(
            { class: search.mapping },
            MAPPING.map(({ upstream, port }) =>
              li({ class: search.mappingRow }, [
                span({ class: search.code }, upstream),
                ' → ',
                span({ class: search.code }, port),
              ]),
            ),
          ),
          a(
            'openUpstreamReatom',
            {
              class: search.source,
              href: safeUrl(SOURCE_URL),
              'data-navigation': 'external',
            },
            'Exemple officiel Reatom ↗',
          ),
        ]),
      ]),
    ),
  ]),
).pipe(withProviders(() => [provideIssueSearch()]));
