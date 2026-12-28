// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  describeBrokenLinks,
  findBrokenLinks,
  isCurrent,
  normalizePath,
  pagerFor,
  searchEntries,
  sidebarFor,
  sidebarPages,
  trailFor,
} from '@craft-ts/docs-ui';
import {
  buildSiteData,
  createCodeHighlighter,
  discoverPages,
  filesOfRoute,
  routeOfFile,
  type SiteData,
} from '@craft-ts/docs-ui/node';
import { llmsIntro, siteAt } from './site.ts';

/**
 * The real docs and the real navigation of the site, run through the site
 * model. Where `corpus.spec.ts` says the *pages* survive the move, this says the
 * *navigation* does: every link of every sidebar leads to a page, every page is
 * reachable, and a search finds what a reader would look for.
 */
const SRC_ROOT = path.resolve(import.meta.dirname, '../../../docs');
const site = siteAt('/craft/');

describe('the navigation of the site, on the pages of apps/docs', () => {
  it('keeps the title, the base and the sections of the top bar', () => {
    expect(site.title).toBe('@craft-ts');
    expect(site.base).toBe('/craft/');
    expect(site.nav.map((entry) => entry.text)).toEqual([
      'Learn',
      'AI agents',
      'Guide',
      'Reference',
      'Packages',
      'Resources',
    ]);
    expect(Object.keys(site.sidebar).sort()).toEqual(
      ['/guide/', '/guide/ai/', '/learn/', '/reference/', '/resources/'].sort(),
    );
  });

  it('turns a link with a directory into its index page, and every link into a file that exists', () => {
    const dangling: string[] = [];
    for (const entries of Object.values(site.sidebar)) {
      for (const page of sidebarPages(entries)) {
        const exists = filesOfRoute(page.link).some((file) =>
          existsSync(path.join(SRC_ROOT, file)),
        );
        if (!exists) dangling.push(page.link);
      }
    }
    expect(dangling).toEqual([]);
  });

  it('routes a file to the path it is served at, and back', () => {
    expect(routeOfFile('index.md')).toBe('/');
    expect(routeOfFile('guide/index.md')).toBe('/guide/');
    expect(routeOfFile('guide/state/local-state.md')).toBe(
      '/guide/state/local-state',
    );
    expect(filesOfRoute('/guide/')).toEqual(['guide/index.md']);
    expect(filesOfRoute('/guide/state/local-state')).toEqual([
      'guide/state/local-state.md',
      'guide/state/local-state/index.md',
    ]);
  });
});

describe('the pages of apps/docs, as the site model sees them', () => {
  const pages = discoverPages(SRC_ROOT);

  it('finds the pages and leaves the repository files out', () => {
    expect(pages.length).toBeGreaterThan(100);
    expect(pages.map((page) => page.file)).not.toContain('README.md');
    expect(pages.map((page) => page.route)).toContain('/');
  });

  // Pages that exist, are linked from other pages, and are in no sidebar: a reader
  // who lands on one has no sidebar entry highlighted and no previous/next. The list is
  // fixed so a new orphan fails this test; the way to shrink it is to add the page to
  // `src/server/site.ts`.
  const KNOWN_ORPHANS = [
    // The migration notes sit in the Resources sidebar, not under /guide.
    '/guide/migration/insertions-yield',
    '/guide/migration/production-mode',
    '/guide/migration/wave-1-tag-and-provided-in',
    '/guide/routing/hash-location',
    '/guide/testing/architecture/primitive-method-usage',
    '/guide/testing/architecture/resource-params-query-state',
    '/guide/testing/architecture/unused-primitive-method',
    '/guide/testing/folder-layout',
  ];

  it('puts every page in the sidebar of its section, bar the known orphan pages', () => {
    const orphans = pages
      .filter((page) => page.route !== '/')
      .filter((page) => {
        const sidebar = sidebarFor(site, page.route);
        return !sidebarPages(sidebar).some((entry) =>
          isCurrent(entry.link, page.route),
        );
      })
      .map((page) => page.route);
    expect(orphans).toEqual(KNOWN_ORPHANS);
  });

  it('gives every page of a sidebar a trail and a pager that agree with it', () => {
    for (const entries of Object.values(site.sidebar)) {
      const list = sidebarPages(entries);
      list.forEach((page, index) => {
        // A page listed under another section's prefix (`/resources/ai-agents` in
        // the AI sidebar) is read inside the sidebar of its own prefix.
        if (sidebarFor(site, page.link) !== entries) return;
        const pager = pagerFor(site, page.link);
        expect(pager.next?.link, `after ${page.link}`).toBe(
          list[index + 1]?.link,
        );
        expect(pager.previous?.link, `before ${page.link}`).toBe(
          list[index - 1]?.link,
        );
        expect(
          trailFor(site, page.link).at(-1)?.label,
          `trail of ${page.link}`,
        ).toBe(page.text);
      });
    }
  });

  it('lights exactly one section of the bar for a page of the guide', () => {
    expect(
      normalizePath('/craft/guide/state/local-state.html', site.base),
    ).toBe('/guide/state/local-state');
  });
});

describe('the data a build derives from the pages', () => {
  let highlighter: Awaited<ReturnType<typeof createCodeHighlighter>>;
  let data: SiteData;
  beforeAll(async () => {
    highlighter = await createCodeHighlighter();
    data = await buildSiteData({
      srcRoot: SRC_ROOT,
      site,
      highlighter,
      llms: { origin: 'https://craft-ts.github.io' },
    });
  }, 120_000);
  afterAll(() => highlighter.dispose());

  it('parses every page with no unresolved import and no HTML left over', () => {
    const kinds = data.diagnostics.map((diagnostic) => diagnostic.kind);
    expect(kinds.filter((kind) => kind === 'snippet-missing')).toEqual([]);
    expect(kinds.filter((kind) => kind === 'snippet-region-missing')).toEqual(
      [],
    );
    expect(kinds.filter((kind) => kind === 'html-block')).toEqual([]);
  });

  it('indexes every page, and finds a page by what a reader would type', () => {
    expect(data.searchIndex.length).toBe(data.pages.length);
    const hits = searchEntries(data.searchIndex, 'insertions');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.entry.href).toMatch(/insertion/);
  });

  it('has no link that leads to a page or a heading that does not exist', () => {
    // Neither the build nor the browser says so: a dead anchor just does not scroll. This is
    // the one place that does, so a rename of a page or a heading fails here and not for a reader.
    expect(describeBrokenLinks(findBrokenLinks(data.pages))).toEqual([]);
  });

  it('writes an llms.txt with one section per group of the sidebars and a link per page, the home page apart', () => {
    expect(data.llms.startsWith('# @craft-ts\n')).toBe(true);
    expect(data.llms).toContain('## Core concepts');
    expect(data.llms).toContain(
      '(https://craft-ts.github.io/craft/guide/state/local-state)',
    );
    // Each page is listed once. The home page is what the header says.
    const links =
      data.llms.match(/\]\(https:\/\/craft-ts\.github\.io[^)]*\)/g) ?? [];
    expect(new Set(links).size).toBe(links.length);
    expect(links.length).toBe(data.pages.length - 1);
  });
});

describe('what llms.txt says first', () => {
  const linked: string[] = [];
  const intro = llmsIntro((route) => {
    linked.push(route);
    return `https://x.dev/craft${route}.md`;
  });

  it('gives the version of the published package and both ways in', () => {
    const { version } = JSON.parse(
      readFileSync(path.join(SRC_ROOT, '../../libs/core/package.json'), 'utf8'),
    ) as { version: string };
    expect(intro.title).toBe('CraftTS');
    expect(intro.details).toContain(`- Version: ${version}. Pre-1.0`);
    expect(intro.details).toContain('- It is not an Angular library.');
    expect(intro.details.indexOf('## Evaluating CraftTS')).toBeLessThan(
      intro.details.indexOf('## Writing CraftTS code'),
    );
  });

  it('links pages that exist', () => {
    const routes = discoverPages(SRC_ROOT).map((page) => page.route);
    expect(linked.length).toBeGreaterThan(5);
    expect(linked.filter((route) => !routes.includes(route))).toEqual([]);
  });
});
