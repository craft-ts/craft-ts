import {
  a,
  article,
  button,
  craftComponent,
  forNode,
  heading,
  ifNode,
  li,
  p,
  safeUrl,
  ul,
} from '@craft-ts/component';
import { IssueSearch } from './issue-search';
import { search } from './issue-search.style';

/**
 * Upstream `IssuePage.tsx`. Upstream shows mock data ("In a real application,
 * you would fetch the issue details…"); here the issue comes from the current
 * results. "Back to Search" finds the filters and the results untouched.
 */
export const IssueDetail = craftComponent('IssueDetail', () =>
  article({ class: search.panel, 'data-testid': 'issue-detail' }, [
    button(
      'backToSearch',
      {
        type: 'button',
        class: search.button,
        click: IssueSearch.navigation.back,
      },
      '‹ Back to Search',
    ),
    heading({ class: search.panelTitle }, IssueSearch.detailHeading),
    ul(
      { class: search.mapping, 'data-testid': 'issue-facts' },
      forNode(IssueSearch.detailFacts, { track: (fact) => fact }, (fact) =>
        li({ class: search.mappingRow }, fact),
      ),
    ),
    ifNode('issueFound', IssueSearch.detailFound, () => [
      p({ class: search.body }, IssueSearch.detailBody),
      a(
        'viewIssueOnGitHub',
        {
          class: search.source,
          'data-navigation': 'external',
          *href() {
            return safeUrl(yield* IssueSearch.detailUrl());
          },
        },
        'View on GitHub ↗',
      ),
    ]),
  ]),
);
