// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import {
  craftMethod,
  craftService,
  craftComputed,
  mutation,
  query,
  insertReactOnMutation,
  settled,
  state,
  withProviders,
} from '@craft-ts/core';
import {
  asyncStateNode,
  div,
  span,
  button,
  pendingNode,
  craftComponent,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';
function* model() {
  yield* state('visible', true, function* ({ set }) {
    yield* craftMethod('hide', () => set(false));
  });
  const save = yield* mutation('save', {
    method: (id: number) => id,
    loader: async ({ params }) => ({ id: params }),
  });
  const users = yield* query(
    'users',
    {
      params: () => true as const,
      loader: async () => {
        await new Promise((r) => setTimeout(r, 100));
        return { label: 'value' };
      },
    },
    insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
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
// Two services declare a source with the same name: one `asyncStateNode` answers
// both, and each keeps its own state. A boundary no longer decides who reloads.
it.each(['sameName', 'control'])(
  'reports the reload of sources that share a name: %s',
  async (mode) => {
    vi.useFakeTimers();
    const root = craftComponent('review' + mode, function* () {
      const a = yield* A();
      const b = yield* B();
      const visible = b.visible;
      return div([
        slotted(
          asyncStateNode([a.save, b.save], { loading: () => span('saving') }),
        ),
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
        slotted(
          asyncStateNode([a.users, b.users], {
            loading: () => span('waiting'),
            reloading: () => span('refresh'),
          }),
        ),
        div(
          mode === 'sameName'
            ? [span(a.label), span(b.label)]
            : [span(b.label)],
        ).pipe(pendingNode()),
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
        mode === 'sameName' ? 'hidesavevaluevalue' : 'hidesavevalue',
      );
      el.querySelectorAll('button')[1].click();
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(el.textContent).toBe(
        mode === 'sameName'
          ? 'hidesaverefreshvaluevalue'
          : 'hidesaverefreshvalue',
      );
      await vi.runAllTimersAsync();
      await flush();
      expect(el.textContent).not.toContain('refresh');
    } finally {
      destroy();
      vi.useRealTimers();
    }
  },
);
