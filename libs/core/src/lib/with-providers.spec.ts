import { describe, expect, it } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import {
  CraftInjector,
  CraftToken,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { mutation } from './mutation';
import { asyncProcess } from './async-process';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { craftUse } from './craft-use';
import { query } from './query';
import { state } from './state';
import { withProviders } from './with-providers';

describe('withProviders on primitives', () => {
  it('offers .pipe only on the primitives that are created lazily', () => {
    CraftTestBed.runInCraftContext(() => {
      const lazy = [
        state('s', 0),
        query('q', { params: () => true, loader: async () => 1 }),
        craftMethod('m', () => 1),
      ];
      for (const primitive of lazy)
        expect(typeof primitive.pipe).toBe('function');

      const eager = craftComputed('c', () => 1);
      // @ts-expect-error a computed is created eagerly and has no `.pipe`.
      expect(eager.pipe).toBeUndefined();
    });
  });

  it('rejects an operator that is not withProviders', () => {
    CraftTestBed.runInCraftContext(() => {
      const gen = state('s', 0);
      // @ts-expect-error only provider operators can be piped onto a primitive.
      expect(() => gen.pipe(() => undefined)).toThrow();
    });
  });

  it('creates the primitive with the piped providers only once yielded', () => {
    CraftTestBed.runInCraftContext(() => {
      let reads = 0;
      const gen = state('s', 0).pipe(
        withProviders(() => {
          reads += 1;
          return [];
        }),
      );
      expect(reads).toBe(0);
      expect(craftUse(craftUse(gen)())).toBe(0);
      expect(reads).toBe(1);
    });
  });

  describe('the injector a primitive is declared in', () => {
    it('is kept when it is consumed with no ambient injector', () => {
      const injector = CraftInjector.create({ providers: [] });
      const declared = runInCraftContext(injector, () => [
        state('s', 0),
        query('q', { params: () => true, loader: async () => 1 }),
        mutation('mu', {
          method: (id: string) => id,
          loader: async () => ({ v: 1 }),
        }),
        asyncProcess('a', {
          method: (id: string) => id,
          loader: async () => ({ v: 1 }),
        }),
        craftMethod('m', () => 1),
      ]);
      for (const primitive of declared) {
        expect(() => craftUse(primitive)).not.toThrow();
      }
    });

    it('wins over the ambient injector of whoever consumes it', () => {
      const token = new CraftToken<string>('where');
      const within = (value: string) =>
        CraftInjector.create({
          providers: [{ provide: token, useValue: value }],
        });
      const [a, b] = [within('A'), within('B')];
      const method = runInCraftContext(a, () =>
        craftMethod('m', () => inject(token)),
      );
      const consumed = runInCraftContext(b, () => craftUse(method));
      expect(consumed()).toBe('A');
    });
  });

  describe('the former providers key', () => {
    it('is a type error on every primitive config', () => {
      CraftTestBed.runInCraftContext(() => {
        const provider = { provide: new CraftToken<number>('t'), useValue: 1 };
        // @ts-expect-error providers moved to .pipe(withProviders(...)).
        const fromSelf: object = state('s', {
          $self: 0,
          providers: [provider],
        });
        const fromQuery = query('q', {
          // @ts-expect-error providers moved to .pipe(withProviders(...)).
          providers: [provider],
          // @ts-expect-error the overload that remains rejects the config as a whole.
          params: () => true,
          loader: async () => 1,
        });
        const fromAsync = asyncProcess('a', {
          // @ts-expect-error providers moved to .pipe(withProviders(...)).
          providers: [provider],
          method: (id: string) => id,
          loader: async () => ({ v: 1 }),
        });
        expect([fromSelf, fromQuery, fromAsync]).toHaveLength(3);
      });
    });
  });
});
