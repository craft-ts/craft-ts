/** The router watches the address for as long as its application lives, no longer. */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';

class Page {}

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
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

const start = () => {
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter([
        { path: 'home', component: Page },
        { path: 'a', component: Page },
        { path: 'go', redirectTo: '/a' },
      ] as never),
    ],
  });
  return CraftTestBed.runInCraftContext(() => {
    ɵinjectCraftMatch();
    return craftUse(CraftRouter());
  });
};

describe('the route watch of a destroyed application', () => {
  it.each(['first', 'second'])(
    'two tests in a row with a redirection (%s)',
    async () => {
      const router = start();
      await router.navigateByUrl('/go');
      await after(20);
      expect(router.url).toBe('/a');
      expect(rejections).toEqual([]);
    },
  );

  it('does not wake on a write once the application is destroyed', async () => {
    window.history.replaceState(null, '', '/go');
    const router = start();
    await after(20);
    CraftTestBed.resetTestingModule();

    const next = start();
    await next.navigateByUrl('/go');
    await after(20);

    expect(next.url).toBe('/a');
    expect(router).toBeDefined();
    expect(rejections).toEqual([]);
  });

  it('leaves the address alone once the application is destroyed', async () => {
    let answer = (_: string) => {};
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'home', component: Page },
          {
            path: 'go',
            redirectTo: () =>
              new Promise<string>((resolve) => (answer = resolve)),
          },
        ] as never),
      ],
    });
    const router = CraftTestBed.runInCraftContext(() => {
      ɵinjectCraftMatch();
      return craftUse(CraftRouter());
    });
    void router.navigateByUrl('/go');
    await after(20);
    CraftTestBed.resetTestingModule();
    answer('/a');
    await after(20);

    expect(window.location.pathname).toBe('/go');
  });
});
