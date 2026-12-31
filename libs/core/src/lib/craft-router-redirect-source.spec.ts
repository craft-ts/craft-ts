// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftException } from './craft-exception';
import { ɵinjectCraftGlobalError } from './craft-route-exceptions';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftService } from './craft-service';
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

  const setup = (found: boolean) => {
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
  });
});
