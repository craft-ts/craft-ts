/**
 * What a page says to the outside: the link-preview tags of its head, and the two
 * files a crawler reads. Every address is the public origin plus the base.
 */
import { withBase, type SiteConfig } from '@craft-ts/docs-ui';

/** The logo the site already ships, square: hence the small `summary` card. */
const SHARE_IMAGE = '/assets/craft-ts-logo.png';

const absolute = (origin: string, base: string, path: string): string =>
  `${origin}${withBase(base, path)}`;

export const sharingTags = (options: {
  readonly origin: string;
  readonly site: SiteConfig;
  readonly route: string;
  readonly title: string;
  readonly description: string;
}) => {
  const { origin, site, route, title, description } = options;
  const image = absolute(origin, site.base, SHARE_IMAGE);
  const og = (key: string, content: string) =>
    ({ attribute: 'property', key: `og:${key}`, content }) as const;
  const twitter = (key: string, content: string) =>
    ({ attribute: 'name', key: `twitter:${key}`, content }) as const;
  return [
    og('type', 'website'),
    og('site_name', site.title),
    og('title', title),
    og('description', description),
    og('url', absolute(origin, site.base, route)),
    og('image', image),
    twitter('card', 'summary'),
    twitter('title', title),
    twitter('description', description),
    twitter('image', image),
  ];
};

export const renderSitemap = (options: {
  readonly origin: string;
  readonly base: string;
  readonly routes: readonly string[];
}): string => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${options.routes
  .map(
    (route) =>
      `  <url><loc>${encodeURI(absolute(options.origin, options.base, route)).replaceAll('&', '&amp;')}</loc></url>`,
  )
  .join('\n')}
</urlset>
`;

/**
 * Crawlers only read the `robots.txt` at the root of a host: under a base such as
 * `/craft/`, this one takes effect once the root of the host serves or repeats it.
 */
export const renderRobotsTxt = (options: {
  readonly origin: string;
  readonly base: string;
}): string => `User-agent: *
Allow: /

Sitemap: ${absolute(options.origin, options.base, '/sitemap.xml')}
`;
