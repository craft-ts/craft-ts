// @vitest-environment jsdom
/**
 * The real debug session capture and replay bridge: a gesture is recorded, and
 * nothing observes the browser while the recording plays.
 */
import {
  provideCraftDebugReplayBridge,
  provideCraftDebugSessionCapture,
} from '@craft-ts/ai';
import {
  provideCorrelationIdTracking,
  runInCraftContext,
} from '@craft-ts/core';
import {
  ɵinjectDebugSessionRecorder,
  ɵsetCraftReplayMode,
} from '@craft-ts/core/internal';
import {
  craftComponent,
  div,
  provideCraftRootComponent,
  startCraft,
} from '@craft-ts/component';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { elementSize, type CraftElementSize } from '../../element';
import { provideCraftBrowser } from '../../index';
import { createFakeElementBrowser } from './fake-element-browser';

const sizes: CraftElementSize[] = [];
const App = craftComponent('ReplayedSize', () =>
  div({ id: 'box' }).pipe(
    elementSize({
      onElementSize: (size) => {
        sizes.push(size);
      },
    }),
  ),
);

const cleanups: (() => void)[] = [];
let dashboards = 0;

function start(browser: ReturnType<typeof createFakeElementBrowser>) {
  document.body.innerHTML = '<craft-root></craft-root>';
  const origin = `http://element-dashboard-${++dashboards}.test`;
  const posted: Record<string, unknown>[] = [];
  const dashboard = Object.assign(Object.create(window), {
    postMessage: (message: Record<string, unknown>) => posted.push(message),
  });
  vi.spyOn(window, 'parent', 'get').mockReturnValue(dashboard);
  const app = startCraft({
    config: {
      providers: [
        provideCraftRootComponent(App),
        ...provideCraftDebugSessionCapture(),
        ...provideCorrelationIdTracking(),
        ...provideCraftDebugReplayBridge({ parentOrigins: [origin] }),
        ...provideCraftBrowser({ environment: browser.environment }),
      ],
    },
  });
  cleanups.push(() => app.destroy());
  const send = (data: Readonly<Record<string, unknown>>) => {
    const event = new MessageEvent('message', {
      data: { channel: 'craft-debug-replay', ...data },
      origin,
    });
    Object.defineProperty(event, 'source', { value: dashboard });
    window.dispatchEvent(event);
  };
  return { app, posted, send };
}

const box = () => document.getElementById('box')!;

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  ɵsetCraftReplayMode(false);
  sizes.length = 0;
  vi.restoreAllMocks();
});

describe('record then replay', () => {
  it('records each delivery, and observes nothing during the replay', async () => {
    const browser = createFakeElementBrowser();
    const page = start(browser);
    const recorder = runInCraftContext(page.app.injector, () =>
      ɵinjectDebugSessionRecorder(),
    );
    if (!recorder) throw new Error('The debug session capture is not enabled.');
    // A gesture is recorded inside a clip, which an interaction opens.
    recorder.capture('hover', 'emitted', {
      name: 'hover:enter',
      payload: { action: 'enter', selector: 'body', clientX: 1, clientY: 1 },
    });
    browser.resize(box(), { width: 12, height: 34 });
    await vi.waitFor(() => expect(sizes).toHaveLength(1));
    page.send({ type: 'export' });
    const archive = String(
      page.posted.find(({ type }) => type === 'export')?.['session'],
    );
    expect(archive).toContain('gesture:elementSize');
    page.app.destroy();

    for (const cleanup of cleanups.splice(0)) cleanup();
    const originalUrl = location.href;
    cleanups.push(() => history.replaceState(null, '', originalUrl));
    history.replaceState(null, '', '/?craft-debug-replay=1');
    const replayed = createFakeElementBrowser();
    const target = start(replayed);
    target.send({ type: 'start', session: archive });
    await vi.waitFor(() =>
      expect(target.posted).toContainEqual(
        expect.objectContaining({ type: 'status', status: 'ready' }),
      ),
    );
    replayed.resize(box(), { width: 1, height: 1 });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(replayed.resizeObserverCount(box())).toBe(0);
    expect(sizes).toHaveLength(1);
    expect(target.posted.filter(({ type }) => type === 'error')).toEqual([]);
  });
});
