import {
  content,
  craftComponent,
  div,
  type CraftNodeChild,
} from '@craft-ts/component';
import {
  withProviders,
  craftExpose,
  craftService,
  fromEventToSource$,
  state,
  craftMethod,
} from '@craft-ts/core';
import {
  DocHome,
  DocLayout,
  DocNotFound,
  DocPage,
  defaultLabels,
  withBase,
  type DocComponents,
  type SearchEntry,
} from '@craft-ts/docs-ui';
import type { Input } from '@craft-ts/component';
import { AgentPrompt } from './components/agent-prompt.ts';
import { AuthorNote } from './components/author-note.ts';
import { CloudBanner } from './components/cloud-banner.ts';
import { CloudTeaser } from './components/cloud-teaser.ts';
import { CloudWaitlist } from './components/cloud-waitlist.ts';
import { CLOUD_PAGE } from './cloud.ts';
import { SessionLoop } from './components/session-loop.ts';
import { TemplateMigrator } from './components/template-migrator.ts';
import { LOCKED_DARK_PATH } from './locked.ts';
import { DocsNavigation, provideDocsNavigation } from './navigation.ts';
import type { DocsProps, PageData, SiteConfig } from './page-data.ts';

/** Where the search index is written, next to the pages. */
export const SEARCH_INDEX = 'search-index.json';

/** What shows a reader is about to search: the button, reached by pointer, focus or touch. */
const SEARCH_BUTTON = '[data-craft-name="docSearchButton"]';

/**
 * The search index. It is the whole text of the site (a megabyte of JSON), so it is not
 * part of any page and is not fetched with one: a reader who never searches never pays
 * for it. It is fetched at the first sign of intent — the pointer over the search button,
 * its focus, a touch, or ⌘K / Ctrl+K — which is a few hundred milliseconds before the
 * dialog is open and typed in; whatever is typed meanwhile is answered as soon as it lands.
 */
export const { DocsSearchIndex, provideDocsSearchIndex } = craftService(
  { name: 'docsSearchIndex', providedIn: 'toProvide' },
  function* () {
    const entries = yield* state(
      'entries',
      [] as readonly SearchEntry[],
      function* ({ update }) {
        yield* craftMethod('load', (url: string) => {
          fetch(url)
            .then((response) => response.json())
            .then((loaded: readonly SearchEntry[]) => update(() => loaded))
            .catch(() => undefined);
        });
      },
    );
    // Only in a browser: the server has no one to search.
    if (typeof window !== 'undefined') {
      const base = document.documentElement.getAttribute('data-base') ?? '/';
      let requested = false;
      const request = () => {
        if (requested) return;
        requested = true;
        entries.load(`${base}${SEARCH_INDEX}`);
      };
      for (const type of [
        'pointerover',
        'pointerdown',
        'focusin',
        'touchstart',
      ]) {
        fromEventToSource$<Event>(document, type).subscribe((event) => {
          if ((event.target as Element | null)?.closest?.(SEARCH_BUTTON))
            request();
        });
      }
      fromEventToSource$<KeyboardEvent>(document, 'keydown').subscribe(
        (event) => {
          if (
            (event.metaKey || event.ctrlKey) &&
            event.key.toLowerCase() === 'k'
          )
            request();
        },
      );
    }
    yield* craftExpose('load', entries.load);
  },
);

/** The pages that name a component (`<AuthorNote />`) get the site's own. */
const components = (base: string): DocComponents => ({
  AuthorNote: () =>
    AuthorNote({
      base: function* () {
        return base;
      },
    }),
  CraftTemplateMigrator: () => TemplateMigrator({}),
  CloudTeaser: () =>
    CloudTeaser({
      base: function* () {
        return base;
      },
    }),
  CloudWaitlist: () => CloudWaitlist({}),
});

const body = (site: SiteConfig, page: PageData): CraftNodeChild => {
  const registry = components(site.base);
  const read = (blocks: PageData['blocks']): CraftNodeChild =>
    DocPage({
      blocks: function* () {
        return blocks;
      },
      components: function* () {
        return registry;
      },
    });
  switch (page.kind) {
    case 'home':
      return div([
        DocHome({
          hero: function* () {
            return page.hero as NonNullable<PageData['hero']>;
          },
          features: function* () {
            return page.features ?? [];
          },
          base: function* () {
            return site.base;
          },
          drawing: content(() => SessionLoop({})),
          extra: content(() => AgentPrompt({})),
        }),
        read(page.blocks),
      ]);
    case 'notFound':
      return DocNotFound({
        eyebrow: function* () {
          return '404';
        },
        heading: function* () {
          return 'Off the trail';
        },
        message: function* () {
          return 'This page is not in the herbarium. It may have moved, or never grown.';
        },
        homeLabel: function* () {
          return 'Back to the start';
        },
        homeHref: function* () {
          return site.base;
        },
      });
    default:
      return read(page.blocks);
  }
};

const lockedModeOf = (route: string): '' | 'dark' =>
  route.startsWith(LOCKED_DARK_PATH) ? 'dark' : '';

export const DocsRoot = craftComponent(
  'DocsRoot',
  function* (input: { readonly [K in keyof DocsProps]: Input<DocsProps[K]> }) {
    const index = yield* DocsSearchIndex();
    const navigation = yield* DocsNavigation();
    const site = yield* input.site();
    const loaded = yield* input.page();
    // The page the server drew, until the reader moves to another without a load.
    const page = (yield* navigation.page()) ?? loaded;
    // The cloud page is where the banner leads: it does not announce itself.
    const children: CraftNodeChild[] =
      page.route === CLOUD_PAGE
        ? []
        : [
            CloudBanner({
              href: function* () {
                return withBase(site.base, CLOUD_PAGE);
              },
            }),
          ];
    const layout = DocLayout({
      site: function* () {
        return site;
      },
      path: function* () {
        return withBase(site.base, page.route);
      },
      outline: function* () {
        return page.outline;
      },
      currentHeading: function* () {
        return '';
      },
      scope: function* () {
        return '';
      },
      lockedMode: function* () {
        return lockedModeOf(page.route);
      },
      searchIndex: index.entries,
      footerNote: function* () {
        return `${site.title} · MIT licensed`;
      },
      footerLinks: function* () {
        return [
          { text: 'GitHub', href: 'https://github.com/craft-ts/craft-ts' },
          { text: 'npm', href: 'https://www.npmjs.com/org/craft-ts' },
        ];
      },
      labels: function* () {
        return defaultLabels;
      },
      badge: function* () {
        return 'Beta';
      },
      body: content(() => body(site, page)),
    });
    children.push(layout);
    return div(children);
  },
).pipe(
  withProviders(() => [provideDocsSearchIndex(), provideDocsNavigation()]),
);
