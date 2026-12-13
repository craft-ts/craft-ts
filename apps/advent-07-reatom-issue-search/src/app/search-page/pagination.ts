import {
  button,
  craftComponent,
  div,
  label,
  option,
  p,
  select,
  span,
} from '@craft-ts/component';
import { eventValue } from './dom-events';
import { PER_PAGE_CHOICES } from './github';
import { IssueSearch } from './issue-search';
import { search } from './issue-search.style';

/** Upstream `Pagination.tsx`: the range, the page size and the pager. */
export const Pagination = craftComponent('Pagination', () =>
  div({ class: search.pagination, 'data-testid': 'pagination' }, [
    p({ class: search.copy, 'data-testid': 'range' }, function* () {
      return (yield* IssueSearch.pagination()).range;
    }),
    div({ class: search.pager }, [
      label({ class: search.choice, htmlFor: 'issue-per-page' }, [
        span({ class: search.accentLabel }, 'Per page'),
        select(
          'issuePerPage',
          {
            id: 'issue-per-page',
            class: search.control,
            *value() {
              return (yield* IssueSearch.pagination()).perPage;
            },
            *change(event: Event) {
              yield* IssueSearch.filters.setPerPage(eventValue(event));
            },
          },
          PER_PAGE_CHOICES.map((choice) =>
            option({ value: String(choice) }, String(choice)),
          ),
        ),
      ]),
      button(
        'previousPage',
        {
          type: 'button',
          class: search.button,
          *disabled() {
            return (yield* IssueSearch.pagination()).isFirst;
          },
          click: IssueSearch.filters.previousPage,
        },
        '‹ Prev',
      ),
      span({ class: search.code, 'data-testid': 'page' }, function* () {
        return (yield* IssueSearch.pagination()).position;
      }),
      button(
        'nextPage',
        {
          type: 'button',
          class: search.button,
          *disabled() {
            return (yield* IssueSearch.pagination()).isLast;
          },
          click: IssueSearch.filters.nextPage,
        },
        'Next ›',
      ),
    ]),
  ]),
);
