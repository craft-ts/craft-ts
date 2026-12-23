/**
 * Effect UI "Data fetching with Queries": a debounced search over posts.
 *
 * Effect UI declares a `Query.Service` with its args, its cache time and its
 * fetcher, then lists it on the Component with a `debounce`. In Craft the
 * debounce needs no primitive of its own: a query drops its running load when
 * its params change, so a load that starts by waiting 300 ms is a debounced
 * load. One state for the box, one query that reads it; loading and failure
 * are the query's.
 *
 * Source: https://ui.effect.website/ ("Data fetching with Queries")
 */
import {
  article,
  asyncStateNode,
  craftComponent,
  forNode,
  heading,
  ifNode,
  input,
  noFeedback,
  p,
  section,
  ul,
} from '@craft-ts/component';
import {
  craftService,
  craftSleep,
  query,
  state,
  craftMethod,
} from '@craft-ts/core';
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

const NO_POSTS: readonly Post[] = [];

export const { EffectPostsView } = craftService(
  // Global: the cache outlives the page, so coming back shows the last result
  // at once, like a query with a `staleTime`.
  { name: 'effectPostsView', providedIn: 'global' },
  function* () {
    const search = yield* state('search', '', function* ({ set }) {
      yield* craftMethod('change', (value: string) => set(value));
    });

    // oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- a search: no page reads one of its results
    yield* query('posts', {
      params: search,
      loader: function* ({ params }) {
        // The debounce: typing again replaces the params, which drops this
        // load before it gets past the wait.
        yield* craftSleep(300, { owner: 'posts-search-debounce' });
        yield* craftSleep(400, { owner: 'posts-search-fetch' });
        return searchPosts(params.trim());
      },
      defaultValue: NO_POSTS,
      // The last result stays on screen while the next one loads.
      preservePreviousValue: () => true,
    });
  },
);

const EffectPosts = craftComponent('EffectPosts', () =>
  section({ class: example.card, 'data-testid': 'effect-posts' }, [
    asyncStateNode(EffectPostsView.posts, {
      busy: noFeedback(
        'The Loading posts hint below is bound to isLoading, and the previous result stays on screen.',
      ),
    }),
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
        yield* EffectPostsView.search.change(event.currentTarget.value);
      },
    }),
    ifNode('postsWaiting', EffectPostsView.posts.isLoading, () =>
      p({ class: example.hint }, 'Loading posts…'),
    ),
    ifNode('postsException', EffectPostsView.posts.hasException, () =>
      p({ class: example.error, role: 'alert' }, 'Could not load posts'),
    ),
    ul(
      { class: example.list },
      forNode(
        EffectPostsView.posts.value,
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
