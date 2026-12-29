// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  craftRoutes,
  craftService,
  mutation,
  provideCraftRouter,
  query,
  settled,
  craftComputed,
  state,
  type EmptyComponentDependencies,
} from '@craft-ts/core';
import { asyncSlot, craftStyles } from '@craft-ts/style';
import {
  asyncStateNode,
  craftComponent,
  CraftRouterOutlet,
  div,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  span,
  type CraftComponent,
} from '@craft-ts/component';
import { provideCraftDebugSessionCapture } from './send-context-to-ai';
import {
  provideSendContextEventSource,
  ɵinjectSendContextSession,
  type SendContextSession,
} from './send-context-session';

const SOCKET_URL = 'ws://localhost:4999/sessions/ws';
const slot = craftStyles('ssrCaptureSpec', {
  shift: [asyncSlot.shift('fixture: this spec is not about layout')],
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The server runs one process: what a request leaves behind stays there. */
function observeProcess() {
  const sockets: string[] = [];
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor(url: string) {
        sockets.push(url);
      }
    },
  );
  const native = {
    fetch: globalThis.fetch,
    WebSocket: globalThis.WebSocket,
  };
  return {
    sockets,
    /** Call during a render too: a destroyed session puts the globals back. */
    expectUntouched() {
      expect(globalThis.fetch).toBe(native.fetch);
      expect(globalThis.WebSocket).toBe(native.WebSocket);
      expect(sockets).toEqual([]);
    },
  };
}

const variants = [
  ['without a WebSocket', {}],
  [
    'with a WebSocket and every opt-in',
    {
      webSocketUrl: SOCKET_URL,
      captureBrowserStorage: true,
      captureReplayArguments: true,
      captureReplaySnapshots: { appVersion: '1' },
    },
  ],
] as const;

function configFor(
  component: CraftComponent<any, EmptyComponentDependencies>,
  capture: ReturnType<typeof provideCraftDebugSessionCapture>,
) {
  return {
    providers: [provideCraftRootComponent(component), ...capture],
  };
}

describe.each(variants)('debug capture on a server, %s', (_name, options) => {
  it('renders a mutation, with a session that records nothing', async () => {
    const page = observeProcess();
    let session: SendContextSession | null = null;
    let saved = '';
    const { SsrCaptureSave } = craftService(
      { name: 'SsrCaptureSave', providedIn: 'global' },
      function* () {
        const save = yield* mutation('save', {
          method: (value: string) => value,
          loader: async ({ params }) => (saved = params),
        });
        save.mutate('server value');
      },
    );
    const App = craftComponent('SsrCaptureMutation', function* () {
      yield* SsrCaptureSave();
      page.expectUntouched();
      session = ɵinjectSendContextSession();
      return div(['saved']);
    });

    const { rootHtml } = await renderCraft({
      config: configFor(App, provideCraftDebugSessionCapture(options)),
    });

    expect(rootHtml).toContain('saved');
    await vi.waitFor(() => expect(saved).toBe('server value'));
    expect(session).not.toBeNull();
    expect(session!.activeClip).toBeUndefined();
    page.expectUntouched();
  });

  it('renders a query', async () => {
    const page = observeProcess();
    const { SsrCaptureUser } = craftService(
      { name: 'SsrCaptureUser', providedIn: 'global' },
      function* () {
        const user = yield* query('user', {
          params: () => true as const,
          loader: async () => 'Ana',
        });
        yield* craftComputed('name', function* () {
          return yield* settled(user);
        });
      },
    );
    const App = craftComponent('SsrCaptureQuery', function* () {
      const { name, user } = yield* SsrCaptureUser();
      return div([
        div(
          { class: slot.shift },
          asyncStateNode(user, { loading: () => span('loading') }),
        ),
        div([
          span(function* () {
            return String(yield* name());
          }),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]);
    });

    const { rootHtml } = await renderCraft({
      config: configFor(App, provideCraftDebugSessionCapture(options)),
    });

    expect(rootHtml).toContain('Ana');
    page.expectUntouched();
  });

  it('renders a routed page', async () => {
    const page = observeProcess();
    const Home = craftComponent('SsrCaptureHome', function* () {
      const title = yield* state('title', 'home page');
      return div([
        span(function* () {
          return yield* title();
        }),
      ]);
    });
    const App = craftComponent('SsrCaptureRouter', () =>
      div([CraftRouterOutlet()]),
    );
    const { ssrCaptureRoutes } = craftRoutes('ssrCapture', [
      { path: 'home', component: Home },
    ]);

    const { rootHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(ssrCaptureRoutes.toRoutes()),
          ...provideCraftDebugSessionCapture(options),
        ],
      },
      url: '/home',
    });

    expect(rootHtml).toContain('home page');
    page.expectUntouched();
  });

  it('keeps two concurrent requests apart and leaves nothing running', async () => {
    vi.useFakeTimers();
    const page = observeProcess();
    const sessions: SendContextSession[] = [];
    const releases: Array<() => void> = [];
    const { SsrCaptureVisitor } = craftService(
      { name: 'SsrCaptureVisitor', providedIn: 'global' },
      function* () {
        const request = releases.length + 1;
        const visitor = yield* query('visitor', {
          params: () => true as const,
          loader: () =>
            new Promise<string>((resolve) => {
              releases.push(() => resolve(`visitor ${request}`));
            }),
        });
        yield* craftComputed('name', function* () {
          return yield* settled(visitor);
        });
      },
    );
    const App = craftComponent('SsrCaptureConcurrent', function* () {
      const { name, visitor } = yield* SsrCaptureVisitor();
      sessions.push(ɵinjectSendContextSession()!);
      page.expectUntouched();
      return div([
        div(
          { class: slot.shift },
          asyncStateNode(visitor, { loading: () => span('loading') }),
        ),
        div([
          span(function* () {
            return String(yield* name());
          }),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]);
    });
    // One configuration for the process, as a server has.
    const config = configFor(App, provideCraftDebugSessionCapture(options));

    const first = renderCraft({ config });
    const second = renderCraft({ config });
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]!();
    await second;
    releases[0]!();
    await first;

    expect(new Set(sessions).size).toBe(2);
    for (const session of sessions) expect(session.events).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    page.expectUntouched();
  });
});

describe('a session that cannot be built', () => {
  it('reports why, instead of passing for a missing provider', async () => {
    const released = vi.fn();
    const App = craftComponent('SsrCaptureBroken', function* () {
      ɵinjectSendContextSession();
      return div(['unreachable']);
    });

    await expect(
      renderCraft({
        config: configFor(App, [
          ...provideCraftDebugSessionCapture(),
          provideSendContextEventSource(() => released),
          provideSendContextEventSource(() => {
            throw new Error('broken capture');
          }),
        ] as ReturnType<typeof provideCraftDebugSessionCapture>),
      }),
    ).rejects.toMatchObject({
      message: 'SendContextSession could not be created.',
      cause: { message: 'broken capture' },
    });
    // What was installed before the failure came off again.
    expect(released).toHaveBeenCalled();
  });

  it('is still null where nobody provided it', async () => {
    let session: SendContextSession | null | undefined;
    const App = craftComponent('SsrCaptureAbsent', function* () {
      session = ɵinjectSendContextSession();
      return div(['ok']);
    });

    await renderCraft({ config: configFor(App, []) });

    expect(session).toBeNull();
  });
});
