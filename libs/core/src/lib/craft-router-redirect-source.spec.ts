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

  it('redirects when the source is read after an await', async () => {
    const { router } = setup(true, true);

    await router.navigateByUrl('/go');
    await after(100);

    expect(router.url).toBe('/a');
    expect(rejections).toEqual([]);
  });

  it('publishes the exception of a source read after an await', async () => {
    const { router, globalError } = setup(false, true);

    await router.navigateByUrl('/go');
    await after(100);

    expect(router.url).toBe('/go');
    expect(globalError()).toMatchObject({ _tag: 'NOT_FOUND' });
  });

  it('does not run a redirection again once it is superseded', async () => {
    const { router, runs } = setup(true, true);

    await router.navigateByUrl('/go');
    await after(5);
    await router.navigateByUrl('/home');
    const whenLeft = runs();
    await after(100);

    expect(router.url).toBe('/home');
    expect(runs()).toBe(whenLeft);
    expect(rejections).toEqual([]);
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

    expect(String(reported[0])).toContain('yield* craftUntilSettled(...)');
    expect(rejections).toEqual([]);
  });
});

describe('redirectTo starting the source it reads', () => {
  const reported: unknown[] = [];

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/home');
    reported.length = 0;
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
      return craftUse(CraftRouter());
    });
  };

  const api = () => {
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
    return { Api, posts: () => posts };
  };

  const pause = () =>
    craftUntilSettled(
      (function* () {
        return after(1);
      })(),
    );

  it('stops after one more run when it writes then awaits', async () => {
    const { Api, posts } = api();
    const router = start(function* () {
      yield* Api.consume.mutate('once');
      yield* pause();
      return (yield* Api.consume.settledValue()).to;
    });

    await router.navigateByUrl('/go');
    await after(250);

    expect(posts()).toBe(2);
    expect(router.url).toBe('/go');
    expect(reported).toHaveLength(1);
    expect(String(reported[0])).toContain('Move the write out');
  });

  it('stops when it writes without awaiting', async () => {
    const { Api, posts } = api();
    const router = start(function* () {
      yield* Api.consume.mutate('once');
      return (yield* Api.consume.settledValue()).to;
    });

    await router.navigateByUrl('/go');
    await after(250);

    // Without an `await`, each run already writes twice: its own write makes the
    // watch run it once more.
    expect(posts()).toBeLessThanOrEqual(4);
    expect(reported).toHaveLength(1);
  });

  it('counts again for a new navigation', async () => {
    const { Api, posts } = api();
    const router = start(function* () {
      yield* Api.consume.mutate('once');
      yield* pause();
      return (yield* Api.consume.settledValue()).to;
    });

    await router.navigateByUrl('/go');
    await after(150);
    await router.navigateByUrl('/home');
    await router.navigateByUrl('/go');
    await after(150);

    expect(posts()).toBe(4);
    expect(reported).toHaveLength(2);
  });

  const source = (name: string) => {
    const { Source } = craftService(
      { name: 'Source', providedIn: 'global' },
      function* () {
        yield* query('user', {
          params: () => name,
          loader: async () => {
            await after(20);
            return { name };
          },
        });
      },
    );
    return Source;
  };

  it('stops on a source created anew at each run', async () => {
    let loads = 0;
    const { Fresh } = craftService(
      { name: 'Fresh', providedIn: 'function' },
      function* () {
        yield* query('user', {
          params: () => '1',
          loader: async () => {
            loads++;
            await after(20);
            return { to: '/a' };
          },
        });
      },
    );
    const router = start(function* () {
      yield* pause();
      return (yield* Fresh.user.settledValue()).to;
    });

    await router.navigateByUrl('/go');
    await after(250);

    expect(loads).toBe(3);
    expect(reported).toHaveLength(1);
  });

  it('still redirects after two sources waited for one after the other', async () => {
    const First = source('first');
    const Second = source('second');
    const router = start(function* () {
      yield* pause();
      yield* First.user.settledValue();
      yield* Second.user.settledValue();
      return '/a';
    });

    await router.navigateByUrl('/go');
    await after(200);

    expect(router.url).toBe('/a');
    expect(reported).toEqual([]);
  });

  it('still redirects when a state changes while the source loads', async () => {
    const Source = source('first');
    const choice = craftSignal('/home');
    const router = start(function* () {
      const to = choice();
      yield* Source.user.settledValue();
      return to;
    });

    await router.navigateByUrl('/go');
    await after(5);
    choice.set('/a');
    await after(100);

    expect(router.url).toBe('/a');
    expect(reported).toEqual([]);
  });

  it('keeps the services of the route while it waits for them', async () => {
    let loads = 0;
    const { Profile, provideProfile } = craftService(
      { name: 'Profile', providedIn: 'toProvide' },
      function* () {
        yield* query('user', {
          params: () => '1',
          loader: async () => {
            loads++;
            await after(20);
            return { to: '/a' };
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
            providers: [provideProfile()],
            redirectTo: function* () {
              yield* pause();
              return (yield* Profile.user.settledValue()).to;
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
    await after(150);

    expect(router.url).toBe('/a');
    expect(loads).toBe(1);
  });
});
