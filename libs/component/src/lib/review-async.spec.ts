// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import {
  craftMethod,
  craftService,
  craftComputed,
  craftPrivate,
  mutation,
  query,
  insertReactOnMutation,
  settled,
  state,
} from '@craft-ts/core';
import {
  asyncStateNode,
  div,
  span,
  button,
  ifNode,
  pendingNode,
  craftComponent,
  withProviders,
} from '../index';
import { renderCraftComponent } from './testing';
function* model() {
  yield* state('visible', true, function* ({ set }) {
    yield* craftMethod('hide', () => set(false));
  });
  const save = yield* mutation('save', {
    method: (id: number) => id,
    loader: async ({ params }) => ({ id: params }),
  });
  const users = yield* craftPrivate(
    query(
      'users',
      {
        params: () => true,
        loader: async () => {
          await new Promise((r) => setTimeout(r, 100));
          return { label: 'value' };
        },
      },
      insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
    ),
  );
  yield* craftComputed('label', function* () {
    return (yield* settled(users)).label;
  });
}
const { A, provideA } = craftService(
  { name: 'A', providedIn: 'toProvide' },
  model,
);
const { B, provideB } = craftService(
  { name: 'B', providedIn: 'toProvide' },
  model,
);
const slots = {
  fallback: () => span('waiting'),
  reloading: () => span('refresh'),
};
it.each(['sameName', 'hidden', 'control', 'shared', 'removedDuringReload'])(
  'observes active readers: %s',
  async (mode) => {
    vi.useFakeTimers();
    const root = craftComponent('review' + mode, function* () {
      const a = yield* A();
      const b = yield* B();
      const visible = b.visible;
      return div([
        asyncStateNode([a.save, b.save], { loading: () => span('saving') }),
        button(
          {
            click: function* () {
              yield* visible.hide();
            },
          },
          'hide',
        ),
        button(
          {
            click: function* () {
              yield* b.save.mutate(1);
            },
          },
          'save',
        ),
        div(
          mode === 'sameName'
            ? [span(a.label), span(b.label)]
            : mode === 'control'
              ? [span(b.label)]
              : [
                  ...(mode === 'shared' ? [span(b.label)] : []),
                  ifNode(
                    visible,
                    () => span(b.label),
                    () => span('hidden'),
                  ),
                ],
        ).pipe(pendingNode(slots)),
      ]);
    }).pipe(withProviders(() => [provideA(), provideB()]));
    const {
      nativeElement: el,
      flush,
      destroy,
    } = await renderCraftComponent(root);
    try {
      await vi.runAllTimersAsync();
      await flush();
      expect(el.textContent).toBe(
        mode === 'sameName' || mode === 'shared'
          ? 'hidesavevaluevalue'
          : 'hidesavevalue',
      );
      if (mode === 'hidden' || mode === 'shared') {
        el.querySelectorAll('button')[0].click();
        await vi.advanceTimersByTimeAsync(1);
        await flush();
        expect(el.textContent).toBe(
          mode === 'shared' ? 'hidesavevaluehidden' : 'hidesavehidden',
        );
      }
      el.querySelectorAll('button')[1].click();
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(el.textContent).toBe(
        mode === 'sameName'
          ? 'hidesaverefreshvaluevalue'
          : mode === 'shared'
            ? 'hidesaverefreshvaluehidden'
            : mode === 'hidden'
              ? 'hidesavehidden'
              : 'hidesaverefreshvalue',
      );
      if (mode === 'removedDuringReload') {
        el.querySelectorAll('button')[0].click();
        await flush();
        expect(el.textContent).toBe('hidesavehidden');
      }
      await vi.runAllTimersAsync();
      await flush();
      expect(el.textContent).not.toContain('refresh');
    } finally {
      destroy();
      vi.useRealTimers();
    }
  },
);
