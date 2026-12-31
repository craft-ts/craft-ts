// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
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
  it('is reached through the yield shortcut', () => {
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
      // `inject` is synchronous and stays a function for the language.
      expect(Reflect.get(FILTER_META_DATA.inject, member)).toBe(
        Function.prototype.call,
      );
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

  it('keeps the native `call` of the metadata `inject`', () => {
    const { PLAIN_META_DATA } = craftService(
      { name: 'Plain', providedIn: 'function' },
      function* (inputs: { start: number }) {
        yield* state('level', inputs.start);
      },
    );
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      const inject = PLAIN_META_DATA.inject;
      // `inject.call`, read as a property and applied to `inject`.
      const call: (
        this: unknown,
        thisArg: unknown,
        bound: { start: number },
      ) => { level: () => Generator<never, number> } = Reflect.get(
        inject,
        'call',
      );
      for (const thisArg of [null, { start: 99 }, { name: 'x' }]) {
        const native = Reflect.apply(call, inject, [thisArg, { start: 3 }]);
        expect(craftUse(native.level())).toBe(3);
      }
    });
  });

  it('types `inject.call` as the method of a function, member or not', () => {
    const { FILTER_META_DATA } = craftService(
      { name: 'Filter', providedIn: 'global' },
      function* () {
        yield* state('call', 7);
      },
    );
    expectTypeOf(FILTER_META_DATA.inject.call).toEqualTypeOf<
      CallableFunction['call']
    >();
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

describe('the `constructor` of a member shortcut', () => {
  it('is the one of a function, at every depth and in both contexts', () => {
    const { View, VIEW_META_DATA } = craftService(
      { name: 'View', providedIn: 'global' },
      function* () {
        yield* state('level', 1);
      },
    );
    const native = Object.getPrototypeOf(function* () {}).constructor;

    expect(View.level.constructor).toBe(native);
    expect(VIEW_META_DATA.inject.level.constructor).toBe(Function);
  });
});
