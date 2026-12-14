import {
  article,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  safeResourceUrl,
  ifNode,
  img,
  p,
  span,
} from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';
import { browser } from './browser.style';
import { eventValue } from './dom-events';
import { AVATAR_ORIGINS } from '../avatar-origins';
import { GithubBrowser } from './github-browser';

const rows = deepYieldable(GithubBrowser.rows);

/**
 * Upstream `List.jsx`: "Loading…", "Nothing here!", or the items with a
 * "Load More" button that asks for the next page of this list.
 */
export const ResultList = craftComponent('ResultList', () =>
  div({ class: browser.list, 'data-testid': 'list' }, [
    ifNode('listLoading', GithubBrowser.isLoadingList, () =>
      heading(
        { class: browser.hint, 'data-testid': 'list-loading' },
        GithubBrowser.loadingLabel,
      ),
    ),
    ifNode('listEmpty', GithubBrowser.isEmptyList, () =>
      p({ class: browser.hint, 'data-testid': 'list-empty' }, 'Nothing here!'),
    ),
    forNode(rows, { track: (row) => row.id }, (row) =>
      article({ class: browser.card, 'data-testid': 'row' }, [
        heading({ class: browser.cardTitle }, [
          ifNode('rowAvatar', row.avatarUrl, () =>
            img({
              class: browser.avatar,
              width: 72,
              height: 72,
              *src() {
                return safeResourceUrl(yield* row.avatarUrl(), {
                  allowedOrigins: AVATAR_ORIGINS,
                });
              },
              alt: '',
            }),
          ),
          button(
            'openRow',
            {
              type: 'button',
              class: browser.link,
              value: row.titleTarget,
              *click(event: Event) {
                yield* GithubBrowser.explore.openRow(eventValue(event));
              },
            },
            row.title,
          ),
          ' ',
          span({ class: browser.copy }, row.caption),
          ifNode('rowOwner', row.byLogin, () => [
            ' by ',
            button(
              'openRowOwner',
              {
                type: 'button',
                class: browser.link,
                value: row.byLogin,
                *click(event: Event) {
                  yield* GithubBrowser.explore.openRowOwner(eventValue(event));
                },
              },
              row.byLogin,
            ),
          ]),
        ]),
        ifNode('rowDescription', row.description, () =>
          p({ class: browser.copy }, row.description),
        ),
      ]),
    ),
    ifNode('hasMore', GithubBrowser.hasMore, () =>
      button(
        'loadMore',
        {
          type: 'button',
          class: browser.button,
          disabled: GithubBrowser.isFetching,
          click: GithubBrowser.cache.loadMore,
        },
        GithubBrowser.moreLabel,
      ),
    ),
  ]),
);
