import { strong, button, craftComponent, ifNode, p } from '@craft-ts/component';
import { browser } from './browser.style';
import { GithubBrowser } from './github-browser';

/** Upstream `ErrorMessage` in `root.jsx`: the last failure, with "Dismiss". */
export const ErrorBanner = craftComponent('ErrorBanner', () =>
  ifNode('failed', GithubBrowser.cache.errorMessage, () =>
    p({ class: browser.banner, role: 'alert', 'data-testid': 'error' }, [
      strong({}, GithubBrowser.cache.errorMessage),
      ' ',
      button(
        'dismissError',
        {
          type: 'button',
          class: browser.button,
          click: GithubBrowser.cache.dismiss,
        },
        'Dismiss',
      ),
    ]),
  ),
);
