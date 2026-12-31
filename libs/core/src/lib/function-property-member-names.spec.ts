// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { craftMethod } from './craft-method';
import { craftService } from './craft-service';
import {
  craftStateMachine,
  initStateMachine,
  transitionStep,
} from './craft-state-machine';
import { provideCraftRouter } from './craft-router';
import { craftUse } from './craft-use';
import { queryParams } from './query-params';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';
import { CraftTestBed } from './host/craft-test-bed';

/**
 * A ref is a function, and `name`, `length`, `caller` and `arguments` cannot be
 * assigned on a function: a member named like one of them has to be defined.
 */
const names = ['name', 'length', 'caller', 'arguments'] as const;

describe.each(names)('a method named `%s`', (member) => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('writes its state, from the ref and through the service', () => {
    const { Filter } = craftService(
      { name: 'Filter', providedIn: 'global' },
      function* () {
        const level = yield* state('level', 0, function* ({ update }) {
          yield* craftMethod(member, () => update((value) => value + 1));
        });
        yield* craftMethod('fromRef', function* () {
          yield* (level as any)[member]();
        });
      },
    );
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      craftUse((Filter as any).fromRef());
      craftUse((Filter as any).level[member]());
      expect(craftUse(Filter.level())).toBe(2);
    });
  });

  it('is exposed by queryParams', () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    });
    CraftTestBed.runInCraftContext(() => {
      let ran = false;
      const params: any = craftUse(
        queryParams('params', { state: {} }, function* () {
          yield* craftMethod(member, () => {
            ran = true;
          });
        }),
      );
      craftUse(params[member]());
      expect(ran).toBe(true);
    });
  });

  it('is exposed by craftStateMachine', () => {
    CraftTestBed.runInCraftContext(() => {
      let ran = false;
      const machine: any = craftUse(
        craftStateMachine(
          'machine',
          function* () {},
          function* (_context, transit) {
            return {
              open: transitionStep(function* () {
                yield* initStateMachine(() => transit());
              }),
            };
          },
          function* () {
            return {};
          },
          function* () {
            yield* craftMethod(member, () => {
              ran = true;
            });
          },
        ),
      );
      craftUse(machine[member]());
      expect(ran).toBe(true);
    });
  });
});
