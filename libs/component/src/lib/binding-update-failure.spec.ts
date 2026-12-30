// @vitest-environment jsdom
/** A binding that breaks during an update must not freeze its siblings. */
import { craftComputed, craftSignal } from '@craft-ts/core';
import { expect, it } from 'vitest';
import {
  bootstrapCraft,
  craftComponent,
  div,
  p,
  provideCraftRootComponent,
} from '../index';

it('updates the siblings of a binding that throws, then recovers', async () => {
  const name = craftSignal<string | null>('ada');
  const App = craftComponent('BindingFailure', function* () {
    const label = yield* craftComputed('label', function* () {
      return (name() as string).toUpperCase();
    });
    const raw = yield* craftComputed('raw', function* () {
      return `raw: ${name()}`;
    });
    return div([p(label), p(raw)]);
  });
  const host = document.createElement('div');
  document.body.append(host);
  const app = await bootstrapCraft({
    host,
    config: { providers: [provideCraftRootComponent(App)] },
  } as never);
  const texts = () =>
    [...host.querySelectorAll('p')].map((node) => node.textContent);
  expect(texts()).toEqual(['ADA', 'raw: ada']);

  expect(() => name.set(null)).toThrow(TypeError);
  expect(texts()[1]).toBe('raw: null');

  name.set('grace');
  expect(texts()).toEqual(['GRACE', 'raw: grace']);
  (app as { destroy?(): void }).destroy?.();
  host.remove();
});
