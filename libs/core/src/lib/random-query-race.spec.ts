/**
 * Params change while earlier requests are still open, and the responses come
 * back in a random order: the query shows the response to its latest request.
 */
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { craftSignal } from './host/craft-signal';
import { query } from './query';
import {
  RANDOM_TIMEOUT,
  withReplay,
} from '../../../../test-support/random-run';

afterEach(() => CraftTestBed.resetTestingModule());

const change = fc.record({
  param: fc.nat(3),
  // Responses delivered before the next change, in the scheduler's order.
  delivered: fc.nat(2),
});

describe('a query under random response orders', () => {
  it(
    'ends on the response to the latest params',
    {
      timeout: RANDOM_TIMEOUT,
    },
    async () => {
      await withReplay(100, (run) =>
        fc.assert(
          fc.asyncProperty(
            fc.scheduler(),
            fc.array(change, { minLength: 1, maxLength: 6 }),
            async (responses, changes) => {
              CraftTestBed.resetTestingModule();
              const params = craftSignal(9);
              let requests = 0;
              let latest = '';
              const ref = CraftTestBed.runInCraftContext(() =>
                craftUse(
                  query('random', {
                    params: () => params(),
                    loader: ({ params: param }) => {
                      // Numbered: two requests for one param answer differently.
                      latest = `${param}#${++requests}`;
                      return responses.schedule(
                        Promise.resolve(latest),
                        latest,
                      );
                    },
                  }),
                ),
              );
              const expectNoStaleValue = () => {
                if (craftUse(ref.status()) === 'resolved') {
                  expect(craftUse(ref.value())).toBe(latest);
                }
              };

              for (const { param, delivered } of changes) {
                params.set(param);
                for (let i = 0; i < delivered && responses.count() > 0; i++) {
                  await responses.waitNext(1);
                  expectNoStaleValue();
                }
              }
              while (responses.count() > 0) {
                await responses.waitNext(1);
                expectNoStaleValue();
              }
              await responses.waitIdle();

              expect(craftUse(ref.status())).toBe('resolved');
              expect(craftUse(ref.value())).toBe(latest);
            },
          ),
          run,
        ),
      );
    },
  );
});
