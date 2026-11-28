/**
 * Effect UI "Data fetching with Queries": a debounced search over posts.
 *
 * Effect UI declares a `Query.Service` with its args, its cache time and its
 * fetcher, then lists it on the Component with a `debounce`. Craft splits the
 * same job across two primitives that each own one thing: an `asyncProcess`
 * owns the debounce, and a `query` owns the server state. The query only ever
 * sees the debounced term, and loading and failure are derived from it, never
 * stored in the model.
 *
 * Source: https://ui.effect.website/ ("Data fetching with Queries")
 */
import {
  article,
  craftComponent,
  forNode,
  heading,
  ifNode,
  input,
  p,
  section,
  ul,
} from '@craft-ts/component';
import {
  afterRecomputation,
  asyncProcess,
  craftComputed,
  craftService,
  craftSleep,
  query,
  state,
} from '@craft-ts/core';
import { eventValue } from '../../event-value';
import { example } from '../shared/example.style';

type Post = {
  readonly id: number;
  readonly title: string;
};

const POSTS: readonly Post[] = [
  { id: 1, title: 'Declare state with a name' },
  { id: 2, title: 'Yield what you do not own' },
  { id: 3, title: 'Derive instead of storing' },
  { id: 4, title: 'Queries cache one result per params' },
  { id: 5, title: 'Debounce belongs to the async process' },
  { id: 6, title: 'Mutations write, queries read' },
  { id: 7, title: 'Services are scoped, not global by default' },
  { id: 8, title: 'Exceptions are values with a tag' },
];

// Stands in for `PostsApi.search`: a slow, in-memory read.
const searchPosts = (term: string): readonly Post[] =>
  POSTS.filter((post) => post.title.toLowerCase().includes(term.toLowerCase()));

export const { EffectPostsView } = craftService(
  // Global: the cache outlives the page, so coming back shows the last result
  // at once, like a query with a `staleTime`.
  { name: 'effectPostsView', providedIn: 'global' },
  function* () {
    const search = yield* state('search', '', ({ set }) => ({
      change: (value: string) => set(value),
    }));

    const debouncedSearch = yield* asyncProcess('debouncedSearch', {
      method: afterRecomputation(search, (term) => term.trim()),
      loader: function* ({ params }) {
        yield* craftSleep(300, { owner: 'posts-search-debounce' });
        return { term: params };
      },
      // The previous term stays in force while the next one is debounced.
      preservePreviousValue: () => true,
    });

    const posts = yield* query(
      'posts',
      {
        params: function* () {
          return (yield* debouncedSearch.value())?.term;
        },
        loader: function* ({ params }) {
          if (params === undefined) return [];
          yield* craftSleep(400, { owner: 'posts-search-fetch' });
          return searchPosts(params);
        },
        // The last result stays on screen while the next one loads.
        preservePreviousValue: () => true,
      },
      function* ({ resource }) {
        return {
          visible: yield* craftComputed('visible', function* () {
            return (yield* resource.value()) ?? [];
          }),
        };
      },
    );

    yield* craftComputed('isWaiting', function* () {
      return (yield* posts.isLoading()) || (yield* debouncedSearch.isLoading());
    });
  },
);

const EffectPosts = craftComponent('EffectPosts', {}, () =>
  section({ class: example.card, 'data-testid': 'effect-posts' }, [
    heading({ class: example.title }, 'Posts'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'Type to search. The query waits 300 ms for the typing to stop, drops the superseded fetch and keeps the last result on screen while it loads.',
    ),
    input('search-posts', {
      class: example.input,
      'data-exampleField': 'wide',
      type: 'search',
      value: EffectPostsView.search,
      placeholder: 'Search posts',
      'aria-label': 'Search posts',
      *input(event) {
        yield* EffectPostsView.search.change(eventValue(event));
      },
    }),
    ifNode('postsWaiting', EffectPostsView.isWaiting, () =>
      p({ class: example.hint }, 'Loading posts…'),
    ),
    ifNode('postsException', EffectPostsView.posts.hasException, () =>
      p({ class: example.error, role: 'alert' }, 'Could not load posts'),
    ),
    ul(
      { class: example.list },
      forNode(
        EffectPostsView.posts.visible,
        { track: (post) => post.id },
        (post) =>
          article({ class: example.item }, function* () {
            return (yield* post()).title;
          }),
      ),
    ),
  ]),
);

export default EffectPosts;
