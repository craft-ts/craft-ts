/**
 * Effect UI "Routing", the people page: a search whose text lives in the URL.
 *
 * Effect UI receives the decoded route as a prop, patches the search text with
 * `Router.patchSearch` on submit and lists the `SearchPeople` query on the
 * Component. In Craft the URL is already the state: the query reads
 * `searchText` from the `queryParams` primitive, so a search is a shareable
 * link, the back button undoes it, and nothing syncs the address bar by hand.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/routing
 */
import {
  a,
  button,
  craftComponent,
  withProviders,
  div,
  forNode,
  form,
  heading,
  ifNode,
  input,
  label,
  li,
  p,
  asyncStateNode,
  pendingNode,
  section,
  span,
  ul,
} from '@craft-ts/component';
import {
  afterRecomputation,
  craftComputed,
  craftService,
  craftSleep,
  CraftRouterLink,
  query,
  settled,
  state,
  craftExpose,
  craftMethod,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { eventValue } from '../../event-value';
import { example } from '../shared/example.style';
import { EffectPeopleQueryParams } from './routing-people.route';
import { addSearchToHistory, searchPeople } from './routing-domain';

const NO_SEARCHES: readonly string[] = [];

export const { EffectPeopleView, provideEffectPeopleView } = craftService(
  { name: 'effectPeopleView', providedIn: 'toProvide' },
  function* () {
    const searchParams = yield* EffectPeopleQueryParams();

    // What is typed in the box; the URL only changes on submit.
    yield* state('searchInput', '', function* ({ set }) {
      yield* craftMethod('change', (value: string) => set(value));
    });
    // The history follows the URL, not the submit button: a link or the back
    // button that lands on a search counts as one too.
    yield* state(
      'searchHistory',
      NO_SEARCHES,
      function* ({ update, state: history }) {
        yield* craftExpose(
          'remember',
          afterRecomputation(searchParams, ({ searchText }) =>
            update((current) => addSearchToHistory(current, searchText)),
          ),
        );
        yield* craftComputed('isNotEmpty', function* () {
          return (yield* history()).length > 0;
        });
      },
    );

    yield* query(
      'people',
      {
        params: searchParams,
        loader: function* ({ params }) {
          yield* craftSleep(300, { owner: 'people-search' });
          return searchPeople(params.searchText);
        },
        preservePreviousValue: () => true,
      },
      function* ({ resource }) {
        yield* craftComputed('statusText', function* () {
          const { searchText } = yield* searchParams();
          const found = (yield* settled(resource)).length;
          return searchText === ''
            ? 'Click on any person to view their details:'
            : `${found} ${found === 1 ? 'result' : 'results'} for “${searchText}”`;
        });
      },
    );
  },
);

const EffectPeople = craftComponent('EffectPeople', () =>
  section({ class: example.page, 'data-testid': 'effect-people' }, [
    heading({ class: example.title }, 'People'),
    form(
      'people-search',
      {
        class: example.row,
        role: 'search',
        *submit(event) {
          event.preventDefault();
          // An abstract (route-provided) service has no property shortcuts
          // yet, so the handler yields it instead of the view republishing it.
          yield* (yield* EffectPeopleQueryParams()).search(
            yield* EffectPeopleView.searchInput(),
          );
        },
      },
      [
        label(
          { class: example.label, htmlFor: 'search-text' },
          'Search people',
        ),
        input('search-text', {
          class: example.input,
          type: 'search',
          value: EffectPeopleView.searchInput,
          placeholder: 'Search by name or role...',
          autocomplete: 'off',
          *input(event) {
            yield* EffectPeopleView.searchInput.change(eventValue(event));
          },
        }),
        button(
          'search-people',
          { type: 'submit', class: buttonUi.root, 'data-variant': 'primary' },
          'Search',
        ),
      ],
    ),
    ifNode('hasHistory', EffectPeopleView.searchHistory.isNotEmpty, () =>
      div({ class: example.row }, [
        span({ class: example.hint }, 'Recent searches:'),
        forNode(
          EffectPeopleView.searchHistory,
          { track: (term) => term },
          (term) => span({ class: example.mono }, term),
        ),
      ]),
    ),
    div([
      p({ class: example.text }, EffectPeopleView.people.statusText),
      ul(
        { class: example.list },
        forNode(
          EffectPeopleView.people.settledValue,
          {
            track: (person) => person.id,
            empty: () => li('No matching people'),
          },
          (person) =>
            li(
              { class: example.item },
              a(
                'person',
                { class: example.itemTitle, href: '/effect-ui/people' },
                [
                  span(function* () {
                    return (yield* person()).name;
                  }),
                  ' · ',
                  span({ class: example.hint }, function* () {
                    return (yield* person()).role;
                  }),
                ],
              ).pipe(
                CraftRouterLink(function* () {
                  return {
                    to: 'effect-ui/people/:personId',
                    params: { personId: String((yield* person()).id) },
                  };
                }),
              ),
            ),
        ),
      ),
    ]).pipe(pendingNode()),
    asyncStateNode(EffectPeopleView.people, {
      loading: () => p({ class: example.hint }, 'Loading people…'),
      reloading: () => p({ class: example.hint }, 'Loading people…'),
    }),
  ]),
).pipe(withProviders(() => [provideEffectPeopleView()]));

export default EffectPeople;
