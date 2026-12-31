// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftException } from './craft-exception';
import { CraftNotSettled } from './craft-settled';
import { CraftErrorHandler } from './host/craft-compat';
import { ɵinjectCraftGlobalError } from './craft-route-exceptions';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftService } from './craft-service';
import { craftUntilSettled } from './craft-until-settled';
import { craftUse } from './craft-use';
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
