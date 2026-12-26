// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftUse } from './craft-use';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { CraftTestBed } from './host/craft-test-bed';
import { ɵinjectCraftMatch } from './craft-router-tokens';

class Page {}

describe('asynchronous redirectTo in a loop', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/home');
  });
  afterEach(() => vi.restoreAllMocks());

  const setup = (routes: object[]) => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'home', component: Page },
          ...routes,
        ] as never),
      ],
    });
    // Reading the match is what starts the router, as an outlet does.
    return CraftTestBed.runInCraftContext(() => {
      ɵinjectCraftMatch();
      return craftUse(CraftRouter());
    });
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

  it('stops after 20 redirections and reports the addresses', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    // The hard stop keeps a failing run from looping for ever.
    const loop = (to: string) => async () => (++calls < 200 ? to : '/home');
    const router = setup([
      { path: 'a', redirectTo: loop('/b') },
      { path: 'b', redirectTo: loop('/a') },
    ]);

    await router.navigateByUrl('/a');
    await settled();

    // Each hop calls the function twice: once by the synchronous matcher,
    // which ignores the promise, once to await the address.
    expect(calls).toBe(21 * 2);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/20 redirections in a row.*\/a.*\/b/s),
      }),
    );
  });

  it('follows a chain of 20, and counts again on the next navigation', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = setup(
      Array.from({ length: 20 }, (_, step) => ({
        path: `s${step}`,
        redirectTo: async () => (step === 19 ? '/home' : `/s${step + 1}`),
      })),
    );

    for (let run = 0; run < 2; run++) {
      await router.navigateByUrl('/s0');
      await settled();
      expect(router.url).toBe('/home');
    }
    expect(reported).not.toHaveBeenCalled();
  });
});
