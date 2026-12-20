// @vitest-environment jsdom
import { craftSignal, query } from '@craft-ts/core';
import { it, expect, vi } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  pendingNode,
  p,
  span,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

it.each(['real', 'fake'])(
  'settles an inline query without recreating it on every result (%s clock)',
  async (clock) => {
    if (clock === 'fake') vi.useFakeTimers();
    try {
      const name = craftSignal('Ada');
      let renders = 0;
      const delay = () =>
        new Promise<void>((resolve) => setTimeout(resolve, 5));
      const loader = vi.fn(async ({ params }: { params: string }) => {
        await delay();
        return [{ id: '1', name: params }];
      });
      const root = craftComponent(`inlinePending${clock}`, function* () {
        renders++;
        const users = yield* query('users', { params: () => name(), loader });
        return div([
          slotted(
            asyncStateNode(users, {
              loading: () => p('loading'),
              reloading: () => p('loading'),
            }),
          ),
          forNode(users.settledValue, { track: (user) => user.id }, (user) =>
            span(function* () {
              return (yield* user()).name;
            }),
          ).pipe(pendingNode()),
        ]);
      });
      const { nativeElement, flush, destroy } =
        await renderCraftComponent(root);
      // Bound the timer advance: the regression schedules a fresh load forever.
      const settle = async () => {
        if (clock === 'fake') await vi.advanceTimersByTimeAsync(10);
        else await delay();
        await flush();
      };
      try {
        expect(nativeElement.textContent).toBe('loading');
        await settle();
        expect(nativeElement.textContent).toBe('Ada');
        expect(loader).toHaveBeenCalledTimes(1);
        name.set('Grace');
        await settle();
        expect(nativeElement.textContent).toBe('Grace');
        expect(loader).toHaveBeenCalledTimes(2);
        expect(renders).toBe(1);
      } finally {
        destroy();
      }
    } finally {
      vi.useRealTimers();
    }
  },
);
