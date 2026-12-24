import { afterEach, describe, expect, it } from 'vitest';
import { asyncProcess } from './async-process';
import { craftUse } from './craft-use';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { craftLoopGuardReports, provideLoopGuard } from './loop-guard';
import { mutation } from './mutation';
import { query } from './query';

afterEach(() => {
  CraftTestBed.resetTestingModule();
});

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** Past this, a loop is proved: the loader stops feeding it. */
const CEILING = 60;

describe('the loop guard counts loader runs, not status changes', () => {
  it.each([
    ['query', query],
    ['mutation', mutation],
    ['asyncProcess', asyncProcess],
  ] as const)(
    'reports a %s whose params really change at each run',
    async (kind, primitive) => {
      CraftTestBed.configureTestingModule({
        providers: provideLoopGuard({ console: false }),
      });
      await CraftTestBed.runInCraftContext(async () => {
        const seen = signal(0);
        let loads = 0;
        const create = primitive as typeof query;
        craftUse(
          create('cursor', {
            params: () => ({ seen: seen() }),
            loader: async () => {
              loads += 1;
              if (loads < CEILING) seen.set(loads);
              return { loads };
            },
          }),
        );
        await wait(30);
        expect(loads).toBe(CEILING);
      });
      expect(craftLoopGuardReports()).toContainEqual(
        expect.objectContaining({
          kind: 'loader-restart',
          name: `${kind}:cursor`,
        }),
      );
    },
  );
});
