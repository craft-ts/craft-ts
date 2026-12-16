// @vitest-environment jsdom
import {
  img,
  craftComponent,
  renderCraftComponent,
  safeResourceUrl,
} from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { appConfig } from './app.config';

// The `debounced-web-search` example shows book covers from Open Library: the
// demo's security policy is what lets that remote image render.
const COVER = 'https://covers.openlibrary.org/b/id/12345-M.jpg';

describe('demo security policy', () => {
  it('lets the debounced-web-search covers render', async () => {
    const cover = craftComponent('openLibraryCover', () =>
      img({ alt: '', src: safeResourceUrl(COVER) }),
    );
    const { element, destroy } = await renderCraftComponent(cover, {
      providers: appConfig.providers,
    });

    expect(element.querySelector('img')?.getAttribute('src')).toBe(COVER);
    destroy();
  });
});
