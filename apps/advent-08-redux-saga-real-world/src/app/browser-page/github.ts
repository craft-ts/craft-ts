/**
 * The data of the Redux-Saga "real-world" example, as pure functions.
 *
 * Upstream keeps them in `services/api.js` (normalizr schemas, `callApi`),
 * `reducers/index.js` (`entities`, `errorMessage`), `reducers/paginate.js`,
 * `reducers/selectors.js` and the "required fields" test of the sagas.
 * Everything here needs neither the network nor a store; the service
 * (`github-browser.ts`) says when each one applies.
 */

/** A user as the cache knows it. `name` is only there once the profile was fetched. */
export interface UserEntity {
  readonly login: string;
  readonly avatarUrl: string;
  readonly name?: string | null;
}

/** A repo as the cache knows it. `owner` is a login: the user lives in `users`. */
export interface RepoEntity {
  readonly fullName: string;
  readonly name: string;
  readonly owner: string;
  readonly description?: string | null;
}

/** Upstream `state.entities`: normalizr's flat form of every response seen so far. */
export interface Entities {
  readonly users: Readonly<Record<string, UserEntity>>;
  readonly repos: Readonly<Record<string, RepoEntity>>;
}

export const NO_ENTITIES: Entities = { users: {}, repos: {} };

/** What `normalize(json, schema)` returns: the entities, and the ids of the response itself. */
export interface Normalized {
  readonly entities: Entities;
  readonly ids: readonly string[];
}

/** Upstream `getNextPageUrl`: here the next page number, or `null` on the last page. */
export interface PageResult extends Normalized {
  readonly nextPage: number | null;
}

/** Items per request (`per_page`). GitHub's default of 30 is too long to show "Load More". */
export const PAGE_SIZE = 10;

export const GITHUB_API = 'https://api.github.com/';

/** Upstream `Accept` is GitHub's default; the token is not part of this example. */
export const GITHUB_HEADERS: Readonly<Record<string, string>> = {
  Accept: 'application/vnd.github.v3+json',
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const text = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/**
 * `humps.camelizeKeys` + the `users` schema (`idAttribute: 'login'`). A key
 * GitHub leaves out stays out: `name` is how the cache tells a profile from
 * the stub a repo or contributor list carries.
 */
function decodeUser(value: unknown): UserEntity {
  const user = isRecord(value) ? value : {};
  const entity = {
    login: text(user['login'], 'ghost'),
    avatarUrl: text(user['avatar_url']),
  };
  return 'name' in user
    ? {
        ...entity,
        name: typeof user['name'] === 'string' ? user['name'] : null,
      }
    : entity;
}

/** The `repos` schema (`idAttribute: 'fullName'`, `owner: userSchema`). */
function decodeRepo(value: unknown): {
  readonly repo: RepoEntity;
  readonly owner: UserEntity;
} {
  const repo = isRecord(value) ? value : {};
  const owner = decodeUser(repo['owner']);
  const entity = {
    fullName: text(repo['full_name'], `${owner.login}/${text(repo['name'])}`),
    name: text(repo['name']),
    owner: owner.login,
  };
  return {
    owner,
    repo:
      'description' in repo
        ? {
            ...entity,
            description:
              typeof repo['description'] === 'string'
                ? repo['description']
                : null,
          }
        : entity,
  };
}

const asList = (body: unknown): readonly unknown[] =>
  Array.isArray(body) ? body : [];

/** `normalize(json, userSchema)`. */
export function decodeUserBody(body: unknown): Normalized {
  const user = decodeUser(body);
  return {
    entities: { users: { [user.login]: user }, repos: {} },
    ids: [user.login],
  };
}

/** `normalize(json, repoSchema)`: the repo, and its owner as a stub user. */
export function decodeRepoBody(body: unknown): Normalized {
  const { repo, owner } = decodeRepo(body);
  return {
    entities: {
      users: { [owner.login]: owner },
      repos: { [repo.fullName]: repo },
    },
    ids: [repo.fullName],
  };
}

/** `normalize(json, repoSchemaArray)`: the starred repos, and their owners. */
export function decodeRepoListBody(body: unknown): Normalized {
  const decoded = asList(body).map(decodeRepo);
  return {
    entities: {
      users: Object.fromEntries(
        decoded.map(({ owner }) => [owner.login, owner]),
      ),
      repos: Object.fromEntries(
        decoded.map(({ repo }) => [repo.fullName, repo]),
      ),
    },
    ids: decoded.map(({ repo }) => repo.fullName),
  };
}

/** `normalize(json, userSchemaArray)`: the contributors, as stub users. */
export function decodeUserListBody(body: unknown): Normalized {
  const users = asList(body).map(decodeUser);
  return {
    entities: {
      users: Object.fromEntries(users.map((user) => [user.login, user])),
      repos: {},
    },
    ids: users.map(({ login }) => login),
  };
}

/**
 * Upstream `getNextPageUrl` reads the `Link` header. A success response does
 * not expose its headers here, so a full page means "there may be a next one".
 */
export function withNextPage(normalized: Normalized, page: number): PageResult {
  return {
    ...normalized,
    nextPage: normalized.ids.length >= PAGE_SIZE ? page + 1 : null,
  };
}

/** Upstream `merge({}, state, action.response.entities)`: entity by entity, key by key. */
export function mergeEntities(current: Entities, incoming: Entities): Entities {
  return {
    users: mergeById(current.users, incoming.users),
    repos: mergeById(current.repos, incoming.repos),
  };
}

function mergeById<Entity extends object>(
  known: Readonly<Record<string, Entity>>,
  more: Readonly<Record<string, Entity>>,
): Readonly<Record<string, Entity>> {
  const merged: Record<string, Entity> = { ...known };
  for (const [id, entity] of Object.entries(more)) {
    merged[id] = { ...known[id], ...entity };
  }
  return merged;
}

/**
 * Upstream `!user || requiredFields.some((key) => !user.hasOwnProperty(key))`:
 * a stub from a list is cached, but it is not the profile.
 */
export function lacksFields(
  entity: object | undefined,
  requiredFields: readonly string[],
): boolean {
  return (
    entity === undefined || requiredFields.some((field) => !(field in entity))
  );
}

/** `requiredFields` of `loadUserPage(login, ['name'])`. */
export const USER_PAGE_FIELDS: readonly string[] = ['name'];
/** `requiredFields` of `loadRepoPage(fullName, ['description'])`. */
export const REPO_PAGE_FIELDS: readonly string[] = ['description'];

/** What the Explore field points at (upstream: the route `/:login` or `/:login/:name`). */
export type Place =
  | { readonly kind: 'idle' }
  | { readonly kind: 'invalid'; readonly target: string }
  | { readonly kind: 'user'; readonly login: string }
  | {
      readonly kind: 'repo';
      readonly login: string;
      readonly name: string;
      readonly fullName: string;
    };

/** Upstream `assertLogin`: letters, digits, hyphens, and the `[bot]` suffix. */
const LOGIN = /^[a-z\d-]+(\[bot\])?$/i;

/** `Explore`'s `navigate(`/${value}`)`: a login, or `login/name`. */
export function parsePlace(target: string): Place {
  const trimmed = target.trim().replace(/^\/+/, '');
  if (trimmed === '') return { kind: 'idle' };
  const [login = '', name, ...rest] = trimmed.split('/');
  if (!LOGIN.test(login) || rest.length > 0) {
    return { kind: 'invalid', target: trimmed };
  }
  if (name === undefined) return { kind: 'user', login };
  return name === ''
    ? { kind: 'invalid', target: trimmed }
    : { kind: 'repo', login, name, fullName: `${login}/${name}` };
}

/** Which list a page shows, and for whom. */
export type ListKind = 'starred' | 'contributors';

/** One request of a list: the saga's `url` (first page, or `nextPageUrl`). */
export interface PageRequest {
  readonly kind: ListKind;
  readonly id: string;
  readonly page: number;
}

/** The list of a place: a user's starred repos, a repo's contributors. */
export function listOf(
  place: Place,
): { readonly kind: ListKind; readonly id: string } | undefined {
  if (place.kind === 'user') return { kind: 'starred', id: place.login };
  if (place.kind === 'repo')
    return { kind: 'contributors', id: place.fullName };
  return undefined;
}

/** Key of a list in the pagination map (`pagination.starredByUser[login]`). */
export const listKey = (kind: ListKind, id: string): string => `${kind}:${id}`;

/** Upstream `pagination[...]` entry: `isFetching` is the query's own status here. */
export interface PageList {
  readonly nextPage: number | null | undefined;
  readonly pageCount: number;
  readonly ids: readonly string[];
}

export type PageLists = Readonly<Record<string, PageList>>;

/** Upstream `notLoaded`. */
export const NOT_LOADED: PageList = {
  nextPage: undefined,
  pageCount: 0,
  ids: [],
};

/** A page that landed: the list it extends, and what it carried. */
export interface LandedPage extends PageResult {
  readonly key: string;
}

/** Upstream `paginate` on SUCCESS: `union(state.ids, response.result)`, `pageCount + 1`. */
export function landPage(lists: PageLists, landed: LandedPage): PageLists {
  const known = lists[landed.key] ?? NOT_LOADED;
  return {
    ...lists,
    [landed.key]: {
      nextPage: landed.nextPage,
      pageCount: known.pageCount + 1,
      ids: [...new Set([...known.ids, ...landed.ids])],
    },
  };
}

/**
 * Upstream `loadStarred` / `loadContributors`: the next page, unless the list
 * already has it (the first page is fetched once; "Load More" asks for one more).
 */
export function pageToLoad(
  place: Place,
  lists: PageLists,
  wanted: Readonly<Record<string, number>>,
): PageRequest | undefined {
  const list = listOf(place);
  if (!list) return undefined;
  const key = listKey(list.kind, list.id);
  const page = (lists[key]?.pageCount ?? 0) + 1;
  return page <= (wanted[key] ?? 1) ? { ...list, page } : undefined;
}

/** The profile or repo a place needs before it can render. */
export interface DetailRequest {
  readonly kind: 'user' | 'repo';
  readonly id: string;
}

/** Upstream `loadUser` / `loadRepo`: nothing to fetch when the cache has the required fields. */
export function detailToLoad(
  place: Place,
  entities: Entities,
): DetailRequest | undefined {
  if (place.kind === 'user') {
    return lacksFields(entities.users[place.login], USER_PAGE_FIELDS)
      ? { kind: 'user', id: place.login }
      : undefined;
  }
  if (place.kind === 'repo') {
    return lacksFields(entities.repos[place.fullName], REPO_PAGE_FIELDS)
      ? { kind: 'repo', id: place.fullName }
      : undefined;
  }
  return undefined;
}

export const sameDetail = (
  a: DetailRequest | undefined,
  b: DetailRequest | undefined,
): boolean => a?.kind === b?.kind && a?.id === b?.id;

export const samePage = (
  a: PageRequest | undefined,
  b: PageRequest | undefined,
): boolean => a?.kind === b?.kind && a?.id === b?.id && a?.page === b?.page;

/** The path a request takes (`users/${login}/starred`, `repos/${fullName}/contributors`). */
export function detailPath(request: DetailRequest): string {
  return request.kind === 'user'
    ? `users/${request.id}`
    : `repos/${request.id}`;
}

export function pagePath(request: PageRequest): string {
  return request.kind === 'starred'
    ? `users/${request.id}/starred`
    : `repos/${request.id}/contributors`;
}

/** How a request reads in the journal. */
export const requestLabel = (path: string, page?: number): string =>
  page === undefined ? `GET ${path}` : `GET ${path}?page=${page}`;

/** Upstream `error.message || 'Something bad happened'`, from GitHub's JSON body. */
export function githubErrorMessage(status: number, body: unknown): string {
  const message = isRecord(body) ? body['message'] : undefined;
  return typeof message === 'string' && message
    ? message
    : `HTTP Error: ${status}`;
}

/** The message of a failed request, whatever produced it. */
export function failureMessage(exception: unknown): string {
  if (!isRecord(exception)) return 'Something bad happened';
  const payload = exception['payload'];
  if (isRecord(payload) && typeof payload['message'] === 'string') {
    return payload['message'];
  }
  const tag = exception['_tag'];
  return typeof tag === 'string' ? tag : 'Something bad happened';
}

/** One row of a list, ready to bind: a repo with its owner, or a contributor. */
export interface RowView {
  readonly id: string;
  readonly kind: 'repo' | 'user';
  /** The main link: a repo's `login/name`, or a contributor's login. */
  readonly title: string;
  readonly titleTarget: string;
  readonly byLogin: string;
  readonly description: string;
  readonly avatarUrl: string;
  readonly caption: string;
}

export function repoRow(repo: RepoEntity): RowView {
  return {
    id: repo.fullName,
    kind: 'repo',
    title: repo.name,
    titleTarget: repo.fullName,
    byLogin: repo.owner,
    description: repo.description ?? '',
    avatarUrl: '',
    caption: '',
  };
}

export function userRow(user: UserEntity): RowView {
  return {
    id: user.login,
    kind: 'user',
    title: user.login,
    titleTarget: user.login,
    byLogin: '',
    description: '',
    avatarUrl: user.avatarUrl,
    caption: user.name ? `(${user.name})` : '',
  };
}

/** The rows of a list, from its ids; an id the cache lost is skipped. */
export function rowsOf(
  kind: ListKind | undefined,
  ids: readonly string[],
  entities: Entities,
): readonly RowView[] {
  return ids.flatMap((id) => {
    if (kind === 'starred') {
      const repo = entities.repos[id];
      return repo ? [repoRow(repo)] : [];
    }
    const user = entities.users[id];
    return user ? [userRow(user)] : [];
  });
}

/** The state of the list on screen, as `List.jsx` reads it. */
export type ListMode = 'loading' | 'empty' | 'items';

/**
 * Upstream `List.jsx`: loading while it has nothing and fetches, "Nothing
 * here!" when empty on the last page, otherwise the items.
 */
export function listMode(
  count: number,
  isFetching: boolean,
  nextPage: number | null | undefined,
): ListMode {
  if (count === 0 && isFetching) return 'loading';
  if (count === 0 && !nextPage) return 'empty';
  return 'items';
}

/** The profile or repo a page is about, ready to bind (upstream `User` / `Repo`). */
export interface CardView {
  readonly kind: 'user' | 'repo';
  readonly title: string;
  readonly byLogin: string;
  readonly avatarUrl: string;
  readonly caption: string;
  readonly description: string;
}

/**
 * Upstream `UserPage`: the user as soon as the cache has one, even a stub;
 * `RepoPage`: the repo, once its owner is cached too (`!repo || !owner`).
 */
export function cardOf(place: Place, entities: Entities): CardView | undefined {
  if (place.kind === 'user') {
    const user = entities.users[place.login];
    return user
      ? {
          kind: 'user',
          title: user.login,
          byLogin: '',
          avatarUrl: user.avatarUrl,
          caption: user.name ? `(${user.name})` : '',
          description: '',
        }
      : undefined;
  }
  if (place.kind === 'repo') {
    const repo = entities.repos[place.fullName];
    const owner = entities.users[place.login];
    return repo && owner
      ? {
          kind: 'repo',
          title: repo.name,
          byLogin: owner.login,
          avatarUrl: '',
          caption: '',
          description: repo.description ?? '',
        }
      : undefined;
  }
  return undefined;
}

export type PageState = 'idle' | 'invalid' | 'failed' | 'loading' | 'ready';

/** What the page says instead of its content: upstream `Loading …` / `Couldn’t load …`. */
export function pageHeadline(
  place: Place,
  card: CardView | undefined,
  loadError: string,
): { readonly state: PageState; readonly text: string } {
  if (place.kind === 'idle') {
    return { state: 'idle', text: 'Type a username or repo full name above.' };
  }
  if (place.kind === 'invalid') {
    return { state: 'invalid', text: `404 Not Found: “${place.target}”` };
  }
  const subject =
    place.kind === 'user' ? `${place.login}’s profile` : place.fullName;
  if (card) return { state: 'ready', text: '' };
  if (loadError) {
    return { state: 'failed', text: `Couldn’t load ${subject}: ${loadError}` };
  }
  return {
    state: 'loading',
    text:
      place.kind === 'user'
        ? `Loading ${place.login}’s profile...`
        : `Loading ${place.name} details...`,
  };
}

/** `Loading ${login}’s starred...` / `Loading contributors of ${name}...`. */
export function loadingLabel(place: Place): string {
  if (place.kind === 'user') return `Loading ${place.login}’s starred...`;
  if (place.kind === 'repo') return `Loading contributors of ${place.name}...`;
  return 'Loading...';
}

/**
 * What the cache holds for the page on screen (not upstream: its Redux
 * devtools show it). A page the cache already has is not asked again: the
 * journal stays as it was.
 */
export function cacheNote(
  place: Place,
  card: CardView | undefined,
  listKnown: boolean,
  isBusy: boolean,
): string {
  if (place.kind !== 'user' && place.kind !== 'repo') return '';
  if (isBusy) return 'Fetching what the cache lacks…';
  return card && listKnown
    ? 'The page and its list are in the cache: nothing to fetch.'
    : 'Not fully cached.';
}

/** One line of the request journal (not upstream: its network tab is the browser's). */
export interface JournalLine {
  readonly id: number;
  readonly label: string;
  readonly outcome: 'sent' | 'failed';
  readonly detail: string;
}

/** How many lines the journal keeps. */
export const JOURNAL_SIZE = 30;

/**
 * Upstream `state.entities`, `state.pagination` and `state.errorMessage`, in
 * one place: what the responses brought (`entities`, `lists`), how many pages
 * each list was asked for (`wanted`, the "Load More" clicks), the red banner,
 * and the journal of requests.
 */
export interface Cache {
  readonly entities: Entities;
  readonly lists: PageLists;
  readonly wanted: Readonly<Record<string, number>>;
  readonly journal: readonly JournalLine[];
  readonly errorMessage: string;
}

export const NO_CACHE: Cache = {
  entities: NO_ENTITIES,
  lists: {},
  wanted: {},
  journal: [],
  errorMessage: '',
};

function recordLine(
  cache: Cache,
  line: Omit<JournalLine, 'id'>,
): readonly JournalLine[] {
  const id = (cache.journal.at(-1)?.id ?? 0) + 1;
  return [...cache.journal, { ...line, id }].slice(-JOURNAL_SIZE);
}

/** `USER.SUCCESS` / `REPO.SUCCESS`: the reducer `entities`. */
export function storeDetail(
  cache: Cache,
  found: Normalized,
  label: string,
): Cache {
  return {
    ...cache,
    entities: mergeEntities(cache.entities, found.entities),
    journal: recordLine(cache, { label, outcome: 'sent', detail: '200' }),
  };
}

/** `STARRED.SUCCESS` / `CONTRIBUTORS.SUCCESS`: `entities` and `paginate`. */
export function storePage(
  cache: Cache,
  landed: LandedPage,
  label: string,
): Cache {
  return {
    ...cache,
    entities: mergeEntities(cache.entities, landed.entities),
    lists: landPage(cache.lists, landed),
    journal: recordLine(cache, { label, outcome: 'sent', detail: '200' }),
  };
}

/** `*.FAILURE`: the `errorMessage` reducer keeps the message of the last failure. */
export function failRequest(
  cache: Cache,
  label: string,
  message: string,
): Cache {
  return {
    ...cache,
    errorMessage: message,
    journal: recordLine(cache, {
      label,
      outcome: 'failed',
      detail: message,
    }),
  };
}

/** `RESET_ERROR_MESSAGE` ("Dismiss"). */
export const dismissError = (cache: Cache): Cache => ({
  ...cache,
  errorMessage: '',
});

/** `LOAD_MORE_STARRED` / `LOAD_MORE_CONTRIBUTORS`: one more page for this list. */
export function askMore(cache: Cache, kind: ListKind, id: string): Cache {
  const key = listKey(kind, id);
  const have = cache.lists[key]?.pageCount ?? 0;
  return { ...cache, wanted: { ...cache.wanted, [key]: have + 1 } };
}

/** Newest first, ready to bind. */
export function journalRows(cache: Cache): readonly JournalLine[] {
  return [...cache.journal].reverse();
}

/** "3 request(s) · 12 user(s) and 5 repo(s) cached". */
export function cacheTally(cache: Cache): string {
  return `${cache.journal.length} request(s) · ${Object.keys(cache.entities.users).length} user(s) and ${Object.keys(cache.entities.repos).length} repo(s) cached`;
}

/** `?target=` of the Explore field. */
export const targetCodec = {
  decode: (value: string): string => value.trim(),
  encode: (value: string): string => value.trim(),
};
