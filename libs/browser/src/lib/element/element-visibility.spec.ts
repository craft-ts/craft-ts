// @vitest-environment jsdom
import { craftComputed, craftSignal } from '@craft-ts/core';
import { ɵsetCraftReplayMode } from '@craft-ts/core/internal';
import {
  craftComponent,
  div,
  ifNode,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '@craft-ts/component';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { elementVisibility, type CraftElementVisibility } from '../../element';
import { provideCraftBrowser } from '../../index';
import { startOnFakeBrowser } from './element-harness.fixture';
import { createFakeElementBrowser } from './fake-element-browser';

const shown = craftSignal(true);
const seen: CraftElementVisibility[] = [];

const Watched = craftComponent('WatchedBox', function* () {
  const visible = yield* craftComputed('visible', () => shown());
  return div({ class: 'list' }, [
    ifNode(
      visible,
      () =>
        div({ id: 'box' }).pipe(
          elementVisibility({
            rootSelector: '.list',
            rootMargin: '10px',
            onElementVisibility: (visibility) => {
              expectTypeOf(visibility).toEqualTypeOf<CraftElementVisibility>();
              seen.push(visibility);
            },
          }),
        ),
      () => p('hidden'),
    ),
  ]);
});

const apps: { destroy(): void }[] = [];
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const box = () => document.getElementById('box')!;

async function start() {
  const started = startOnFakeBrowser(Watched);
  apps.push(started.app);
  await tick();
  return started;
}

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  ɵsetCraftReplayMode(false);
  shown.set(true);
  seen.length = 0;
  vi.restoreAllMocks();
});

describe('elementVisibility', () => {
  it('delivers each change once, against the selected root', async () => {
    const { browser } = await start();

    browser.intersect(box(), false);
    browser.intersect(box(), true, 0.5);
    browser.intersect(box(), true, 0.5);

    expect(seen).toEqual([
      { isVisible: false, ratio: 0 },
      { isVisible: true, ratio: 0.5 },
    ]);
    expect(browser.intersectionOptions).toEqual([
      { root: document.querySelector('.list'), rootMargin: '10px' },
    ]);
  });

  it('disconnects when the node goes away', async () => {
    const { browser } = await start();
    const element = box();
    expect(browser.intersectionObserverCount(element)).toBe(1);

    shown.set(false);

    await vi.waitFor(() =>
      expect(browser.intersectionObserverCount(element)).toBe(0),
    );
  });

  it('observes nothing during a replay session, then observes again', async () => {
    const { browser } = await start();

    ɵsetCraftReplayMode(true);
    browser.intersect(box(), true);
    await tick();
    expect(browser.intersectionObserverCount(box())).toBe(0);
    expect(seen).toEqual([]);

    ɵsetCraftReplayMode(false);
    await vi.waitFor(() =>
      expect(seen).toEqual([{ isVisible: true, ratio: 1 }]),
    );
  });

  it('observes nothing on the server', async () => {
    const browser = createFakeElementBrowser();

    await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(Watched),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });
    await tick();

    expect(browser.observationCount).toBe(0);
  });

  it('observes nothing on the server', async () => {
    const browser = createFakeElementBrowser();

    const { rootHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(Watched),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });
    await tick();

    expect(rootHtml).toContain('id="box"');
    expect(browser.observationCount).toBe(0);
  });
});
