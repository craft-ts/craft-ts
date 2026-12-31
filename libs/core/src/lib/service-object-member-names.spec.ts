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
const names = [
  'call',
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

describe.each(names)('a service member named `%s`', (member) => {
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
