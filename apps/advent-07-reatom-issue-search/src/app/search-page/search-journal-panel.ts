import {
  craftComponent,
  forNode,
  heading,
  li,
  p,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';
import { IssueSearch } from './issue-search';
import { search } from './issue-search.style';

const rows = deepYieldable(IssueSearch.journal.rows);

/**
 * Not upstream (its spans go to an OpenTelemetry collector): one line per run
 * of the search loader, newest first, so the cancellations can be seen.
 */
export const SearchJournalPanel = craftComponent('SearchJournalPanel', () =>
  section({ class: search.panel, 'aria-labelledby': 'journal-heading' }, [
    heading({ id: 'journal-heading', class: search.panelTitle }, 'Recherches'),
    p(
      { class: search.copy, 'data-testid': 'journal-tally' },
      IssueSearch.journal.tally,
    ),
    ul(
      { class: search.journal, 'data-testid': 'journal' },
      forNode(rows, { track: (row) => row.id }, (row) =>
        li({ class: search.journalRow, 'data-outcome': row.outcome }, [
          span({ class: search.outcome }, row.label),
          span({}, row.summary),
        ]),
      ),
    ),
  ]),
);
