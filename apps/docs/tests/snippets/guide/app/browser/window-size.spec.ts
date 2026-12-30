// @vitest-environment jsdom
import { startCraft, provideCraftRootComponent } from '@craft-ts/component';
import { provideCraftBrowser } from '@craft-ts/browser';
import { createFakeBrowser } from '@craft-ts/browser/testing';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

// #region window-size
import { preferredReducedMotion, windowSize } from '@craft-ts/browser';
import { craftComponent, p } from '@craft-ts/component';
import { craftComputed, craftService, withProviders } from '@craft-ts/core';

const { Viewport, provideViewport } = craftService(
  { name: 'viewport', providedIn: 'toProvide' },
  function* () {
    // boolean, never recorded
    const still = yield* preferredReducedMotion('still', { server: false });
    // { width: number; height: number }
    const size = yield* windowSize('size', {
      server: { width: 1280, height: 800 },
    });
    yield* craftComputed('summary', function* () {
      const { width, height } = yield* size();
      const motion = (yield* still()) ? 'still' : 'animated';
      return `${width}x${height}, ${motion}`;
    });
  },
);

export const Stage = craftComponent('Stage', () => p(Viewport.summary)).pipe(
  withProviders(() => [provideViewport()]),
);
// #endregion window-size

describe('the window size example', () => {
  it('follows a resize', async () => {
    document.body.replaceChildren(document.createElement('craft-root'));
    const browser = createFakeBrowser({
      windowSize: { width: 400, height: 800 },
    });
    const app = startCraft({
      config: {
        providers: [
          provideCraftRootComponent(Stage),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });
    onTestFinished(() => app.destroy());
    await vi.waitFor(() =>
      expect(document.body.textContent).toBe('400x800, animated'),
    );

    browser.resize({ width: 900, height: 700 });

    await vi.waitFor(() =>
      expect(document.body.textContent).toBe('900x700, animated'),
    );
  });
});
