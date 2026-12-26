import { craftException } from './craft-exception';
import { ɵsetCraftReplayMode } from './craft-replay';
import { craftUse } from './craft-use';
import { provideCraftCrossTabChannel } from './cross-tab-scope';
import {
  createServerPlatform,
  provideCraftPlatform,
  type CraftPlatform,
} from './craft-platform';
import { createCraftChildInjector } from './host/craft-compat';
import { createCraftInjector } from './host/craft-injector';
import { insertQueryPipe } from './insert-typed-pipes';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { mutation } from './mutation';
import { query } from './query';

/** One bus for the whole "browser": a channel never receives its own messages. */
function fakeBus() {
  const channels = new Set<FakeChannel>();
  const sent: { channel: string; data: unknown }[] = [];
  class FakeChannel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor(readonly name: string) {
      channels.add(this);
    }
    postMessage(data: unknown) {
      sent.push({ channel: this.name, data });
      this.deliver(data);
    }
    deliver(data: unknown) {
      for (const other of channels) {
        if (other === this || other.name !== this.name) continue;
        queueMicrotask(() =>
          other.onmessage?.({ data: structuredClone(data) }),
        );
      }
    }
    close() {
      channels.delete(this);
    }
  }
  return { Channel: FakeChannel, channels, sent };
}

class FakeDocument extends EventTarget {
  visibilityState: 'visible' | 'hidden' = 'visible';
  querySelector() {
    return null;
  }
  show(state: 'visible' | 'hidden') {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

function openApp(
  bus: ReturnType<typeof fakeBus>,
  platformOverrides: Partial<CraftPlatform> = {},
  providers: readonly unknown[] = [],
) {
  const document = new FakeDocument();
  const platform = {
    ...createServerPlatform(),
    kind: 'browser',
    window: { BroadcastChannel: bus.Channel },
    document,
    listen: (target: EventTarget, event: string, handler: EventListener) => {
      target.addEventListener(event, handler);
      return () => target.removeEventListener(event, handler);
    },
    ...platformOverrides,
  } as unknown as CraftPlatform;
  const injector = createCraftChildInjector(
    [provideCraftPlatform(platform), ...providers] as never,
    createCraftInjector([]),
  );
  return { injector, document };
}

type App = ReturnType<typeof openApp>;

function animalsPage(
  app: { injector: App['injector'] },
  options: {
    crossTab?: boolean;
    ready?: () => true | undefined;
    result?: () => Promise<{ id: string }>;
  } = {},
) {
  const loads = vi.fn();
  const page = app.injector.run(() => {
    const addAnimal = craftUse(
      mutation('addAnimal', {
        method: (input: { name: string; owner: string }) => input,
        loader: async ({ params }) =>
          options.result
            ? await options.result()
            : { id: 'animal-42', ...params },
      }),
    );
    const source = {
      params: options.ready ?? (() => true as const),
      loader: async () => {
        loads();
        return { count: loads.mock.calls.length };
      },
    };
    const animals =
      options.crossTab === false
        ? craftUse(
            query(
              'animals',
              source,
              insertReactOnMutation(addAnimal, {
                reload: { onMutationResolved: true },
              }),
            ),
          )
        : craftUse(
            query(
              'animals',
              source,
              insertReactOnMutation(addAnimal, {
                reload: { onMutationResolved: true },
                crossTab: true,
              }),
            ),
          );
    return { addAnimal, animals };
  });
  return { ...page, loads };
}

const rex = { name: 'Rex', owner: 'secret-owner' };

/** Lets the lazy channel arrive, then every loader and grouping window run. */
async function settle() {
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(500);
}

describe('insertReactOnMutation crossTab', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reloads the query of another tab when the mutation resolves', async () => {
    const bus = fakeBus();
    const first = animalsPage(openApp(bus));
    const second = animalsPage(openApp(bus));
    await settle();
    expect(second.loads).toHaveBeenCalledTimes(1);

    first.addAnimal.mutate({ name: 'Rex', owner: 'secret-owner' });
    await settle();

    expect(second.loads).toHaveBeenCalledTimes(2);
  });

  async function twoTabs(bus = fakeBus()) {
    const firstApp = openApp(bus);
    const secondApp = openApp(bus);
    const first = animalsPage(firstApp);
    const second = animalsPage(secondApp);
    await settle();
    return { bus, firstApp, secondApp, first, second };
  }

  it('sends the mutation name and nothing else, once, and never sends it back', async () => {
    const { bus, first, second } = await twoTabs();

    first.addAnimal.mutate(rex);
    await settle();

    expect(bus.sent).toStrictEqual([
      {
        channel: 'craft-ts:cross-tab:/',
        data: { v: 1, mutation: 'addAnimal' },
      },
    ]);
    expect(JSON.stringify(bus.sent[0]?.data)).toBe(
      '{"v":1,"mutation":"addAnimal"}',
    );
    // The first tab reloaded from its own reaction, the second from the signal.
    expect(first.loads).toHaveBeenCalledTimes(2);
    expect(second.loads).toHaveBeenCalledTimes(2);
  });

  it('sends one signal for two queries reacting to the same mutation', async () => {
    const bus = fakeBus();
    const app = openApp(bus);
    app.injector.run(() => {
      const addAnimal = craftUse(
        mutation('addAnimal', {
          method: (name: string) => name,
          loader: async ({ params }) => params,
        }),
      );
      for (const name of ['animals', 'stats']) {
        craftUse(
          query(
            name,
            { params: () => true, loader: async () => ({ name }) },
            insertReactOnMutation(addAnimal, {
              reload: { onMutationResolved: true },
              crossTab: true,
            }),
          ),
        );
      }
      void settle().then(() => addAnimal.mutate('Rex'));
    });
    await settle();
    await settle();

    expect(bus.sent).toHaveLength(1);
  });

  it('groups a burst: two signals at most, one read in the other tab', async () => {
    const { bus, first, second } = await twoTabs();

    for (let index = 0; index < 4; index++) {
      first.addAnimal.mutate(rex);
      await vi.advanceTimersByTimeAsync(10);
    }
    await settle();

    expect(bus.sent).toHaveLength(2);
    expect(second.loads).toHaveBeenCalledTimes(2);
  });

  it('sends nothing for a refused mutation', async () => {
    const bus = fakeBus();
    const refused = craftException({ _tag: 'REFUSED' });
    const first = animalsPage(openApp(bus), {
      result: async () => refused as never,
    });
    const second = animalsPage(openApp(bus));
    await settle();

    first.addAnimal.mutate(rex);
    await settle();

    expect(bus.sent).toEqual([]);
    expect(second.loads).toHaveBeenCalledTimes(1);
  });

  it('ignores every other message without an error', async () => {
    const { bus, second } = await twoTabs();
    const intruder = new bus.Channel('craft-ts:cross-tab:/');

    for (const data of [
      undefined,
      null,
      0,
      'addAnimal',
      ['addAnimal'],
      {},
      { v: 2, mutation: 'addAnimal' },
      { v: '1', mutation: 'addAnimal' },
      { v: 1, mutation: 7 },
      { v: 1, mutation: 'removeAnimal' },
      { v: 1, mutation: '__proto__' },
      { v: 1, mutation: 'addAnimal', userId: 'u1' },
    ])
      intruder.postMessage(data);
    await settle();

    expect(second.loads).toHaveBeenCalledTimes(1);
  });

  it('makes a hidden tab wait, then read once', async () => {
    const { first, second, secondApp } = await twoTabs();
    secondApp.document.show('hidden');

    for (let index = 0; index < 3; index++) {
      first.addAnimal.mutate(rex);
      await settle();
    }
    expect(second.loads).toHaveBeenCalledTimes(1);

    secondApp.document.show('visible');
    await settle();
    expect(second.loads).toHaveBeenCalledTimes(2);

    secondApp.document.show('hidden');
    secondApp.document.show('visible');
    await settle();
    expect(second.loads).toHaveBeenCalledTimes(2);
  });

  it('does not load a query that never loaded', async () => {
    const bus = fakeBus();
    const first = animalsPage(openApp(bus));
    const second = animalsPage(openApp(bus), { ready: () => undefined });
    await settle();

    first.addAnimal.mutate(rex);
    await settle();

    expect(second.loads).not.toHaveBeenCalled();
  });

  it('reads again when the signal arrives during a load', async () => {
    const bus = fakeBus();
    const loads = vi.fn();
    const answers: ((value: { done: true }) => void)[] = [];
    const first = animalsPage(openApp(bus));
    openApp(bus).injector.run(() => {
      const addAnimal = craftUse(
        mutation('addAnimal', {
          method: (name: string) => name,
          loader: async ({ params }) => params,
        }),
      );
      craftUse(
        query(
          'animals',
          {
            params: () => true,
            loader: () => {
              loads();
              return new Promise<{ done: true }>((done) => answers.push(done));
            },
          },
          insertReactOnMutation(addAnimal, {
            reload: { onMutationResolved: true },
            crossTab: true,
          }),
        ),
      );
    });
    await settle();

    first.addAnimal.mutate(rex);
    await settle();

    // The pending read may predate the write: it is replaced.
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it('works through insertQueryPipe', async () => {
    const bus = fakeBus();
    const loads = vi.fn();
    const first = animalsPage(openApp(bus));
    openApp(bus).injector.run(() => {
      const addAnimal = craftUse(
        mutation('addAnimal', {
          method: (name: string) => name,
          loader: async ({ params }) => params,
        }),
      );
      craftUse(
        query(
          'animals',
          { params: () => true, loader: async () => ({ n: loads() }) },
          insertQueryPipe(
            insertReactOnMutation(addAnimal, {
              reload: { onMutationException: true },
            }),
            insertReactOnMutation(addAnimal, {
              reload: { onMutationResolved: true },
              crossTab: true,
            }),
          ),
        ),
      );
    });
    await settle();

    first.addAnimal.mutate(rex);
    await settle();

    expect(loads).toHaveBeenCalledTimes(2);
  });

  it('opens no channel without crossTab', async () => {
    const bus = fakeBus();
    const page = animalsPage(openApp(bus), { crossTab: false });
    await settle();
    page.addAnimal.mutate(rex);
    await settle();

    expect(bus.channels.size).toBe(0);
  });

  it('neither opens nor sends on the server', async () => {
    const bus = fakeBus();
    const page = animalsPage(openApp(bus, { kind: 'server' }));
    await settle();
    page.addAnimal.mutate(rex);
    await settle();

    expect(bus.channels.size).toBe(0);
    expect(bus.sent).toEqual([]);
  });

  it.each([
    ['is missing', {}],
    [
      'is blocked',
      {
        BroadcastChannel: class {
          constructor() {
            throw new DOMException('blocked', 'SecurityError');
          }
        },
      },
    ],
    [
      'fails to send',
      {
        BroadcastChannel: class {
          postMessage() {
            throw new DOMException('closed', 'InvalidStateError');
          }
          close() {
            return undefined;
          }
        },
      },
    ],
  ])('keeps the tab working when BroadcastChannel %s', async (_, window) => {
    const page = animalsPage(
      openApp(fakeBus(), { window: window as unknown as Window }),
    );
    await settle();
    page.addAnimal.mutate(rex);
    await settle();

    expect(page.loads).toHaveBeenCalledTimes(2);
  });

  it('neither sends nor reloads while a recorded session is replayed', async () => {
    const { bus, first, second } = await twoTabs();
    ɵsetCraftReplayMode(true);
    try {
      first.addAnimal.mutate(rex);
      new bus.Channel('craft-ts:cross-tab:/').postMessage({
        v: 1,
        mutation: 'addAnimal',
      });
      await settle();
    } finally {
      ɵsetCraftReplayMode(false);
    }

    expect(bus.sent.map(({ data }) => data)).toEqual([
      // The intruder above, not the application.
      { v: 1, mutation: 'addAnimal' },
    ]);
    expect(second.loads).toHaveBeenCalledTimes(1);
  });

  it('holds one channel per application and closes it with the application', async () => {
    const bus = fakeBus();
    const app = openApp(bus);
    animalsPage({ injector: app.injector.createChild([]) });
    animalsPage({ injector: app.injector.createChild([]) });
    await settle();
    expect(bus.channels.size).toBe(1);

    app.injector.destroy();
    expect(bus.channels.size).toBe(0);
  });

  it('forgets a destroyed query and keeps the channel of the application', async () => {
    const bus = fakeBus();
    const first = animalsPage(openApp(bus));
    const secondApp = openApp(bus);
    const view = secondApp.injector.createChild([]);
    const second = animalsPage({ injector: view });
    await settle();

    view.destroy();
    first.addAnimal.mutate(rex);
    await settle();

    expect(second.loads).toHaveBeenCalledTimes(1);
    expect(bus.channels.size).toBe(2);
  });

  it('names the channel after the base path, or as the application says', async () => {
    const bus = fakeBus();
    const based = openApp(bus);
    based.document.querySelector = (() => ({
      getAttribute: () => '/shop/',
    })) as never;
    animalsPage(based);
    animalsPage(openApp(bus, {}, [provideCraftCrossTabChannel('back-office')]));
    await settle();

    expect([...bus.channels].map(({ name }) => name).sort()).toEqual([
      'back-office',
      'craft-ts:cross-tab:/shop/',
    ]);
  });

  it('runs without a provided platform only where there is a document', async () => {
    const bus = fakeBus();
    vi.stubGlobal('BroadcastChannel', bus.Channel);
    const bare = () => createCraftChildInjector([], createCraftInjector([]));
    try {
      vi.stubGlobal('document', undefined);
      animalsPage({ injector: bare() });
      await settle();
      expect(bus.channels.size).toBe(0);

      vi.stubGlobal('document', new FakeDocument());
      animalsPage({ injector: bare() });
      await settle();
      expect(bus.channels.size).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
