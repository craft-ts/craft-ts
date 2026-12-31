/** A failure read by a `redirectTo` function is reported once. */
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftService } from './craft-service';
import { craftUntilSettled } from './craft-until-settled';
import { craftUse } from './craft-use';
import { CraftErrorHandler } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { query } from './query';

class Page {}

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const reported: unknown[] = [];

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/home');
  reported.length = 0;
});

const failing = (thrown: unknown) =>
  craftService({ name: 'Failing', providedIn: 'global' }, function* () {
    yield* query('failed', {
      params: () => 'k' as const,
      loader: async (): Promise<string> => {
        await after(5);
        throw thrown;
      },
    });
  }).Failing;

type Read = [string, (Failing: ReturnType<typeof failing>) => () => unknown];
const reads: Read[] = [
  [
    'its settled value',
    (Failing) =>
      function* () {
        return yield* (yield* Failing()).failed.settledValue();
      },
  ],
  [
    'craftUntilSettled',
    (Failing) =>
      function* () {
        return yield* craftUntilSettled((yield* Failing()).failed);
      },
  ],
];

const start = (redirectTo: unknown) => {
  CraftTestBed.configureTestingModule({
    providers: [
      {
        provide: CraftErrorHandler,
        useValue: { handleError: (error: unknown) => reported.push(error) },
      },
      provideCraftRouter([
        { path: 'home', component: Page },
        { path: 'go', redirectTo },
      ] as never),
    ],
  });
  return CraftTestBed.runInCraftContext(() => {
    ɵinjectCraftMatch();
    return craftUse(CraftRouter());
  });
};

describe.each(reads)('a redirection that reads %s', (_, read) => {
  it.each([
    ['an error', new Error('down')],
    ['a thrown string', 'down'],
  ])('reports %s of a loader once', async (_, thrown) => {
    const router = start(read(failing(thrown)));

    await router.navigateByUrl('/go');
    await after(50);

    expect(reported).toEqual([thrown]);
  });

  it('reports the next visit to the failed source once', async () => {
    const thrown = new Error('down');
    const router = start(read(failing(thrown)));

    await router.navigateByUrl('/go');
    await after(50);
    await router.navigateByUrl('/home');
    await router.navigateByUrl('/go');
    await after(50);

    expect(reported).toEqual([thrown, thrown]);
  });
});
