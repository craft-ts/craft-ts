// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftException } from './craft-exception';
import { CraftNotSettled } from './craft-settled';
import { CraftErrorHandler } from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { ɵinjectCraftGlobalError } from './craft-route-exceptions';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftService } from './craft-service';
import { craftUntilSettled } from './craft-until-settled';
import { craftUse } from './craft-use';
import { mutation } from './mutation';
import { CraftTestBed } from './host/craft-test-bed';
import { query } from './query';

class Page {}

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('redirectTo reading a source', () => {
  const rejections: unknown[] = [];
  const record = (reason: unknown) => rejections.push(reason);

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/home');
    rejections.length = 0;
    process.on('unhandledRejection', record);
  });
  afterEach(() => {
    process.off('unhandledRejection', record);
    vi.restoreAllMocks();
  });

  const setup = (found: boolean, awaited = false) => {
    let runs = 0;
    const { Profile } = craftService(
      { name: 'Profile', providedIn: 'global' },
      function* () {
        yield* query('user', {
          params: () => '1',
          loader: async () => {
            await after(20);
            return found
              ? { name: 'Ada' }
              : craftException({ _tag: 'NOT_FOUND' });
          },
        });
      },
    );
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'home', component: Page },
          { path: 'a', component: Page },
          {
            path: 'go',
            redirectTo: function* () {
              runs++;
              if (awaited) {
                yield* craftUntilSettled(
                  (function* () {
                    return after(1);
                  })(),
                );
              }
              const user = yield* Profile.user.settledValue();
              return user.name === 'Ada' ? '/a' : '/home';
            },
          },
        ] as never),
      ],
    });
    return CraftTestBed.runInCraftContext(() => {
      ɵinjectCraftMatch();
      return {
        router: craftUse(CraftRouter()),
        globalError: ɵinjectCraftGlobalError(),
        runs: () => runs,
      };
    });
  };

  it('waits for a source still loading without an unhandled rejection', async () => {
    const { router } = setup(true);

    await router.navigateByUrl('/go');
    await after(100);

    expect(router.url).toBe('/a');
    expect(rejections).toEqual([]);
  });

  it('publishes the exception of the source as the global error', async () => {
    const { router, globalError } = setup(false);

    await router.navigateByUrl('/go');
    await after(100);

    expect(router.url).toBe('/go');
    expect(globalError()).toMatchObject({ _tag: 'NOT_FOUND' });
    await router.navigateByUrl('/home');
    await after(10);
    expect(globalError()).toMatchObject({ _tag: 'NOT_FOUND' });
  });

  it('says what to do when nothing can tell when the source is ready', async () => {
    const reported: unknown[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        {
          provide: CraftErrorHandler,
          useValue: { handleError: (error: unknown) => reported.push(error) },
        },
        provideCraftRouter([
          { path: 'home', component: Page },
          {
            path: 'go',
            redirectTo: function* () {
              yield* craftUntilSettled(
                (function* () {
                  return after(1);
                })(),
              );
              throw new CraftNotSettled('userById', 'idle');
            },
          },
        ] as never),
      ],
    });
    const router = CraftTestBed.runInCraftContext(() => {
      ɵinjectCraftMatch();
      return craftUse(CraftRouter());
    });

    await router.navigateByUrl('/go');
    await after(50);

    expect(reported).toHaveLength(1);
    expect(String(reported[0])).toContain('"userById"');
    expect(String(reported[0])).toContain('yield* craftUntilSettled(...)');
    expect(rejections).toEqual([]);
  });
});

describe('redirectTo suspended on a source', () => {
  const reported: unknown[] = [];
  const rejections: unknown[] = [];
  const record = (reason: unknown) => rejections.push(reason);

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/home');
    reported.length = 0;
    rejections.length = 0;
    process.on('unhandledRejection', record);
  });
  afterEach(() => {
    process.off('unhandledRejection', record);
  });

  const start = (redirectTo: () => unknown) => {
    CraftTestBed.configureTestingModule({
      providers: [
        {
          provide: CraftErrorHandler,
          useValue: { handleError: (error: unknown) => reported.push(error) },
        },
        provideCraftRouter([
          { path: 'home', component: Page },
          { path: 'a', component: Page },
          { path: 'go', redirectTo },
        ] as never),
      ],
    });
    return CraftTestBed.runInCraftContext(() => {
      ɵinjectCraftMatch();
      return {
        router: craftUse(CraftRouter()),
        globalError: ɵinjectCraftGlobalError(),
      };
    });
  };

  const pause = () =>
    craftUntilSettled(
      (function* () {
        return after(1);
      })(),
    );

  const source = (found = true) => {
    let loads = 0;
    const { Source } = craftService(
      { name: 'Source', providedIn: 'global' },
      function* () {
        yield* query('current', {
          params: () => '1',
          loader: async () => {
            loads++;
            await after(20);
            return found ? { to: '/a' } : craftException({ _tag: 'NOT_FOUND' });
          },
        });
      },
    );
    return { Source, loads: () => loads };
  };

  it('redirects through three sources that bear the same name', async () => {
    const { Source: First } = source();
    const { Source: Second } = source();
    const { Source: Third } = source();
    const { router } = start(function* () {
      yield* First.current.settledValue();
      yield* Second.current.settledValue();
      yield* Third.current.settledValue();
      return '/a';
    });

    await router.navigateByUrl('/go');
    await after(200);

    expect(router.url).toBe('/a');
    expect(reported).toEqual([]);
    expect(rejections).toEqual([]);
  });

  it('writes once, and says so, when the read follows an await', async () => {
    let posts = 0;
    const { Api } = craftService(
      { name: 'Api', providedIn: 'global' },
      function* () {
        yield* mutation('consume', {
          method: (token: string) => token,
          loader: async () => {
            posts++;
            await after(20);
            return { to: '/a' };
          },
        });
      },
    );
    const { router } = start(function* () {
      yield* Api.consume.mutate('once');
      yield* pause();
      return (yield* Api.consume.settledValue()).to;
    });

    await router.navigateByUrl('/go');
    await after(200);

    expect(posts).toBe(1);
    expect(router.url).toBe('/go');
    expect(reported).toHaveLength(1);
    expect(String(reported[0])).toContain('redirectTo of "/go"');
    expect(String(reported[0])).toContain('"consume"');
    expect(String(reported[0])).toContain('yield* craftUntilSettled(...)');
    expect(rejections).toEqual([]);
  });

  it('says nothing about a navigation that was superseded', async () => {
    const { Source } = source();
    const { router } = start(function* () {
      yield* pause();
      return (yield* Source.current.settledValue()).to;
    });

    await router.navigateByUrl('/go');
    await router.navigateByUrl('/home');
    await after(100);

    expect(router.url).toBe('/home');
    expect(reported).toEqual([]);
    expect(rejections).toEqual([]);
  });

  it('redirects once the source is waited for, as the message advises', async () => {
    const { Source, loads } = source();
    const { router } = start(function* () {
      yield* pause();
      return (yield* craftUntilSettled(yield* Source.current())).to;
    });

    await router.navigateByUrl('/go');
    await after(150);

    expect(router.url).toBe('/a');
    expect(loads()).toBe(1);
    expect(reported).toEqual([]);
  });

  it('publishes the exception of a source waited for after an await', async () => {
    const { Source } = source(false);
    const { router, globalError } = start(function* () {
      yield* pause();
      return (yield* craftUntilSettled(yield* Source.current())).to;
    });

    await router.navigateByUrl('/go');
    await after(150);

    expect(router.url).toBe('/go');
    expect(globalError()).toMatchObject({ _tag: 'NOT_FOUND' });
  });

  // The type of `redirectTo` allows an async function. Route matching calls it
  // too and drops its promise, so these two cannot assert on rejections.
  it('says nothing when an async function reads before its first await', async () => {
    const to = craftSignal<string | undefined>(undefined);
    const { router } = start(async () => {
      const value = to();
      if (!value) throw new CraftNotSettled('current', 'loading');
      return value;
    });

    await router.navigateByUrl('/go');
    await after(10);
    to.set('/a');
    await after(50);

    expect(router.url).toBe('/a');
    expect(reported).toEqual([]);
  });

  it('says so when an async function reads after an await', async () => {
    const { router } = start(async () => {
      await after(1);
      throw new CraftNotSettled('current', 'loading');
    });

    await router.navigateByUrl('/go');
    await after(50);

    expect(String(reported[0])).toContain('after an await');
    expect(reported).toHaveLength(1);
  });
});
