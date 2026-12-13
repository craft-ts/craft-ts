/**
 * The data of the Reatom "react-search" example, as pure functions.
 *
 * Upstream keeps them in `api/types.ts`, `api/github.ts` (`searchIssues`,
 * `enhanceIssue`, `mockLabels`, `mockLanguages`) and in the components
 * (`Pagination.tsx`, `SearchPage.tsx`). Everything here needs neither a clock
 * nor the network; the store (`issue-search.ts`) says when each one applies.
 */

/** Upstream `User`. */
export interface User {
  readonly login: string;
  readonly id: number;
  readonly avatar_url: string;
  readonly html_url: string;
}

/** Upstream `Label`. */
export interface Label {
  readonly id: number;
  readonly name: string;
  readonly color: string;
  readonly description?: string;
}

/** Upstream `Issue`, with the `repository` added by `enhanceIssue`. */
export interface Issue {
  readonly id: number;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly state: 'open' | 'closed';
  readonly html_url: string;
  readonly user: User;
  readonly labels: readonly Label[];
  readonly comments: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly repository_url: string;
  readonly repository: {
    readonly name: string;
    readonly full_name: string;
    readonly html_url: string;
  };
}

/** Upstream `IssuesResponse`. */
export interface IssuesResponse {
  readonly total_count: number;
  readonly incomplete_results: boolean;
  readonly items: readonly Issue[];
}

export type IssueState = 'open' | 'closed' | 'all';
export type IssueSort = 'created' | 'updated' | 'comments';
export type SortDirection = 'asc' | 'desc';

/**
 * Upstream `SearchFilters`, one field per atom of `search/model.ts`
 * (`issueQuery`, `issueState`, … `issuePerPage`). `sort` is `''` when the
 * clearable sort select is cleared (upstream: `null` cast to `IssueSort`).
 */
export interface SearchFilters {
  readonly query: string;
  readonly state: IssueState;
  readonly labels: readonly string[];
  readonly language: string;
  readonly author: string;
  readonly assignee: string;
  readonly mentions: string;
  readonly sort: IssueSort | '';
  readonly direction: SortDirection;
  readonly since: string;
  readonly page: number;
  readonly perPage: number;
}

/** What the loader needs: the filters and the optional token (`githubAuth`). */
export interface SearchRequest {
  readonly filters: SearchFilters;
  readonly token: string;
}

/**
 * The initial value of each upstream atom. One deliberate change: upstream
 * starts `issuePage` at `0`, which makes `Pagination` print "Showing -9-0 of …"
 * and leaves no page selected; here it starts at 1 (see README, ◆ REVIEW).
 */
export const DEFAULT_FILTERS: SearchFilters = {
  query: '',
  state: 'open',
  labels: [],
  language: '',
  author: '',
  assignee: '',
  mentions: '',
  sort: 'updated',
  direction: 'asc',
  since: '',
  page: 1,
  perPage: 10,
};

/** Upstream `await wrap(sleep(250))` inside `issuesResource`. */
export const SEARCH_DEBOUNCE_MS = 250;

/** Upstream `Math.min(…, 100) // GitHub API limit`. */
export const MAX_PAGES = 100;

export const PER_PAGE_CHOICES: readonly number[] = [10, 20, 50];

/** Upstream: what `issuesResource` returns while the query is empty. */
export const EMPTY_RESPONSE: IssuesResponse = {
  items: [],
  total_count: 0,
  incomplete_results: false,
};

/** Upstream `mockLabels`. */
export const LABELS: readonly Label[] = [
  {
    id: 1,
    name: 'bug',
    color: 'd73a4a',
    description: "Something isn't working",
  },
  {
    id: 2,
    name: 'enhancement',
    color: 'a2eeef',
    description: 'A new feature or request',
  },
  {
    id: 3,
    name: 'documentation',
    color: '0075ca',
    description: 'Improvements or additions to documentation',
  },
  {
    id: 4,
    name: 'good first issue',
    color: '7057ff',
    description: 'Good for newcomers',
  },
  {
    id: 5,
    name: 'help wanted',
    color: '008672',
    description: 'Extra attention is needed',
  },
];

/** Upstream `mockLanguages`. */
export const LANGUAGES: readonly string[] = [
  'JavaScript',
  'TypeScript',
  'Python',
  'Java',
  'Go',
  'Rust',
  'C#',
  'C++',
  'PHP',
  'Ruby',
];

const ISSUE_STATES: readonly IssueState[] = ['all', 'open', 'closed'];
const SORTS: readonly IssueSort[] = ['created', 'updated', 'comments'];
const DIRECTIONS: readonly SortDirection[] = ['asc', 'desc'];

/**
 * URL codecs of the filters (`?query=…&labels=bug,help wanted&page=2`). A
 * value the codec does not know falls back to the upstream initial value.
 */
export const filterCodecs = {
  text: { decode: (value: string) => value, encode: (value: string) => value },
  state: {
    decode: (value: string): IssueState =>
      ISSUE_STATES.find((state) => state === value) ?? DEFAULT_FILTERS.state,
    encode: (value: IssueState) => value,
  },
  labels: {
    decode: (value: string): readonly string[] =>
      value
        .split(',')
        .filter((name) => LABELS.some((label) => label.name === name)),
    encode: (value: readonly string[]) => value.join(','),
  },
  /** The clearable sort select: `''` clears it. */
  sort: {
    decode: (value: string): IssueSort | '' =>
      SORTS.find((sort) => sort === value) ?? '',
    encode: (value: IssueSort | '') => value,
  },
  direction: {
    decode: (value: string): SortDirection =>
      DIRECTIONS.find((direction) => direction === value) ??
      DEFAULT_FILTERS.direction,
    encode: (value: SortDirection) => value,
  },
  page: {
    decode: (value: string): number => {
      const page = Number.parseInt(value, 10);
      return page >= 1 && page <= MAX_PAGES ? page : DEFAULT_FILTERS.page;
    },
    encode: (value: number) => String(value),
  },
  perPage: {
    decode: (value: string): number =>
      PER_PAGE_CHOICES.find((choice) => String(choice) === value) ??
      DEFAULT_FILTERS.perPage,
    encode: (value: number) => String(value),
  },
  /** `?issue=123` — upstream `navigation.issueIdAtom` (`null`: the search). */
  issue: {
    decode: (value: string): number => {
      const issue = Number.parseInt(value, 10);
      return issue > 0 ? issue : 0;
    },
    encode: (value: number) => String(value),
  },
};

/** A label checkbox toggles its name in the multi-select value. */
export function toggleLabel(
  labels: readonly string[],
  name: string,
): readonly string[] {
  return labels.includes(name)
    ? labels.filter((label) => label !== name)
    : [...labels, name];
}

/** Upstream `searchIssues`: the `q` qualifiers, in upstream order. */
export function searchQualifiers(filters: SearchFilters): string {
  let q = filters.query;
  if (filters.state) q += ` state:${filters.state}`;
  for (const label of filters.labels) q += ` label:"${label}"`;
  if (filters.language) q += ` language:${filters.language}`;
  if (filters.author) q += ` author:${filters.author}`;
  if (filters.assignee) q += ` assignee:${filters.assignee}`;
  if (filters.mentions) q += ` mentions:${filters.mentions}`;
  return q;
}

/** Upstream `searchIssues`: the query string of `GET /search/issues`. */
export function searchParams(filters: SearchFilters): URLSearchParams {
  const params = new URLSearchParams({
    q: searchQualifiers(filters),
    page: filters.page.toString(),
    per_page: filters.perPage.toString(),
  });
  if (filters.sort) params.append('sort', filters.sort);
  if (filters.direction) params.append('order', filters.direction);
  return params;
}

export const GITHUB_SEARCH_URL = 'https://api.github.com/search/issues';

/** Upstream `githubAcceptHeaders(token)`. */
export function githubHeaders(token: string): Readonly<Record<string, string>> {
  return token
    ? {
        Accept: 'application/vnd.github.v3+json',
        Authorization: `Bearer ${token}`,
      }
    : { Accept: 'application/vnd.github.v3+json' };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const text = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

function decodeUser(value: unknown): User {
  const user = isRecord(value) ? value : {};
  return {
    login: text(user['login'], 'ghost'),
    id: count(user['id']),
    avatar_url: text(user['avatar_url']),
    html_url: text(user['html_url']),
  };
}

function decodeLabel(value: unknown): Label {
  const label = isRecord(value) ? value : {};
  return {
    id: count(label['id']),
    name: text(label['name']),
    color: text(label['color'], '888888'),
    description: text(label['description']),
  };
}

/** Upstream `enhanceIssue`: `owner/name` from the last two URL segments. */
export function repositoryOf(repositoryUrl: string): Issue['repository'] {
  const parts = repositoryUrl.split('/');
  const owner = parts[parts.length - 2] ?? '';
  const name = parts[parts.length - 1] ?? '';
  return {
    name,
    full_name: `${owner}/${name}`,
    html_url: `https://github.com/${owner}/${name}`,
  };
}

function decodeIssue(value: unknown): Issue {
  const issue = isRecord(value) ? value : {};
  const repositoryUrl = text(issue['repository_url']);
  return {
    id: count(issue['id']),
    number: count(issue['number']),
    title: text(issue['title']),
    body: text(issue['body']),
    state: issue['state'] === 'closed' ? 'closed' : 'open',
    html_url: text(issue['html_url']),
    user: decodeUser(issue['user']),
    labels: Array.isArray(issue['labels'])
      ? issue['labels'].map(decodeLabel)
      : [],
    comments: count(issue['comments']),
    created_at: text(issue['created_at']),
    updated_at: text(issue['updated_at']),
    repository_url: repositoryUrl,
    repository: repositoryOf(repositoryUrl),
  };
}

/**
 * Upstream `response.json() as IssuesResponse` then `items.map(enhanceIssue)`.
 * Here the body is decoded: a field GitHub leaves out cannot break a template.
 */
export function decodeIssuesResponse(body: unknown): IssuesResponse {
  if (!isRecord(body)) return EMPTY_RESPONSE;
  return {
    total_count: count(body['total_count']),
    incomplete_results: body['incomplete_results'] === true,
    items: Array.isArray(body['items']) ? body['items'].map(decodeIssue) : [],
  };
}

/**
 * Upstream `throw Object.assign(new Error('HTTP Error: …'), meta)`: GitHub's
 * JSON `message`, when there is one, replaces the status text.
 */
export function githubErrorMessage(status: number, body: unknown): string {
  const message = isRecord(body) ? body['message'] : undefined;
  return typeof message === 'string' && message
    ? message
    : `HTTP Error: ${status}`;
}

/** Upstream `Pagination`: `Math.min(Math.ceil(total / perPage), 100)`. */
export function totalPages(total: number, perPage: number): number {
  return Math.min(Math.ceil(total / perPage), MAX_PAGES);
}

/** Upstream `Showing {(page - 1) * perPage + 1}-{min(page * perPage, total)} of {total} results`. */
export function rangeLabel(
  page: number,
  perPage: number,
  total: number,
): string {
  return `Showing ${(page - 1) * perPage + 1}-${Math.min(page * perPage, total)} of ${total} results`;
}

/** Upstream `Found {total_count.toLocaleString()} issues for "{query}"`. */
export function foundLabel(total: number, query: string): string {
  return `Found ${total.toLocaleString('en-US')} issues for "${query}"`;
}

/** One `IssueCard` (and the `IssuePage`), ready to bind. */
export interface IssueView {
  readonly id: number;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly state: string;
  readonly login: string;
  readonly avatarUrl: string;
  readonly labels: readonly string[];
  readonly repository: string;
  readonly htmlUrl: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly comments: string;
}

export function issueView(issue: Issue): IssueView {
  return {
    id: issue.id,
    number: issue.number,
    title: issue.title,
    body: issue.body,
    state: issue.state,
    login: issue.user.login,
    avatarUrl: issue.user.avatar_url,
    labels: issue.labels.map((label) => label.name),
    repository: issue.repository.full_name,
    htmlUrl: issue.html_url,
    createdAt: issue.created_at.slice(0, 10),
    updatedAt: issue.updated_at.slice(0, 10),
    comments: `${issue.comments} comment(s)`,
  };
}

/** A short form of the filters, for the search journal. */
export function requestSummary(filters: SearchFilters): string {
  return `${searchQualifiers(filters)} · page ${filters.page}/${filters.perPage}`;
}

/**
 * The message of a failed search, whatever produced it: GitHub's refusal
 * (`GithubSearchFailed`), the network, or the decoder. Upstream shows
 * `Error: {issuesError()?.message || 'Unknown error'}`.
 */
export function failureMessage(exception: unknown): string {
  if (!isRecord(exception)) return '';
  const payload = exception['payload'];
  if (isRecord(payload) && typeof payload['message'] === 'string') {
    return payload['message'];
  }
  const tag = exception['_tag'];
  return typeof tag === 'string' ? tag : 'Unknown error';
}

/**
 * Two filters ask GitHub the same thing when they build the same request.
 * Reatom re-runs `issuesResource` only when an atom it read changes; the query
 * compares its params with this, so a URL change that leaves the search
 * untouched (`?issue=…`) does not search again.
 */
export function sameSearch(a: SearchFilters, b: SearchFilters): boolean {
  return searchParams(a).toString() === searchParams(b).toString();
}
