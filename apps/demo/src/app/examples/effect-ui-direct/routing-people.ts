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
  div,
  forNode,
  form,
  heading,
  ifNode,
  input,
  label,
  li,
  p,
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
  state,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { eventValue } from '../../event-value';
import { example } from '../shared/example.style';
import { DirectPeopleQueryParams } from './routing-people.route';
import {
  addSearchToHistory,
  type Person,
  searchPeople,
} from '../effect-ui/routing-domain';

const NO_SEARCHES: readonly string[] = [];
const NO_PEOPLE: readonly Person[] = [];

export const { DirectPeopleView, provideDirectPeopleView } = craftService(
  { name: 'directPeopleView', providedIn: 'toProvide' },
  function* () {
    const searchParams = yield* DirectPeopleQueryParams();

    // What is typed in the box; the URL only changes on submit.
    yield* state('searchInput', '', ({ set }) => ({
      change: (value: string) => set(value),
    }));
    // The history follows the URL, not the submit button: a link or the back
    // button that lands on a search counts as one too.
    yield* state(
      'searchHistory',
      NO_SEARCHES,
      function* ({ update, state: history }) {
        return {
          remember: afterRecomputation(searchParams, ({ searchText }) =>
            update((current) => addSearchToHistory(current, searchText)),
          ),
          isNotEmpty: yield* craftComputed('isNotEmpty', function* () {
            return (yield* history()).length > 0;
          }),
        };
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
        defaultValue: NO_PEOPLE,
        preservePreviousValue: () => true,
      },
      function* ({ resource }) {
        return {
          statusText: yield* craftComputed('statusText', function* () {
            const { searchText } = yield* searchParams();
            const found = ((yield* resource.value()) ?? NO_PEOPLE).length;
            return searchText === ''
              ? 'Click on any person to view their details:'
              : `${found} ${found === 1 ? 'result' : 'results'} for “${searchText}”`;
          }),
        };
      },
    );
  },
);

const DirectPeople = craftComponent(
  'DirectPeople',
  { providers: [provideDirectPeopleView()] },
  () =>
    section({ class: example.page, 'data-testid': 'direct-people' }, [
      heading({ class: example.title }, 'People'),
      form(
        'direct-people-search',
        {
          class: example.row,
          role: 'search',
          *submit(event) {
            event.preventDefault();
            // An abstract (route-provided) service has no property shortcuts
            // yet, so the handler yields it instead of the view republishing it.
            yield* (yield* DirectPeopleQueryParams()).search(
              yield* DirectPeopleView.searchInput(),
            );
          },
        },
        [
          label(
            { class: example.label, htmlFor: 'search-text' },
            'Search people',
          ),
          input('direct-search-text', {
            class: example.input,
            type: 'search',
            value: DirectPeopleView.searchInput,
            placeholder: 'Search by name or role...',
            autocomplete: 'off',
            *input(event) {
              yield* DirectPeopleView.searchInput.change(eventValue(event));
            },
          }),
          button(
            'direct-search-people',
            { type: 'submit', class: buttonUi.root, 'data-variant': 'primary' },
            'Search',
          ),
        ],
      ),
      ifNode('hasHistory', DirectPeopleView.searchHistory.isNotEmpty, () =>
        div({ class: example.row }, [
          span({ class: example.hint }, 'Recent searches:'),
          forNode(
            DirectPeopleView.searchHistory,
            { track: (term) => term },
            (term) => span({ class: example.mono }, term),
          ),
        ]),
      ),
      p({ class: example.text }, DirectPeopleView.people.statusText),
      ul(
        { class: example.list },
        forNode(
          DirectPeopleView.people.value,
          { track: (person) => person.id },
          (person) =>
            li(
              { class: example.item },
              a(
                'direct-person',
                { class: example.itemTitle, href: '/effect-ui-direct/people' },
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
                    to: 'effect-ui-direct/people/:personId',
                    params: { personId: String((yield* person()).id) },
                  };
                }),
              ),
            ),
        ),
      ),
    ]),
);

export default DirectPeople;
