// @vitest-environment jsdom
/**
 * Record with one application, replay in another, through the real debug
 * session capture and replay bridge: nothing of the pipeline is faked.
 */
import {
  provideCraftDebugReplayBridge,
  provideCraftDebugSessionCapture,
} from '@craft-ts/ai';
import {
  provideCraftTemporalRuntime,
  runInCraftContext,
  VirtualCraftTemporalRuntime,
  type Provider,
  type EmptyComponentDependencies,
} from '@craft-ts/core';
import {
  ɵinjectDebugSessionRecorder,
  ɵsetCraftReplayMode,
  type ɵDebugSessionRecorder,
} from '@craft-ts/core/internal';
import {
  craftComponent,
  div,
  ifNode,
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
  windowSize,
} from '../index';
import { createFakeBrowser } from '../testing';
import { ɵinjectCraftBrowserConfig } from './browser-config';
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
  root: CraftComponent<object, EmptyComponentDependencies> = App,
  providers: Provider[] = [],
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
        ...providers,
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

const WindowSize = craftComponent('WindowSize', function* () {
  const size = yield* windowSize('size', { server: { width: 1, height: 1 } });
  return p(function* () {
    return String((yield* size()).width);
  });
});

/** A page whose window size is recorded, on a clock only the test moves. */
function resizable(
  root: CraftComponent<object, EmptyComponentDependencies> = WindowSize,
) {
  const temporal = new VirtualCraftTemporalRuntime();
  const browser = createFakeBrowser({
    windowSize: { width: 400, height: 800 },
    media: { [DARK]: true },
  });
  const page = start(browser, root, [provideCraftTemporalRuntime(temporal)]);
  const recorder = runInCraftContext(page.app.injector, () =>
    ɵinjectDebugSessionRecorder(),
  );
  if (!recorder) throw new Error('The debug session capture is not enabled.');
  return {
    page,
    temporal,
    browser,
    captures: vi.spyOn(recorder, 'capture'),
    resize: (width: number) => browser.resize({ width, height: 800 }),
    waiting: () => temporal.pendingTasks('craft-browser').length,
    /** The widths the session holds. */
    recorded(): number[] {
      page.posted.length = 0;
      const archive: {
        events: {
          kind: string;
          payload: { data: { value: { width: number } } };
        }[];
      } = JSON.parse(page.exportSession());
      return archive.events
        .filter(({ kind }) => kind === 'transport')
        .map(({ payload }) => payload.data.value.width);
    },
  };
}

type Session = Readonly<{
  events: readonly Readonly<{ kind: string; payload?: unknown }>[];
  clear(): void;
  startRecord(): unknown;
}>;

/** The recorder is the session itself, which `@craft-ts/ai` keeps private. */
const isSession = (recorder: object | null): recorder is Session =>
  !!recorder &&
  'events' in recorder &&
  'clear' in recorder &&
  'startRecord' in recorder;

function sessionOf(app: ReturnType<typeof start>['app']): Session {
  const recorder = runInCraftContext(app.injector, () =>
    ɵinjectDebugSessionRecorder(),
  );
  if (!isSession(recorder)) throw new Error('The capture is not enabled.');
  return recorder;
}

const transports = (captures: ReturnType<typeof resizable>['captures']) =>
  captures.mock.calls.filter(([kind]) => kind === 'transport');

describe('the recording of a window being resized', () => {
  it('records at once, then one value per interval, the last of a burst included', async () => {
    const { temporal, resize, recorded, waiting } = resizable();
    expect(recorded()).toEqual([400]);

    for (const width of [500, 501, 502]) resize(width);
    // The page does not wait for the recording.
    await vi.waitFor(() => expect(text()).toBe('502'));
    expect(recorded()).toEqual([400]);

    await temporal.advanceBy(79);
    expect(recorded()).toEqual([400]);
    await temporal.advanceBy(1);
    expect(recorded()).toEqual([400, 502]);
    expect(waiting()).toBe(0);

    await temporal.advanceBy(80);
    resize(600);
    expect(recorded()).toEqual([400, 502, 600]);
  });

  it('records a waiting size when the application is destroyed', async () => {
    const { page, temporal, resize, captures, waiting } = resizable();
    resize(500);
    expect(waiting()).toBe(1);

    page.app.destroy();
    expect(waiting()).toBe(0);
    await temporal.advanceBy(80);
    expect(transports(captures)).toHaveLength(1);
  });

  it('leaves the waiting size in the session destroyed with the application', async () => {
    const { page, resize } = resizable();
    const session = sessionOf(page.app);
    resize(500);

    page.app.destroy();

    expect(
      session.events
        .filter(({ kind }) => kind === 'transport')
        .map(({ payload }) => payload),
    ).toEqual([
      expect.objectContaining({
        data: { codec: 'json', value: { width: 400, height: 800 } },
      }),
      expect.objectContaining({
        data: { codec: 'json', value: { width: 500, height: 800 } },
      }),
    ]);
  });

  describe('when the recording starts again', () => {
    function restartable(
      root?: CraftComponent<object, EmptyComponentDependencies>,
    ) {
      const started = resizable(root);
      const session = sessionOf(started.page.app);
      return {
        ...started,
        /** What an idle pause does: the events go, then a recording starts. */
        restart() {
          session.clear();
          session.startRecord();
        },
      };
    }

    it('records the size again, though it has not changed', () => {
      const { restart, recorded } = restartable();
      restart();
      expect(recorded()).toEqual([400]);
    });

    it('begins with a size still waiting, and records it once', async () => {
      const { temporal, resize, restart, recorded, waiting } = restartable();
      resize(500);
      restart();
      expect(recorded()).toEqual([500]);
      expect(waiting()).toBe(0);
      await temporal.advanceBy(80);
      expect(recorded()).toEqual([500]);
    });

    it('records nothing during a replay', async () => {
      const { page, restart, recorded } = restartable();
      const replay = runInCraftContext(page.app.injector, () =>
        ɵinjectCraftBrowserConfig(),
      )?.replay;
      ɵsetCraftReplayMode(true);
      // The page now shows a value of the session being replayed.
      replay?.adapter.replay?.({
        id: 'window-size',
        url: '',
        direction: 'incoming',
        messageType: 'value',
        elapsedMs: 0,
        data: { width: 700, height: 800 },
      });
      await vi.waitFor(() => expect(text()).toBe('700'));
      restart();
      expect(recorded()).toEqual([]);
    });

    it('records nothing for a source that is gone', async () => {
      const Page = craftComponent('Gone', function* () {
        const open = yield* mediaQuery('open', DARK, { server: true });
        return div([
          ifNode(
            'shown',
            function* () {
              return yield* open();
            },
            () => WindowSize(),
          ),
        ]);
      });
      const { page, browser, restart, recorded } = restartable(Page);
      // Opened again, to see its subscription.
      browser.setMedia(DARK, false);
      await vi.waitFor(() =>
        expect(browser.windowListenerCount('resize')).toBe(0),
      );
      const stop = vi.fn();
      const recorder = runInCraftContext(page.app.injector, () =>
        ɵinjectDebugSessionRecorder(),
      );
      if (!recorder) throw new Error('The capture is not enabled.');
      vi.spyOn(recorder, 'ɵonRecordingStart').mockReturnValue(stop);
      browser.setMedia(DARK, true);
      await vi.waitFor(() =>
        expect(browser.windowListenerCount('resize')).toBe(1),
      );
      expect(stop).not.toHaveBeenCalled();

      browser.setMedia(DARK, false);
      await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
      restart();
      // The media query alone: it has no width.
      expect(recorded()).toEqual([undefined]);
    });
  });

  it('records a waiting size when its source is released', async () => {
    const Page = craftComponent('Page', function* () {
      const open = yield* mediaQuery('open', DARK, { server: true });
      return div([
        ifNode(
          'shown',
          function* () {
            return yield* open();
          },
          () => WindowSize(),
        ),
      ]);
    });
    const { temporal, browser, resize, recorded, waiting } = resizable(Page);
    resize(500);
    expect(waiting()).toBe(1);

    browser.setMedia(DARK, false);
    await vi.waitFor(() =>
      expect(browser.windowListenerCount('resize')).toBe(0),
    );
    expect(waiting()).toBe(0);
    await temporal.advanceBy(80);
    // The media change and the last size; the size was not recorded twice.
    expect(recorded().filter((width) => width !== undefined)).toEqual([
      400, 500,
    ]);
  });

  it('drops a waiting size when a replay starts', async () => {
    const { temporal, resize, captures, waiting } = resizable();
    resize(500);
    expect(waiting()).toBe(1);

    ɵsetCraftReplayMode(true);
    expect(waiting()).toBe(0);
    await temporal.advanceBy(80);
    expect(transports(captures)).toEqual([]);
  });

  it('records a channel without an interval at every change', async () => {
    const browser = createFakeBrowser({ media: { [DARK]: true } });
    const page = start(browser, App, [
      provideCraftTemporalRuntime(new VirtualCraftTemporalRuntime()),
    ]);
    browser.setMedia(DARK, false);
    browser.setMedia(DARK, true);

    expect(page.exportSession().match(/"matches":(true|false)/g)).toEqual([
      '"matches":true',
      '"matches":false',
      '"matches":true',
    ]);
  });
});
