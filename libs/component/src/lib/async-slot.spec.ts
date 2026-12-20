// @vitest-environment jsdom
/**
 * The renderer owns the element a loading feedback lives in and marks it, so
 * that the container's slot can style it. It marks only a feedback in flight.
 *
 * Falsifiability: drop the `data-craft-async-slot` spread in `announceStatus`
 * and the first test goes red; keep the mark after the load and the second does.
 */
import {
  craftComputed,
  craftService,
  query,
  withProviders,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  p,
  pendingNode,
  span,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

let pages = 0;

function page() {
  // A component name is unique per scope: each page gets its own.
  const name = `slotPage${++pages}`;
  let release: (value: { readonly text: string }) => void = () => undefined;
  const { Rows, provideRows } = craftService(
    { name: 'rows', providedIn: 'toProvide' },
    function* () {
      yield* query(
        'rows',
        {
          params: () => true as const,
          loader: () =>
            new Promise<{ readonly text: string }>((resolve) => {
              release = resolve;
            }),
        },
        function* ({ settledState }) {
          yield* craftComputed('label', function* () {
            return (yield* settledState()).text;
          });
        },
      );
    },
  );
  const component = craftComponent(name, () =>
    div([
      slotted(
        asyncStateNode(Rows.rows, {
          loading: () => p('loading'),
        }),
      ),
      div([span(Rows.rows.label)]).pipe(pendingNode()),
    ]),
  ).pipe(withProviders(() => [provideRows()]));
  return { component, release: (text: string) => release({ text }) };
}

describe('the element a loading feedback lives in', () => {
  it('is marked while the feedback is in flight', async () => {
    const { component } = page();
    const view = await renderCraftComponent(component);
    try {
      const marked = view.nativeElement.querySelectorAll(
        '[data-craft-async-slot]',
      );
      expect(marked).toHaveLength(1);
      expect(marked[0].textContent).toBe('loading');
      expect(marked[0].getAttribute('aria-busy')).toBe('true');
    } finally {
      view.destroy();
    }
  });

  it('is gone once the source has settled', async () => {
    const { component, release } = page();
    const view = await renderCraftComponent(component);
    try {
      release('done');
      await view.flush();
      expect(view.nativeElement.textContent).toBe('done');
      expect(
        view.nativeElement.querySelector('[data-craft-async-slot]'),
      ).toBeNull();
    } finally {
      view.destroy();
    }
  });
});
