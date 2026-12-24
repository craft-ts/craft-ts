import { expect, it } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftExpose } from './craft-primitive-gen';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { createCraftChildInjector, CraftInjector } from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { query } from './query';

let builds = 0;
const { PlainFactoryCart } = craftService(
  { name: 'PlainFactoryCart', providedIn: 'global' },
  function* () {
    yield* craftExpose('id', ++builds);
  },
);
const cartId = () => craftUse(PlainFactoryCart.id());

const createApp = () =>
  createCraftChildInjector([], CraftInjector.create({ providers: [] }));

it('runs plain params and a plain loader in their owner injector when a write from no context re-runs them', async () => {
  builds = 0;
  const page = craftSignal(1);
  const params: unknown[] = [];
  const loads: unknown[] = [];
  createApp().run(() =>
    craftUse(
      query('plainFactoryList', {
        params: () => {
          const current = page();
          params.push(cartId());
          return current;
        },
        loader: async ({ params: current }) => {
          loads.push(cartId());
          return current;
        },
      }),
    ),
  );
  await expect.poll(() => loads.length).toBe(1);

  page.set(2);

  await expect.poll(() => loads.length).toBe(2);
  expect(new Set([...params, ...loads])).toEqual(new Set([1]));
  expect(builds).toBe(1);
});

it('evaluates a plain craftComputed in its owner injector when it is read from no context', () => {
  builds = 0;
  const page = craftSignal(1);
  const label = createApp().run(() =>
    craftUse(craftComputed('label', () => `${page()}:${cartId()}`)),
  );

  expect(craftUse(label())).toBe('1:1');
  page.set(2);
  expect(craftUse(label())).toBe('2:1');
  expect(builds).toBe(1);
});
