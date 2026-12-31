// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { provideCraftRouter } from './craft-router';
import { craftExpose } from './craft-primitive-gen';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { insertStatePipe } from './insert-typed-pipes';
import { queryParams } from './query-params';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';
import { CraftTestBed } from './host/craft-test-bed';

/**
 * A state and `queryParams` are functions, read through a proxy by the service
 * shortcut: these names never reach the member an application declares, so the
 * types refuse them where they are declared.
 */
const stateNames = [
  'apply',
  'bind',
  'toString',
  'then',
  '__proto__',
  'exceptions',
  'hasException',
  'hasSchema',
] as const;

describe.each(stateNames)('a state member named `%s`', (member) => {
  afterEach(() => CraftTestBed.resetTestingModule());

  it('is not the method a service reader reaches', () => {
    let runs = 0;
    const name: string = member;
    const { Filter } = craftService(
      { name: 'Filter', providedIn: 'global' },
      function* () {
        yield* state('level', 0, function* () {
          // A computed name is a `string`: nothing to refuse.
          yield* craftMethod(name, () => {
            runs++;
          });
        });
      },
    );
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      craftUse(Filter.level());
      try {
        const level = Filter.level as unknown as Record<string, () => unknown>;
        level[member]();
      } catch {
        // `then` reads as absent.
      }
    });
    expect(runs).toBe(0);
  });
});

describe.each(stateNames.filter((name) => name !== 'hasSchema'))(
  'a queryParams member named `%s`',
  (member) => {
    afterEach(() => CraftTestBed.resetTestingModule());

    it('is not the method a service reader reaches', () => {
      let runs = 0;
      const name: string = member;
      const { Filter } = craftService(
        { name: 'Filter', providedIn: 'global' },
        function* () {
          yield* queryParams('params', { state: {} }, function* () {
            yield* craftMethod(name, () => {
              runs++;
            });
          });
        },
      );
      CraftTestBed.configureTestingModule({
        providers: [provideCraftRouter([])],
      });
      CraftTestBed.runInCraftContext(() => {
        try {
          const params = (Filter as unknown as Record<'params', unknown>)
            .params as Record<string, () => unknown>;
          craftUse(params[member]() as never);
        } catch {
          // `then` and `__proto__` read as absent.
        }
      });
      expect(runs).toBe(0);
    });
  },
);

describe('a member name the types refuse', () => {
  it('is refused where a state or queryParams declares it', () => {
    const _declarations = () => {
      state('a', 0, function* () {
        // nothing
      });
      state(
        'b',
        0,
        // @ts-expect-error rename the member 'apply'
        function* () {
          yield* craftMethod('apply', () => undefined);
        },
      );
      state(
        'c',
        0,
        // @ts-expect-error rename the member 'bind'
        function* () {
          yield* craftComputed('bind', () => 1);
        },
      );
      state(
        'd',
        0,
        // @ts-expect-error rename the member 'toString'
        function* () {
          yield* craftExpose('toString', 1);
        },
      );
      state(
        'e',
        0,
        // @ts-expect-error rename the member 'then'
        function* () {
          yield* state('then', 1);
        },
      );
      state(
        'f',
        0,
        // @ts-expect-error rename the member '__proto__'
        function* () {
          yield* craftMethod('__proto__', () => undefined);
        },
      );
      state(
        'g',
        0,
        // @ts-expect-error rename the member 'exceptions'
        function* () {
          yield* craftComputed('exceptions', () => 1);
        },
      );
      state(
        'h',
        0,
        // @ts-expect-error rename the member 'hasException'
        function* () {
          yield* craftComputed('hasException', () => 1);
        },
      );
      state(
        'i',
        0,
        // @ts-expect-error rename the member 'hasSchema'
        function* () {
          yield* craftComputed('hasSchema', () => 1);
        },
      );
      queryParams(
        'j',
        { state: {} },
        // @ts-expect-error rename the member 'exceptions'
        function* () {
          yield* craftMethod('exceptions', () => undefined);
        },
      );
    };
    const _composed = () =>
      state(
        'm',
        0,
        // @ts-expect-error rename the member 'then'
        insertStatePipe(
          function* () {
            yield* craftMethod('applyLevel', () => undefined);
          },
          function* () {
            yield* craftMethod('then', () => undefined);
          },
        ),
      );
    const _accepted = () => {
      state('k', 0, function* () {
        yield* craftMethod('applyLevel', () => undefined);
        yield* craftMethod('call', () => undefined);
      });
      // `queryParams` sets no `hasSchema` of its own.
      queryParams('l', { state: {} }, function* () {
        yield* craftMethod('hasSchema', () => undefined);
      });
    };
    expect([_declarations, _composed, _accepted]).toHaveLength(3);
  });
});
