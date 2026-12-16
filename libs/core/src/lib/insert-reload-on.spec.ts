// @vitest-environment jsdom
import { craftPipe } from './craft-pipe';
import { craftUse } from './craft-use';
import {
  createBrowserPlatform,
  createServerPlatform,
  provideCraftPlatform,
} from './craft-platform';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import {
  insertReloadOn,
  insertReloadOnReconnect,
  insertReloadOnVisible,
} from './insert-reload-on';
import { insertQueryPipe } from './insert-typed-pipes';
import { insertQueryCache } from './insert-query-cache';
import { insertReloadOnFocus } from './insert-reload-on-focus';
import { query } from './query';
import { source$ } from './source$';

const online = () => window.dispatchEvent(new Event('online'));
const visibilityChange = () =>
  document.dispatchEvent(new Event('visibilitychange'));
const flush = () => vi.advanceTimersByTimeAsync(0);

function setNavigatorOnLine(value: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);
}
function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => value,
  });
}

function setup(...insertions: any[]) {
  const loader = vi.fn(async () => ({ n: 1 }));
  const q = craftUse(
    (query as any)('policy', { params: () => 'x', loader }, ...insertions),
  );
  return { loader, q };
}

describe('reload policies', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
    setNavigatorOnLine(true);
    setVisibility('visible');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (document as any).visibilityState;
    CraftTestBed.resetTestingModule();
  });

  describe('insertReloadOnReconnect', () => {
    it('reloads when the connection comes back', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnReconnect);
        await flush();
        online();
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('reloads when the application was opened already offline', () =>
      CraftTestBed.runInCraftContext(async () => {
        setNavigatorOnLine(false);
        const { loader } = setup(insertReloadOnReconnect);
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
        // No `offline` event ever happened: the state alone says it is back.
        setNavigatorOnLine(true);
        online();
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('does nothing when the event arrives but the state is still offline', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnReconnect);
        await flush();
        setNavigatorOnLine(false);
        online();
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
      }));

    it('ignores visibility changes: a hidden tab is not a lost network', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnReconnect);
        await flush();
        visibilityChange();
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
      }));

    it('stops listening when the injector is destroyed', async () => {
      const { loader } = CraftTestBed.runInCraftContext(() =>
        setup(insertReloadOnReconnect),
      );
      await flush();
      CraftTestBed.resetTestingModule();
      online();
      await flush();
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it('is a no-op on the server platform', async () => {
      await CraftTestBed.configureTestingModule({
        providers: [provideCraftPlatform(createServerPlatform())],
      }).compileComponents();
      await CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnReconnect);
        await flush();
        const before = loader.mock.calls.length;
        online();
        await flush();
        expect(loader).toHaveBeenCalledTimes(before);
      });
    });
  });

  describe('insertReloadOnVisible', () => {
    it('reloads when the tab becomes visible', () =>
      CraftTestBed.runInCraftContext(async () => {
        setVisibility('hidden');
        const { loader } = setup(insertReloadOnVisible);
        await flush();
        setVisibility('visible');
        visibilityChange();
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('does not reload when the tab becomes hidden', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnVisible);
        await flush();
        setVisibility('hidden');
        visibilityChange();
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
      }));

    it('reloads when the application was opened in a tab already hidden', () =>
      CraftTestBed.runInCraftContext(async () => {
        setVisibility('hidden');
        const { loader } = setup(insertReloadOnVisible);
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
        // The tab was never visible while mounted: only the state tells.
        setVisibility('visible');
        visibilityChange();
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('ignores the network: a lost connection is not a hidden tab', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnVisible);
        await flush();
        online();
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
      }));

    it('stops listening when the injector is destroyed', async () => {
      const { loader } = CraftTestBed.runInCraftContext(() =>
        setup(insertReloadOnVisible),
      );
      await flush();
      CraftTestBed.resetTestingModule();
      visibilityChange();
      await flush();
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it('is a no-op on the server platform', async () => {
      await CraftTestBed.configureTestingModule({
        providers: [provideCraftPlatform(createServerPlatform())],
      }).compileComponents();
      await CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnVisible);
        await flush();
        const before = loader.mock.calls.length;
        visibilityChange();
        await flush();
        expect(loader).toHaveBeenCalledTimes(before);
      });
    });

    it('listens on the document of the provided platform', async () => {
      await CraftTestBed.configureTestingModule({
        providers: [provideCraftPlatform(createBrowserPlatform(window))],
      }).compileComponents();
      await CraftTestBed.runInCraftContext(async () => {
        const { loader } = setup(insertReloadOnVisible);
        await flush();
        visibilityChange();
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('insertReloadOn', () => {
    it('reloads each time the source emits', () =>
      CraftTestBed.runInCraftContext(async () => {
        const trigger$ = source$('trigger');
        const { loader } = setup(insertReloadOn(trigger$));
        await flush();
        trigger$.emit();
        await flush();
        trigger$.emit();
        await flush();
        expect(loader).toHaveBeenCalledTimes(3);
      }));

    it('does not reload while the source stays silent', () =>
      CraftTestBed.runInCraftContext(async () => {
        const trigger$ = source$('trigger');
        const { loader } = setup(insertReloadOn(trigger$));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(loader).toHaveBeenCalledTimes(1);
      }));

    it('stops reacting when the injector is destroyed', async () => {
      const trigger$ = CraftTestBed.runInCraftContext(() => source$('trigger'));
      const { loader } = CraftTestBed.runInCraftContext(() =>
        setup(insertReloadOn(trigger$)),
      );
      await flush();
      CraftTestBed.resetTestingModule();
      trigger$.emit();
      await flush();
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it('is a no-op on the server platform', async () => {
      await CraftTestBed.configureTestingModule({
        providers: [provideCraftPlatform(createServerPlatform())],
      }).compileComponents();
      await CraftTestBed.runInCraftContext(async () => {
        const trigger$ = source$('trigger');
        const { loader } = setup(insertReloadOn(trigger$));
        await flush();
        const before = loader.mock.calls.length;
        trigger$.emit();
        await flush();
        expect(loader).toHaveBeenCalledTimes(before);
      });
    });
  });

  describe('query with an identifier (no private reload)', () => {
    it('reloads the entry the params select', () =>
      CraftTestBed.runInCraftContext(async () => {
        const id = signal('a');
        const loader = vi.fn(async ({ params }: { params: string }) => ({
          v: params,
        }));
        craftUse(
          query(
            'indexed',
            { params: () => id(), identifier: (p: string) => p, loader },
            insertReloadOnVisible,
          ),
        );
        await flush();
        id.set('b');
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
        visibilityChange();
        await flush();
        expect(loader).toHaveBeenCalledTimes(3);
        expect(loader).toHaveBeenLastCalledWith(
          expect.objectContaining({ params: 'b' }),
        );
      }));
  });

  describe('staleTime', () => {
    const focus = () => window.dispatchEvent(new Event('focus'));
    const policies = {
      focus: { insertion: insertReloadOnFocus, fire: focus },
      reconnect: { insertion: insertReloadOnReconnect, fire: online },
      visible: { insertion: insertReloadOnVisible, fire: visibilityChange },
    };

    describe.each(Object.entries(policies))('%s', (_name, policy) => {
      it('does nothing while the data is fresh', () =>
        CraftTestBed.runInCraftContext(async () => {
          const { loader } = setup(
            insertQueryCache({ staleTime: 1000 }),
            policy.insertion,
          );
          await flush();
          await vi.advanceTimersByTimeAsync(500);
          policy.fire();
          await flush();
          expect(loader).toHaveBeenCalledTimes(1);
        }));

      it('reloads once the staleTime has elapsed', () =>
        CraftTestBed.runInCraftContext(async () => {
          const { loader } = setup(
            insertQueryCache({ staleTime: 1000 }),
            policy.insertion,
          );
          await flush();
          await vi.advanceTimersByTimeAsync(1500);
          policy.fire();
          await flush();
          expect(loader).toHaveBeenCalledTimes(2);
        }));

      it('restarts the freshness window after the reload', () =>
        CraftTestBed.runInCraftContext(async () => {
          const { loader } = setup(
            insertQueryCache({ staleTime: 1000 }),
            policy.insertion,
          );
          await flush();
          await vi.advanceTimersByTimeAsync(1500);
          policy.fire();
          await flush();
          policy.fire();
          await flush();
          expect(loader).toHaveBeenCalledTimes(2);
        }));

      it('reloads when insertQueryCache declares no staleTime', () =>
        CraftTestBed.runInCraftContext(async () => {
          const { loader } = setup(insertQueryCache(), policy.insertion);
          await flush();
          await vi.advanceTimersByTimeAsync(3_600_000);
          policy.fire();
          await flush();
          expect(loader).toHaveBeenCalledTimes(2);
        }));

      it('reloads without insertQueryCache, as before', () =>
        CraftTestBed.runInCraftContext(async () => {
          const { loader } = setup(policy.insertion);
          await flush();
          policy.fire();
          await flush();
          expect(loader).toHaveBeenCalledTimes(2);
        }));
    });

    it('insertReloadOn also waits for the data to be stale', () =>
      CraftTestBed.runInCraftContext(async () => {
        const trigger$ = source$('trigger');
        const { loader } = setup(
          insertQueryCache({ staleTime: 1000 }),
          insertReloadOn(trigger$),
        );
        await flush();
        trigger$.emit();
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1500);
        trigger$.emit();
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('an application opened offline, whose first load failed, reloads on reconnect', () =>
      CraftTestBed.runInCraftContext(async () => {
        setNavigatorOnLine(false);
        const loader = vi
          .fn()
          .mockRejectedValueOnce(new Error('offline'))
          .mockResolvedValue({ n: 1 });
        craftUse(
          query(
            'offline-open',
            { params: () => 'x', loader },
            insertQueryPipe(
              insertQueryCache({ staleTime: 60_000 }),
              insertReloadOnReconnect,
            ),
          ),
        );
        await flush();
        expect(loader).toHaveBeenCalledTimes(1);
        // Nothing was ever loaded, so nothing is fresh: the state decides.
        setNavigatorOnLine(true);
        online();
        await flush();
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    describe('query with an identifier', () => {
      const setupIndexed = (staleTime: number) => {
        const id = signal('a');
        const loader = vi.fn(async ({ params }: { params: string }) => ({
          v: params,
        }));
        craftUse(
          query(
            'indexed-stale',
            { params: () => id(), identifier: (p: string) => p, loader },
            // `insertQueryPipe` does not type an indexed query yet: `craftPipe`.
            function* (context: any) {
              yield* craftPipe(
                context,
                insertQueryCache({ staleTime }),
                insertReloadOnVisible as (context: any) => Generator,
              );
            },
          ),
        );
        return { id, loader };
      };

      it('looks at the freshness of the selected entry only', () =>
        CraftTestBed.runInCraftContext(async () => {
          const { id, loader } = setupIndexed(1000);
          await flush();
          await vi.advanceTimersByTimeAsync(1500);
          id.set('b'); // `a` is stale, `b` is loaded now
          await flush();
          visibilityChange();
          await flush();
          expect(loader).toHaveBeenCalledTimes(2);
        }));

      it('reloads the selected entry once it is stale', () =>
        CraftTestBed.runInCraftContext(async () => {
          const { loader } = setupIndexed(1000);
          await flush();
          await vi.advanceTimersByTimeAsync(1500);
          visibilityChange();
          await flush();
          expect(loader).toHaveBeenCalledTimes(2);
        }));
    });
  });

  describe('order of insertQueryCache', () => {
    const loader = async () => ({ n: 1 });
    const policies = {
      focus: insertReloadOnFocus,
      visible: insertReloadOnVisible,
    };

    // Types only: the declarations are built, never run.
    it('refuses a staleTime cache declared after a policy', () => {
      const declarations = () => [
        query('focus', { params: () => 'x', loader }, function* (context) {
          yield* craftPipe(
            context,
            insertReloadOnFocus,
            // @ts-expect-error A policy only sees the insertions before it: the cache must come first.
            insertQueryCache({ staleTime: 1000 }),
          );
        }),
        query('reconnect', { params: () => 'x', loader }, function* (context) {
          yield* craftPipe(
            context,
            insertReloadOnReconnect,
            // @ts-expect-error A policy only sees the insertions before it: the cache must come first.
            insertQueryCache({ staleTime: 1000 }),
          );
        }),
        query('visible', { params: () => 'x', loader }, function* (context) {
          yield* craftPipe(
            context,
            insertReloadOnVisible,
            // @ts-expect-error A policy only sees the insertions before it: the cache must come first.
            insertQueryCache({ staleTime: 1000 }),
          );
        }),
        query('source', { params: () => 'x', loader }, function* (context) {
          yield* craftPipe(
            context,
            insertReloadOn(source$('order')),
            // @ts-expect-error A policy only sees the insertions before it: the cache must come first.
            insertQueryCache({ staleTime: 1000 }),
          );
        }),
        query(
          'in-between',
          { params: () => 'x', loader },
          insertQueryPipe(
            policies.focus,
            insertQueryCache({}),
            // @ts-expect-error Still after a policy, whatever sits in between.
            insertQueryCache({ staleTime: 1000 }),
          ),
        ),
        query(
          'pipe',
          { params: () => 'x', loader },
          insertQueryPipe(
            // @ts-expect-error Same refusal through a two-member pipe, reported on the first member.
            policies.focus,
            insertQueryCache({ staleTime: 1000 }),
          ),
        ),
      ];
      expect(declarations).toBeTypeOf('function');
    });

    it('accepts the cache before the policies, and a cache without staleTime anywhere', () => {
      const declarations = () => [
        query(
          'ordered',
          { params: () => 'x', loader },
          insertQueryPipe(
            insertQueryCache({ staleTime: 1000 }),
            policies.focus,
            policies.visible,
          ),
        ),
        query(
          'no-stale-time',
          { params: () => 'x', loader },
          insertQueryPipe(policies.focus, insertQueryCache({})),
        ),
      ];
      expect(declarations).toBeTypeOf('function');
    });
  });
});
