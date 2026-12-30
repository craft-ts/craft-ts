import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ɵinjectCraftMethodReplayRegistry } from './craft-method-replay-registry';
import { craftMethod } from './craft-method';
import { craftExpose } from './craft-primitive-gen';
import { ɵinjectCraftPrimitiveRegistry } from './craft-primitive-registry';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { CraftInjector, runInCraftContext } from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { isYieldableValue } from './yieldable';
import { state } from './state';
import { ɵinjectAppSnapshotRegistry } from './take-app-snapshot';

function inApp<Result>(run: () => Result): Result {
  const injector = CraftInjector.create({ providers: [] });
  onTestFinished(() => injector.destroy());
  return runInCraftContext(injector, run);
}

/** Its insertion gives it a host of its own: `state:count / state:count#1`. */
const createCount = () =>
  craftUse(
    state('count', 0, function* ({ set }) {
      yield* craftMethod('to', (value: number) => set(value));
    }),
  );

/** How many addresses `run` normalizes: each one is split on its separator. */
function normalizationsDuring(run: () => void): number {
  const split = vi.spyOn(String.prototype, 'split');
  try {
    run();
    const separators: unknown[] = split.mock.calls.map(([first]) => first);
    return separators.filter((separator) => separator === ' / ').length;
  } finally {
    split.mockRestore();
  }
}

/** How many generators `run` drives, whoever drives them. */
function generatorsDuring(run: () => void): number {
  const prototype: Generator = Object.getPrototypeOf(
    Object.getPrototypeOf((function* () {})()),
  );
  const next = vi.spyOn(prototype, 'next');
  try {
    run();
    return new Set(next.mock.contexts).size;
  } finally {
    next.mockRestore();
  }
}

describe('the work of creating a named primitive', () => {
  it('normalizes no address without a snapshot or a hydration', () => {
    inApp(() => {
      const work = normalizationsDuring(createCount);

      expect(work).toBe(0);
    });
  });

  it('still finds a recorded value by its normalized address', () => {
    inApp(() => {
      const registry = ɵinjectCraftPrimitiveRegistry();
      registry.restore({ 'state:count / state:count#7': 5 });

      const work = normalizationsDuring(() => {
        expect(craftUse(createCount()())).toBe(5);
      });

      // The spy sees the normalizations: the zero above is not a blind one.
      expect(work).toBeGreaterThan(0);
    });
  });

  it('still hands a hydrated value to the primitive it was read from', () => {
    inApp(() => {
      ɵinjectCraftPrimitiveRegistry().prime({
        'state:count / state:count#1': 9,
      });

      expect(craftUse(createCount()())).toBe(9);
    });
  });

  it('drives one generator for a named primitive', () => {
    inApp(() => {
      expect(generatorsDuring(() => craftUse(state('count', 0)))).toBe(1);
      expect(
        generatorsDuring(() => craftUse(craftMethod('go', () => undefined))),
      ).toBe(1);
    });
  });

  it('yields one request that names and exposes the primitive', () => {
    inApp(() => {
      const generator = state('count', 0);
      const request = generator.next();
      const result = generator.next();

      expect(request.done).toBe(false);
      expect(request.value).toMatchObject({ name: 'count' });
      expect(result.done).toBe(true);
      expect(Reflect.get(Object(request.value), 'ref')).toBe(result.value);
      expect(generator.next()).toEqual({ done: true, value: undefined });
    });
  });

  it('never walks its own registries to name their members', () => {
    inApp(() => {
      const registries: readonly unknown[] = [
        ɵinjectCraftPrimitiveRegistry(),
        ɵinjectCraftMethodReplayRegistry(),
        ɵinjectAppSnapshotRegistry(),
      ];
      const ownKeys = vi.spyOn(Reflect, 'ownKeys');
      onTestFinished(() => ownKeys.mockRestore());

      createCount();

      const walked = ownKeys.mock.calls.filter(([target]) =>
        registries.includes(target),
      );
      expect(walked).toHaveLength(0);
    });
  });

  it('still names the reactive members of an application service', () => {
    const title = craftSignal('title');
    const { Page } = craftService(
      { name: 'Page', providedIn: 'global' },
      function* () {
        yield* craftExpose('title', title);
      },
    );

    inApp(() => {
      expect(craftUse(Page.title())).toBe('title');
      expect(isYieldableValue(title)).toBe(true);
    });
  });
});
