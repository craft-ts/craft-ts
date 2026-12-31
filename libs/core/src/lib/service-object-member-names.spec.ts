// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';

/**
 * A service accessor is a function: these names are also ones a function
 * answers to, through `Function.prototype` or `Object.prototype`. The types
 * announce the member of the service, so the runtime has to reach it.
 */
const nativeNames = [
  'valueOf',
  'toLocaleString',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
] as const;

describe.each(['call'] as const)('a service member named `%s`', (member) => {
  it('is reached through the yield shortcut and the metadata `inject`', () => {
    // The overload of one name is not expressible over a computed one.
    const { Filter, FILTER_META_DATA } = craftService(
      { name: 'Filter', providedIn: 'global' },
      function* () {
        yield* state(member, 7);
      },
    ) as any;
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      expect(craftUse(Filter[member]())).toBe(7);
      expect(craftUse(FILTER_META_DATA.inject[member]()())).toBe(7);
    });
  });
});

describe('a service without a member of that name', () => {
  const plain = () => {
    const { Plain, PLAIN_META_DATA } = craftService(
      { name: 'Plain', providedIn: 'global' },
      function* () {
        yield* state('level', 1);
      },
    );
    return { Plain, inject: PLAIN_META_DATA.inject };
  };

  it('keeps `call` of the metadata `inject`', () => {
    const { inject } = plain();
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      expect(Reflect.apply(Reflect.get(inject, 'call'), inject, [null])).toBe(
        inject(),
      );
    });
  });

  it('binds the inputs given to the native `call`', () => {
    const { PLAIN_META_DATA } = craftService(
      { name: 'Plain', providedIn: 'function' },
      function* (inputs: { start: number }) {
        yield* state('level', inputs.start);
      },
    );
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      const inject = PLAIN_META_DATA.inject;
      const bindings = { start: 3 };
      const call: (
        thisArg: null,
        bound: typeof bindings,
      ) => { level: () => Generator<never, number> } = Reflect.get(
        inject,
        'call',
      );
      const native = call(null, bindings);
      expect(craftUse(native.level())).toBe(3);
    });
  });

  it('keeps what every function answers, inside and outside a context', () => {
    const { Plain, inject } = plain();
    for (const accessor of [Plain, inject] as object[]) {
      expect(accessor.valueOf()).toBe(accessor);
      for (const member of nativeNames) {
        expect(Reflect.get(accessor, member)).toBe(
          Reflect.get(Function.prototype, member),
        );
      }
    }
  });
});
