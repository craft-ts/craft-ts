// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { craftException } from './craft-exception';
import { ɵinjectCraftGlobalError } from './craft-route-exceptions';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftUntilSettled } from './craft-until-settled';
import { craftUse } from './craft-use';
import { CraftErrorHandler } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';

class Page {}

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const pause = () =>
  craftUntilSettled(
    (function* () {
      return after(1);
    })(),
  );

describe('how many times a redirectTo function runs', () => {
  const rejections: unknown[] = [];
  const record = (reason: unknown) => rejections.push(reason);
  const reported: unknown[] = [];
  let writes = 0;

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/home');
    writes = 0;
    rejections.length = 0;
    reported.length = 0;
    process.on('unhandledRejection', record);
  });
  afterEach(() => {
    process.off('unhandledRejection', record);
  });

  const setup = (redirectTo: unknown, other: unknown = '/a') => {
    CraftTestBed.configureTestingModule({
      providers: [
        {
          provide: CraftErrorHandler,
          useValue: {
            handleError: (error: unknown) => reported.push(error),
          },
        },
        provideCraftRouter([
          { path: 'home', component: Page },
          { path: 'a', component: Page },
          { path: 'b', component: Page },
          { path: 'go', redirectTo },
          { path: 'other', redirectTo: other },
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

  const write = () => {
    writes++;
  };

  it.each([
    [
      'an ordinary function returning an empty address',
      () => {
        write();
        return '';
      },
      '/go',
    ],
    [
      'an ordinary function returning an exception',
      () => {
        write();
        return craftException({ _tag: 'NOPE' });
      },
      '/go',
    ],
    [
      'an async function writing before its first await',
      async () => {
        write();
        return '/a';
      },
      '/a',
    ],
    [
      'an async function writing after an await',
      async () => {
        await after(1);
        write();
        return '/a';
      },
      '/a',
    ],
    [
      'a generator writing before its first yield',
      function* () {
        write();
        yield* pause();
        return '/a';
      },
      '/a',
    ],
  ])('runs %s once', async (_, redirectTo, url) => {
    const { router } = setup(redirectTo);

    await router.navigateByUrl('/go');
    await after(50);

    expect(writes).toBe(1);
    expect(router.url).toBe(url);
    expect(rejections).toEqual([]);
  });

  it.each([
    [
      'an ordinary function',
      () => {
        write();
        throw new Error('boom');
      },
    ],
    [
      'an async function',
      async () => {
        write();
        throw new Error('boom');
      },
    ],
  ])(
    'reports what %s throws, once and without an unhandled rejection',
    async (_, redirectTo) => {
      const { router } = setup(redirectTo);

      await router.navigateByUrl('/go');
      await after(50);

      expect(writes).toBe(1);
      expect(router.url).toBe('/go');
      expect(reported).toEqual([new Error('boom')]);
      expect(rejections).toEqual([]);
    },
  );

  // One test for both: after a redirection followed right away, the next test
  // of a file fails on the injector of the previous one, whatever the redirect.
  it.each([
    [
      'an ordinary function',
      () => {
        write();
        return '/a';
      },
      'a generator that never waits',
      function* () {
        write();
        return '/b';
      },
    ],
  ])(
    'follows the address of %s, and of %s, before navigateByUrl returns',
    async (_, ordinary, __, generator) => {
      const { router } = setup(ordinary, generator);

      const first = router.navigateByUrl('/go');
      expect(router.url).toBe('/a');
      const second = router.navigateByUrl('/other');
      expect(router.url).toBe('/b');

      expect(writes).toBe(2);
      await Promise.all([first, second]);
    },
  );
});
