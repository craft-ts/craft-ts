import { describe, expect, it } from 'vitest';
import { renderRobotsTxt, renderSitemap, sharingTags } from './sharing.ts';
import { siteAt } from './site.ts';

const origin = 'https://example.test';

describe('what a page says to the outside', () => {
  it('describes a page to a link preview with absolute addresses', () => {
    const tags = sharingTags({
      origin,
      site: siteAt('/craft/'),
      route: '/guide/a',
      title: 'A | @craft-ts',
      description: 'About A',
    });
    expect(
      Object.fromEntries(tags.map((tag) => [tag.key, tag.content])),
    ).toMatchObject({
      'og:title': 'A | @craft-ts',
      'og:url': 'https://example.test/craft/guide/a',
      'og:image': 'https://example.test/craft/assets/craft-ts-logo.png',
      'twitter:card': 'summary',
      'twitter:description': 'About A',
    });
  });

  it('lists every route in the sitemap, and robots.txt points to it', () => {
    const sitemap = renderSitemap({
      origin,
      base: '/craft/',
      routes: ['/', '/guide/'],
    });
    expect(sitemap).toContain('<loc>https://example.test/craft/</loc>');
    expect(sitemap).toContain('<loc>https://example.test/craft/guide/</loc>');
    expect(renderRobotsTxt({ origin, base: '/craft/' })).toContain(
      'Sitemap: https://example.test/craft/sitemap.xml',
    );
  });
});
