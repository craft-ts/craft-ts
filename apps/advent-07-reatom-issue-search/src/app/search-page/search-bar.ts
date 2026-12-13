import {
  craftComponent,
  div,
  input,
  label,
  option,
  select,
  span,
} from '@craft-ts/component';
import { eventValue } from './dom-events';
import { IssueSearch } from './issue-search';
import { search } from './issue-search.style';

const SORT_CHOICES = [
  { value: '', text: 'Sort by' },
  { value: 'created', text: 'Created date' },
  { value: 'updated', text: 'Updated date' },
  { value: 'comments', text: 'Comments' },
];
const DIRECTION_CHOICES = [
  { value: 'desc', text: 'Descending' },
  { value: 'asc', text: 'Ascending' },
];

/** Upstream `SearchBar.tsx`: the query, the sort and the order. */
export const SearchBar = craftComponent('SearchBar', () =>
  div({ class: search.bar }, [
    label({ class: search.wideField, htmlFor: 'issue-query' }, [
      span({ class: search.accentLabel }, 'Search'),
      input('issueQuery', {
        id: 'issue-query',
        type: 'search',
        class: search.control,
        placeholder: 'Search GitHub issues...',
        autocomplete: 'off',
        value: IssueSearch.filters.query,
        *input(event: Event) {
          yield* IssueSearch.filters.setQuery(eventValue(event));
        },
      }),
    ]),
    label({ class: search.field, htmlFor: 'issue-sort' }, [
      span({ class: search.accentLabel }, 'Sort'),
      select(
        'issueSort',
        {
          id: 'issue-sort',
          class: search.control,
          value: IssueSearch.filters.sort,
          *change(event: Event) {
            yield* IssueSearch.filters.setSort(eventValue(event));
          },
        },
        SORT_CHOICES.map((choice) =>
          option({ value: choice.value }, choice.text),
        ),
      ),
    ]),
    label({ class: search.field, htmlFor: 'issue-direction' }, [
      span({ class: search.accentLabel }, 'Order'),
      select(
        'issueDirection',
        {
          id: 'issue-direction',
          class: search.control,
          value: IssueSearch.filters.direction,
          *change(event: Event) {
            yield* IssueSearch.filters.setDirection(eventValue(event));
          },
        },
        DIRECTION_CHOICES.map((choice) =>
          option({ value: choice.value }, choice.text),
        ),
      ),
    ]),
  ]),
);
