// @vitest-environment jsdom
import { startCraft, provideCraftRootComponent } from '@craft-ts/component';
import { provideCraftBrowser } from '@craft-ts/browser';
import { createFakeBrowser } from '@craft-ts/browser/testing';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

// #region values
import { mediaQuery, preferredColorScheme } from '@craft-ts/browser';
import { craftComponent, p } from '@craft-ts/component';
import { craftComputed, craftService, withProviders } from '@craft-ts/core';

const { Screen, provideScreen } = craftService(
  { name: 'screen', providedIn: 'toProvide' },
  function* () {
    // boolean and 'light' | 'dark', both read-only
    const narrow = yield* mediaQuery('narrow', '(max-width: 40rem)', {
      server: false,
    });
    const scheme = yield* preferredColorScheme('scheme', { server: 'light' });
    yield* craftComputed('summary', function* () {
      const width = (yield* narrow()) ? 'narrow' : 'wide';
      return `${width}, ${yield* scheme()}`;
    });
  },
);

export const Layout = craftComponent('Layout', () => p(Screen.summary)).pipe(
  withProviders(() => [provideScreen()]),
);
// #endregion values

describe('the values example', () => {
  it('follows the browser', async () => {
    document.body.replaceChildren(document.createElement('craft-root'));
    const browser = createFakeBrowser({
      media: { '(max-width: 40rem)': true },
    });
    const app = startCraft({
      config: {
        providers: [
          provideCraftRootComponent(Layout),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });
    onTestFinished(() => app.destroy());
    await vi.waitFor(() =>
      expect(document.body.textContent).toBe('narrow, light'),
    );

    browser.setMedia('(max-width: 40rem)', false);
    browser.setMedia('(prefers-color-scheme: dark)', true);

    await vi.waitFor(() =>
      expect(document.body.textContent).toBe('wide, dark'),
    );
  });
});
