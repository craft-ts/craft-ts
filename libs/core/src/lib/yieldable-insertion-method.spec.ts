import { CraftTestBed } from './host/craft-test-bed';
import { beforeAll, describe, expect, it } from 'vitest';
import { asyncProcess } from './async-process';
import { craftUse } from './craft-use';
import { craftMethod } from './craft-method';
import { craftPipe } from './craft-pipe';
import { isGenerator } from './craft-generator-runtime';
import { mutation } from './mutation';
import { query } from './query';
import { source$ } from './source$';
import { state } from './state';

describe('yieldable insertion methods', () => {
  it('returns a yieldable invocation for state methods and source adapters', () => {
    CraftTestBed.runInInjectionContext(() => {
      const counter = craftUse(
        state('counter', 0, function* ({ set }) {
          yield* craftMethod('increment', () => set(1));
          yield* craftMethod('read', () => 1);
          yield* source$<void, 'reset$'>('reset$');
        }),
      );

      const increment = counter.increment();
      expect(isGenerator(increment)).toBe(true);
      expect(craftUse(counter())).toBe(1);
      expect(craftUse(increment)).toBe(1);
      expect(craftUse(counter.read())).toBe(1);

      const reset = counter.reset$();
      expect(isGenerator(reset)).toBe(true);
      expect(craftUse(reset)).toBeUndefined();
    });
  });

  it('allows a later pipe member to delegate to an earlier method', () => {
    CraftTestBed.runInInjectionContext(() => {
      const counter = craftUse(
        state('counter', 0, function* (context) {
          yield* craftPipe(
            context,
            function* ({ update }) {
              yield* craftMethod('increment', () =>
                update((value) => value + 1),
              );
            },
            function* ({ insertions }) {
              yield* craftMethod('incrementTwice', function* () {
                yield* insertions.increment();
                return yield* insertions.increment();
              });
            },
          );
        }),
      );

      expect(craftUse(counter.incrementTwice())).toBe(2);
      expect(craftUse(counter())).toBe(2);
    });
  });

  it('wraps methods added to query, mutation and asyncProcess', () => {
    CraftTestBed.runInInjectionContext(() => {
      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: () => 'initial',
            loader: async () => ({ value: 0 }),
          },
          function* ({ set }) {
            yield* craftMethod('mark', () => set({ value: 1 }));
          },
        ),
      );
      const mutationRef = craftUse(
        mutation(
          'mutationRef',
          {
            method: (value: number) => value,
            loader: async ({ params }) => ({ value: params }),
          },
          function* ({ set }) {
            yield* craftMethod('mark', () => set({ value: 2 }));
          },
        ),
      );
      const processRef = craftUse(
        asyncProcess(
          'processRef',
          {
            method: (value: number) => value,
            loader: async ({ params }) => ({ value: params }),
          },
          function* ({ set }) {
            yield* craftMethod('mark', () => set({ value: 3 }));
          },
        ),
      );

      expect(isGenerator(queryRef.mark())).toBe(true);
      expect(isGenerator(mutationRef.mark())).toBe(true);
      expect(isGenerator(processRef.mark())).toBe(true);
      expect(craftUse(queryRef.mark())).toBeUndefined();
      expect(craftUse(mutationRef.mark())).toBeUndefined();
      expect(craftUse(processRef.mark())).toBeUndefined();
    });
  });
});
