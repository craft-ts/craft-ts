// @vitest-environment jsdom
import { craftComputed, craftSignal } from '@craft-ts/core';
import { ɵsetCraftReplayMode } from '@craft-ts/core/internal';
import {
  craftComponent,
  div,
  provideCraftRootComponent,
  renderCraft,
} from '@craft-ts/component';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { reachEnd } from '../../element';
import { provideCraftBrowser } from '../../index';
import { startOnFakeBrowser } from './element-harness.fixture';
import { createFakeElementBrowser } from './fake-element-browser';

const loading = craftSignal(false);
const reached = vi.fn();

const List = craftComponent('EndlessList', function* () {
  const canLoad = yield* craftComputed('canLoad', () => !loading());
  return div(
    div({ id: 'end' }).pipe(
      reachEnd({
        // A Craft computed is passed as it is.
        reachEndEnabled: canLoad,
        onReachEnd: (element) => {
          expectTypeOf(element).toEqualTypeOf<Element>();
          reached();
        },
      }),
    ),
  );
});

const apps: { destroy(): void }[] = [];
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const end = () => document.getElementById('end')!;

async function start() {
  const started = startOnFakeBrowser(List);
  apps.push(started.app);
  await tick();
  return started;
}

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  ɵsetCraftReplayMode(false);
  loading.set(false);
  reached.mockReset();
});

describe('reachEnd', () => {
  it('signals each appearance once', async () => {
    const { browser } = await start();

    browser.intersect(end(), true, 0.5);
    browser.intersect(end(), true, 1);
    expect(reached).toHaveBeenCalledTimes(1);

    browser.intersect(end(), false);
    browser.intersect(end(), true);
    expect(reached).toHaveBeenCalledTimes(2);
  });

  it('observes nothing while the condition is false, then measures again', async () => {
    const { browser } = await start();
    browser.intersect(end(), true);
    reached.mockClear();

    loading.set(true);
    await vi.waitFor(() =>
      expect(browser.intersectionObserverCount(end())).toBe(0),
    );
    browser.intersect(end(), false);
    browser.intersect(end(), true);
    expect(reached).not.toHaveBeenCalled();

    loading.set(false);
    await vi.waitFor(() => expect(reached).toHaveBeenCalledTimes(1));
  });

  it('does not reuse a stale visibility once the list has grown', async () => {
    const { browser } = await start();
    browser.intersect(end(), true);
    loading.set(true);
    await tick();
    reached.mockClear();

    // The new items push the end out of view while nothing is observed.
    browser.intersect(end(), false);
    loading.set(false);
    await tick();

    expect(reached).not.toHaveBeenCalled();
  });

  it('does not signal when the condition turned false before the effect ran', async () => {
    const { browser } = await start();

    loading.set(true);
    browser.intersect(end(), true);

    expect(reached).not.toHaveBeenCalled();
  });

  it('stays silent during a replay session and on the server', async () => {
    const { browser } = await start();
    ɵsetCraftReplayMode(true);
    browser.intersect(end(), true);
    await tick();
    expect(browser.intersectionObserverCount(end())).toBe(0);
    expect(reached).not.toHaveBeenCalled();
    ɵsetCraftReplayMode(false);

    const server = createFakeElementBrowser();
    await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(List),
          ...provideCraftBrowser({ environment: server.environment }),
        ],
      },
    });
    await tick();
    expect(server.observationCount).toBe(0);
  });
});
