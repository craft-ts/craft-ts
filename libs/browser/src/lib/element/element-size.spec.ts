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
  startCraft,
} from '@craft-ts/component';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { provideCraftBrowser } from '../../index';
import { elementSize, type CraftElementSize } from '../../element';
import { startOnFakeBrowser } from './element-harness.fixture';
import { createFakeElementBrowser } from './fake-element-browser';

const shown = craftSignal(true);
const sizes: CraftElementSize[] = [];

const Box = craftComponent('SizedBox', function* () {
  const visible = yield* craftComputed('visible', () => shown());
  return div([
    ifNode(
      visible,
      () =>
        div({ id: 'box' }).pipe(
          elementSize({
            onElementSize: (size, element) => {
              expectTypeOf(size).toEqualTypeOf<CraftElementSize>();
              expectTypeOf(element).toEqualTypeOf<Element>();
              sizes.push(size);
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

function start() {
  const started = startOnFakeBrowser(Box);
  apps.push(started.app);
  return started;
}

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  ɵsetCraftReplayMode(false);
  shown.set(true);
  sizes.length = 0;
  vi.restoreAllMocks();
});

describe('elementSize', () => {
  it('delivers the last size of a burst, once, and never synchronously', async () => {
    const { browser } = start();

    browser.resize(box(), { width: 10, height: 20 });
    browser.resize(box(), { width: 30, height: 40 });
    expect(sizes).toEqual([]);
    await tick();
    browser.resize(box(), { width: 30, height: 40 });
    await tick();

    expect(sizes).toEqual([{ width: 30, height: 40 }]);
  });

  it('disconnects when the node goes away, dropping the pending delivery', async () => {
    const { browser } = start();
    const element = box();
    expect(browser.resizeObserverCount(element)).toBe(1);

    browser.resize(element, { width: 1, height: 1 });
    shown.set(false);
    await vi.waitFor(() =>
      expect(browser.resizeObserverCount(element)).toBe(0),
    );
    await tick();

    expect(sizes).toEqual([]);
  });

  it('observes nothing during a replay session, then observes again', async () => {
    const { browser } = start();
    const element = box();

    ɵsetCraftReplayMode(true);
    expect(browser.resizeObserverCount(element)).toBe(0);
    browser.resize(element, { width: 5, height: 5 });
    await tick();
    expect(sizes).toEqual([]);

    ɵsetCraftReplayMode(false);
    expect(browser.resizeObserverCount(element)).toBe(1);
    await vi.waitFor(() => expect(sizes).toEqual([{ width: 5, height: 5 }]));
  });

  it('observes nothing on the server', async () => {
    const browser = createFakeElementBrowser();

    const { rootHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(Box),
          ...provideCraftBrowser({ environment: browser.environment }),
        ],
      },
    });

    expect(rootHtml).toContain('id="box"');
    expect(browser.observationCount).toBe(0);
  });

  it('warns and stays silent without ResizeObserver', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    document.body.innerHTML = '<craft-root></craft-root>';

    apps.push(
      startCraft({
        config: {
          providers: [
            provideCraftRootComponent(Box),
            ...provideCraftBrowser({ environment: {} }),
          ],
        },
      }),
    );

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('ResizeObserver'),
    );
  });
});
