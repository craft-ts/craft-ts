import { describe, expect, it } from 'vitest';
import { craftService } from './craft-service';
import { craftEffect } from './craft-effect';
import { craftExpose } from './craft-primitive-gen';
import { craftUse } from './craft-use';
import {
  createCraftChildInjector,
  CraftInjector,
  inject,
  type EffectCleanupRegisterFn,
} from './host/craft-compat';
import { craftSignal } from './host/craft-signal';

let builds = 0;
const { EffectContextCart } = craftService(
  { name: 'EffectContextCart', providedIn: 'global' },
  function* () {
    yield* craftExpose('id', ++builds);
  },
);

const createApp = () =>
  createCraftChildInjector([], CraftInjector.create({ providers: [] }));

describe('injection context of a craftEffect that re-runs', () => {
  it.each(['no context', 'another application'])(
    'keeps its owner injector when the write comes from %s',
    (writer) => {
      builds = 0;
      const app = createApp();
      const other = createApp();
      const tick = craftSignal(0);
      const ids: unknown[] = [];
      const owners: boolean[] = [];
      const cleanupOwners: boolean[] = [];
      app.run(() =>
        craftUse(
          craftEffect('watchCart', (onCleanup: EffectCleanupRegisterFn) => {
            tick();
            owners.push(inject(CraftInjector) === app);
            ids.push(craftUse(EffectContextCart.id()));
            onCleanup(() => {
              cleanupOwners.push(inject(CraftInjector) === app);
            });
          }),
        ),
      );
      const write = () => {
        tick.set(1);
        tick.set(2);
      };

      if (writer === 'no context') write();
      else other.run(write);

      expect(owners).toEqual([true, true, true]);
      expect(ids).toEqual([1, 1, 1]);
      expect(cleanupOwners).toEqual([true, true]);
      expect(builds).toBe(1);
    },
  );
});

describe('craftUse outside an injection context', () => {
  it('refuses to build a second instance of a global service', () => {
    builds = 0;
    expect(() => craftUse(EffectContextCart())).toThrow(
      expect.objectContaining({
        code: 'CRAFT_DI_NO_INJECTION_CONTEXT',
        message: expect.stringContaining('"EffectContextCart"'),
      }),
    );
    expect(builds).toBe(0);
  });

  it('still drives a reader handed out by a service', () => {
    const app = createApp();
    const cart = app.run(() => craftUse(EffectContextCart()));
    expect(craftUse(cart.id)).toBeDefined();
  });
});
