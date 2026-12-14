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
import { browser } from './browser.style';
import { GithubBrowser } from './github-browser';

const lines = deepYieldable(GithubBrowser.cache.journalRows);

/**
 * Not upstream (its network tab is the browser's): every request the sagas
 * sent, and what the cache did for the page on screen.
 */
export const JournalPanel = craftComponent('JournalPanel', () =>
  section({ class: browser.panel, 'aria-labelledby': 'journal-heading' }, [
    heading({ id: 'journal-heading', class: browser.panelTitle }, 'Requêtes'),
    p(
      { class: browser.copy, 'data-testid': 'cache-tally' },
      GithubBrowser.cache.tally,
    ),
    p(
      { class: browser.status, 'data-testid': 'cache-note' },
      GithubBrowser.cacheNote,
    ),
    ul(
      { class: browser.journal, 'data-testid': 'journal' },
      forNode(lines, { track: (line) => line.id }, (line) =>
        li({ class: browser.journalRow, 'data-outcome': line.outcome }, [
          span({ class: browser.outcome }, line.detail),
          span({}, line.label),
        ]),
      ),
    ),
  ]),
);
