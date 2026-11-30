import { CraftTestBed } from './host/craft-test-bed';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftService,
  craftUse,
  GetServiceDependencies,
  on$,
  source$,
  state,
} from '../index';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';

describe('yieldable source services', () => {
  it('keeps the direct source API while resolving through yield*', () => {
    CraftTestBed.runInInjectionContext(() => {
      const reset$ = source$<void>('reset$');
      const resolved = craftUse(reset$);

      expect(resolved).not.toBe(reset$);
      expect(resolved).toHaveProperty('emit');

      let called = 0;
      resolved.subscribe(() => called++);
      resolved.emit();

      expect(called).toBe(1);
    });
  });

  it('resolves a source-returning craft service from on$', () => {
    const { Reset } = craftService(
      { name: 'Reset', providedIn: 'global' },
      function* () {
        yield* source$<void, 'reset$'>('reset$');
      },
    );

    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        yield* state('counter', 0, function* ({ set, state }) {
          yield* craftMethod('increment', function* () {
            const _state = yield* state();
            return set(_state + 1);
          });
          yield* on$(Reset, (value) => {
            expectTypeOf(value).toEqualTypeOf<void>();
            return set(0);
          });
        });

        const reset = (yield* Reset()).reset$;

        yield* craftExpose('reset', reset);
      },
    );

    CraftTestBed.runInInjectionContext(() => {
      const counter = craftUse(Counter());

      counter.counter.increment();
      counter.reset.emit();

      expect(craftUse(counter.counter())).toBe(0);
    });

    type CounterDependencies = GetServiceDependencies<typeof Counter>;
    type ResetDependency = CounterDependencies['dependencies']['Reset'];

    expectTypeOf<ResetDependency['providedIn']>().toEqualTypeOf<'global'>();
    expectTypeOf<ResetDependency['dependencies']>().toMatchTypeOf<{
      [key: string]: {
        providedIn: 'function';
        dependencies: {};
      };
    }>();
  });
});
