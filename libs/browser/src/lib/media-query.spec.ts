// @vitest-environment jsdom
import {
  craftComputed,
  craftMethod,
  state,
  type Provider,
  type EmptyComponentDependencies,
} from '@craft-ts/core';
import { ɵinjectCraftHydrationRuntime } from '@craft-ts/core/internal';
import {
  button,
  craftComponent,
  div,
  ifNode,
  p,
  provideCraftRootComponent,
  renderCraft,
  startCraft,
  type CraftComponent,
} from '@craft-ts/component';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mediaQuery,
  preferredColorScheme,
  provideCraftBrowser,
} from '../index';
import { createFakeBrowser } from '../testing';

const WIDE = '(min-width: 1024px)';
const DARK = '(prefers-color-scheme: dark)';

const Wide = craftComponent('Wide', function* () {
  const isWide = yield* mediaQuery('isWide', WIDE, { server: false });
  return p({ class: 'wide' }, function* () {
    return String(yield* isWide());
  });
});

const Scheme = craftComponent('Scheme', function* () {
  const scheme = yield* preferredColorScheme('scheme', { server: 'light' });
  const isDark = yield* mediaQuery('isDark', DARK, { server: false });
  return p(function* () {
    return `${yield* scheme()} ${yield* isDark()}`;
  });
});

function config(
  root: CraftComponent<object, EmptyComponentDependencies>,
  providers: readonly Provider[] = [],
) {
  return { providers: [provideCraftRootComponent(root), ...providers] };
}

const apps: { destroy(): void }[] = [];

function start(
  root: CraftComponent<object, EmptyComponentDependencies>,
  providers: readonly Provider[] = [],
) {
  const app = startCraft({ config: config(root, providers) });
  apps.push(app);
  return app;
}

const text = () => document.querySelector('craft-root')?.textContent;

beforeEach(() => {
  document.head.replaceChildren();
  document.body.innerHTML = '<craft-root></craft-root>';
});

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  vi.restoreAllMocks();
});

describe('mediaQuery', () => {
  it('renders the real value on the first client pass, then follows it', async () => {
    const browser = createFakeBrowser({ media: { [WIDE]: true } });
    start(Wide, provideCraftBrowser({ environment: browser.environment }));

    expect(text()).toBe('true');

    browser.setMedia(WIDE, false);
    await vi.waitFor(() => expect(text()).toBe('false'));
  });

  it('shares one listener per query and removes it with its last reader', async () => {
    const browser = createFakeBrowser();
    const Toggle = craftComponent('Toggle', function* () {
      const shown = yield* state('shown', 2, function* ({ update }) {
        yield* craftMethod('remove', () => update((count) => count - 1));
      });
      const hasFirst = yield* craftComputed('hasFirst', function* () {
        return (yield* shown()) > 0;
      });
      const hasSecond = yield* craftComputed('hasSecond', function* () {
        return (yield* shown()) > 1;
      });
      const first = craftComponent('First', () => Wide({}));
      const second = craftComponent('Second', () => Wide({}));
      return div([
        button(
          {
            click: function* () {
              yield* shown.remove();
            },
          },
          'remove',
        ),
        ifNode(
          hasFirst,
          () => first({}),
          () => p('none'),
        ),
        ifNode(
          hasSecond,
          () => second({}),
          () => p('none'),
        ),
      ]);
    });
    start(Toggle, provideCraftBrowser({ environment: browser.environment }));
    const remove = () => document.querySelector('button')!.click();

    expect(browser.matchMediaCalls).toEqual([WIDE]);
    expect(browser.listenerCount(WIDE)).toBe(1);

    remove();
    await vi.waitFor(() =>
      expect(document.querySelectorAll('.wide')).toHaveLength(1),
    );
    expect(browser.listenerCount(WIDE)).toBe(1);

    remove();
    await vi.waitFor(() =>
      expect(document.querySelectorAll('.wide')).toHaveLength(0),
    );
    expect(browser.listenerCount(WIDE)).toBe(0);
  });

  it('removes the listener when the application is destroyed', () => {
    const browser = createFakeBrowser();
    const app = startCraft({
      config: config(
        Wide,
        provideCraftBrowser({ environment: browser.environment }),
      ),
    });
    expect(browser.listenerCount(WIDE)).toBe(1);

    app.destroy();

    expect(browser.listenerCount(WIDE)).toBe(0);
  });

  it('uses the server value when matchMedia does not exist', () => {
    start(Wide, provideCraftBrowser({ environment: {} }));

    expect(text()).toBe('false');
  });

  it('works without provideCraftBrowser, on a window without matchMedia', () => {
    start(Wide);

    expect(text()).toBe('false');
  });

  it('uses the server value and warns for a query the browser cannot parse', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const browser = createFakeBrowser();
    browser.rejectMedia(WIDE);
    const Answered = craftComponent('Answered', function* () {
      const isWide = yield* mediaQuery('isWide', WIDE, { server: true });
      return p(function* () {
        return String(yield* isWide());
      });
    });

    start(Answered, provideCraftBrowser({ environment: browser.environment }));

    expect(text()).toBe('true');
    expect(browser.listenerCount(WIDE)).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(WIDE));
  });

  it('builds preferredColorScheme on the same listener', async () => {
    const browser = createFakeBrowser();
    start(Scheme, provideCraftBrowser({ environment: browser.environment }));

    expect(text()).toBe('light false');
    expect(browser.listenerCount(DARK)).toBe(1);

    browser.setMedia(DARK, true);
    await vi.waitFor(() => expect(text()).toBe('dark true'));
  });
});

describe('server rendering and hydration', () => {
  it('renders the server value without reading the browser, then resumes without mismatch', async () => {
    const browser = createFakeBrowser({ media: { [WIDE]: true } });
    const appConfig = config(
      Wide,
      provideCraftBrowser({ environment: browser.environment }),
    );

    const rendered = await renderCraft({ config: appConfig });

    expect(rendered.rootHtml).toContain('>false<');
    expect(browser.matchMediaCalls).toEqual([]);

    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const serverParagraph = host.querySelector('p');
    const app = startCraft({ config: appConfig, host });
    apps.push(app);

    // The first pass over the server DOM: the server value.
    expect(host.textContent).toBe('false');
    await vi.waitFor(() => expect(host.textContent).toBe('true'));
    expect(app).toMatchObject({ mismatches: [] });
    expect(host.querySelector('p')).toBe(serverParagraph);
  });
});

describe('hydration with pending work', () => {
  it('keeps the server value until the pending work has settled', async () => {
    const browser = createFakeBrowser({ media: { [WIDE]: true } });
    let settle: () => void = () => undefined;
    const pending: Promise<void>[] = [];
    const Waiting = craftComponent('Waiting', function* () {
      const isWide = yield* mediaQuery('isWide', WIDE, { server: false });
      for (const work of pending)
        ɵinjectCraftHydrationRuntime()?.track('test', work);
      return p(function* () {
        return String(yield* isWide());
      });
    });
    const appConfig = config(
      Waiting,
      provideCraftBrowser({ environment: browser.environment }),
    );
    const rendered = await renderCraft({ config: appConfig });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    pending.push(new Promise((resolve) => (settle = resolve)));

    apps.push(startCraft({ config: appConfig, host }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(host.textContent).toBe('false');

    settle();
    await vi.waitFor(() => expect(host.textContent).toBe('true'));
  });
});
