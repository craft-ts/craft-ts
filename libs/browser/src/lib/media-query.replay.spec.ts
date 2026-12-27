// @vitest-environment jsdom
/**
 * Record with one application, replay in another, through the real debug
 * session capture and replay bridge: nothing of the pipeline is faked.
 */
import {
  provideCraftDebugReplayBridge,
  provideCraftDebugSessionCapture,
} from '@craft-ts/ai';
import { runInCraftContext } from '@craft-ts/core';
import {
  ɵinjectDebugSessionRecorder,
  ɵsetCraftReplayMode,
  type ɵDebugSessionRecorder,
} from '@craft-ts/core/internal';
import {
  craftComponent,
  p,
  provideCraftRootComponent,
  startCraft,
  type CraftComponent,
} from '@craft-ts/component';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  mediaQuery,
  preferredColorScheme,
  preferredReducedMotion,
  provideCraftBrowser,
} from '../index';
import { createFakeBrowser } from '../testing';
import { ɵcraftBrowserSource } from './browser-source';
import { ɵmediaChannel, ɵselectMatches } from './media-query';

const DARK = '(prefers-color-scheme: dark)';
/**
 * One origin per application: the bridge of a destroyed one may still be
 * listening on the window, and must not answer for the next.
 */
let dashboards = 0;
type PostedMessage = Readonly<Record<string, unknown>> & { type: string };

const App = craftComponent('ReplayedScheme', function* () {
  const scheme = yield* preferredColorScheme('scheme', { server: 'light' });
  const isDark = yield* mediaQuery('isDark', DARK, { server: false });
  return p(function* () {
    return `${yield* scheme()} ${yield* isDark()}`;
  });
});

const cleanups: (() => void)[] = [];

/** Boots an application driven by a fake dashboard, as in the replay iframe. */
function start(
  browser: ReturnType<typeof createFakeBrowser>,
  root: CraftComponent<object> = App,
) {
  document.body.innerHTML = '<craft-root></craft-root>';
  const origin = `http://dashboard-${++dashboards}.test`;
  const posted: PostedMessage[] = [];
  const dashboard = Object.assign(Object.create(window), {
    postMessage: (message: PostedMessage) => posted.push(message),
  });
  vi.spyOn(window, 'parent', 'get').mockReturnValue(dashboard);
  const app = startCraft({
    config: {
      providers: [
        provideCraftRootComponent(root),
        ...provideCraftDebugSessionCapture(),
        ...provideCraftDebugReplayBridge({
          parentOrigins: [origin],
        }),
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
  const errors = () => posted.filter((message) => message.type === 'error');
  return {
    app,
    posted,
    send,
    errors,
    exportSession(): string {
      send({ type: 'export' });
      const message = posted.find(({ type }) => type === 'export');
      return String(message?.['session']);
    },
    async step(): Promise<void> {
      const steps = () => posted.filter(({ type }) => type === 'step').length;
      const before = steps();
      send({ type: 'step' });
      await vi.waitFor(() => {
        expect(errors()).toEqual([]);
        expect(steps()).toBe(before + 1);
      });
    },
  };
}

const text = () => document.querySelector('craft-root')?.textContent;

/** A recorded interaction: what one replay step moves the timeline to. */
async function interaction(recorder: ɵDebugSessionRecorder): Promise<void> {
  // Two events in the same millisecond would have no order of time.
  await new Promise((resolve) => setTimeout(resolve, 5));
  recorder.capture('hover', 'emitted', {
    name: 'hover:enter',
    payload: { action: 'enter', selector: 'body', clientX: 1, clientY: 1 },
  });
}

async function record(): Promise<string> {
  const browser = createFakeBrowser({ media: { [DARK]: true } });
  const page = start(browser);
  const recorder = runInCraftContext(page.app.injector, () =>
    ɵinjectDebugSessionRecorder(),
  );
  if (!recorder) throw new Error('The debug session capture is not enabled.');
  expect(text()).toBe('dark true');
  await interaction(recorder);
  browser.setMedia(DARK, false);
  await vi.waitFor(() => expect(text()).toBe('light false'));
  await interaction(recorder);
  browser.setMedia(DARK, true);
  await vi.waitFor(() => expect(text()).toBe('dark true'));
  await interaction(recorder);
  const archive = page.exportSession();
  page.app.destroy();
  return archive;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  ɵsetCraftReplayMode(false);
  vi.restoreAllMocks();
});

describe('record then replay', () => {
  it('never records a channel that carries personal data', async () => {
    const browser = createFakeBrowser({ media: { [DARK]: true } });
    const Personal = craftComponent('Personal', function* () {
      const position = yield* ɵcraftBrowserSource('position', {
        server: false,
        channel: { ...ɵmediaChannel(DARK), record: false },
        select: ɵselectMatches,
      });
      return p(function* () {
        return String(yield* position());
      });
    });
    const page = start(browser, Personal);
    browser.setMedia(DARK, false);
    await vi.waitFor(() => expect(text()).toBe('false'));

    expect(page.exportSession()).not.toContain('craft-browser');
  });

  it('never records an accessibility preference', async () => {
    const motion = '(prefers-reduced-motion: reduce)';
    const contrast = '(prefers-contrast: more)';
    const forced = '(min-width: 40rem) and (FORCED-COLORS: active)';
    const inverted = '(inverted-colors: inverted)';
    const queries = [motion, contrast, forced, inverted];
    const browser = createFakeBrowser({
      media: Object.fromEntries(queries.map((query) => [query, true])),
    });
    const server = { server: false };
    const Preferences = craftComponent('Preferences', function* () {
      const reduced = yield* preferredReducedMotion('reduced', server);
      const contrasted = yield* mediaQuery('contrasted', contrast, server);
      const colors = yield* mediaQuery('colors', forced, server);
      const flipped = yield* mediaQuery('flipped', inverted, server);
      return p(function* () {
        return `${yield* reduced()} ${yield* contrasted()} ${yield* colors()} ${yield* flipped()}`;
      });
    });
    const page = start(browser, Preferences);
    expect(text()).toBe('true true true true');
    for (const query of queries) browser.setMedia(query, false);
    await vi.waitFor(() => expect(text()).toBe('false false false false'));

    const archive = page.exportSession();
    for (const query of queries)
      expect(archive).not.toContain(`media:${query}`);
  });

  it('records the value and each change once, though two sources read it', async () => {
    const {
      events,
    }: {
      events: {
        kind: string;
        payload: { transportId: string; instanceId: string; data: unknown };
      }[];
    } = JSON.parse(await record());

    expect(
      events
        .filter((event) => event.kind === 'transport')
        .map(({ payload }) => [
          payload.transportId,
          payload.instanceId,
          payload.data,
        ]),
    ).toEqual(
      [true, false, true].map((matches) => [
        'craft-browser',
        `media:${DARK}`,
        { codec: 'json', value: { matches } },
      ]),
    );
  });

  it('replays the recorded values without ever calling matchMedia', async () => {
    const archive = await record();
    for (const cleanup of cleanups.splice(0)) cleanup();
    const originalUrl = location.href;
    cleanups.push(() => history.replaceState(null, '', originalUrl));
    history.replaceState(null, '', '/?craft-debug-replay=1');
    // A browser that answers the opposite of the recording.
    const browser = createFakeBrowser({ media: { [DARK]: false } });

    const target = start(browser);
    expect(text()).toBe('light false');
    target.send({ type: 'start', session: archive });
    await vi.waitFor(() =>
      expect(target.posted).toContainEqual(
        expect.objectContaining({ type: 'status', status: 'ready' }),
      ),
    );

    await target.step();
    await vi.waitFor(() => expect(text()).toBe('dark true'));
    await target.step();
    await vi.waitFor(() => expect(text()).toBe('light false'));
    expect(browser.matchMediaCalls).toEqual([]);
    await target.step();
    // The replay is over: the page keeps what it ended on.
    await vi.waitFor(() => expect(text()).toBe('dark true'));

    expect(target.errors()).toEqual([]);
    expect(target.posted.filter(({ type }) => type === 'difference')).toEqual(
      [],
    );
    // One call, made when the replay ended and the source went live again.
    expect(browser.matchMediaCalls).toEqual([DARK]);
  });

  it('detaches a live listener when a replay starts, and attaches it again after', async () => {
    const browser = createFakeBrowser({ media: { [DARK]: true } });
    start(browser);
    expect(browser.listenerCount(DARK)).toBe(1);

    ɵsetCraftReplayMode(true);
    expect(browser.listenerCount(DARK)).toBe(0);
    // Nothing recorded yet: the server value.
    await vi.waitFor(() => expect(text()).toBe('light false'));

    ɵsetCraftReplayMode(false);
    expect(browser.listenerCount(DARK)).toBe(1);
    await vi.waitFor(() => expect(text()).toBe('dark true'));
  });
});
