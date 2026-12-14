import {
  button,
  craftComponent,
  div,
  forNode,
  ifNode,
  img,
  p,
  heading,
  safeResourceUrl,
  span,
} from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';
import { browser } from './browser.style';
import { eventValue } from './dom-events';
import { AVATAR_ORIGINS } from '../avatar-origins';
import { GithubBrowser } from './github-browser';

const cards = deepYieldable(GithubBrowser.cards);

/** Upstream `User.jsx` / `Repo.jsx`: the page's own card. */
export const ProfileCard = craftComponent('ProfileCard', () =>
  forNode(cards, { track: (card) => card.title }, (card) =>
    div({ class: browser.card, 'data-testid': 'profile' }, [
      heading({ class: browser.cardTitle }, [
        ifNode('profileAvatar', card.avatarUrl, () =>
          img({
            class: browser.avatar,
            width: 72,
            height: 72,
            *src() {
              return safeResourceUrl(yield* card.avatarUrl(), {
                allowedOrigins: AVATAR_ORIGINS,
              });
            },
            alt: '',
          }),
        ),
        span({ class: browser.accentLabel }, card.title),
        ' ',
        span({ class: browser.copy }, card.caption),
        ifNode('profileOwner', card.byLogin, () => [
          ' by ',
          button(
            'openOwner',
            {
              type: 'button',
              class: browser.link,
              value: card.byLogin,
              *click(event: Event) {
                yield* GithubBrowser.explore.openOwner(eventValue(event));
              },
            },
            card.byLogin,
          ),
        ]),
      ]),
      ifNode('profileDescription', card.description, () =>
        p({ class: browser.copy }, card.description),
      ),
    ]),
  ),
);
