// @vitest-environment jsdom
import { expect, it } from 'vitest';
import {
  craftMethod,
  craftService,
  craftUse,
  mutation,
  state,
} from '@craft-ts/core';
import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  p,
  pendingNode,
  type Input,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

it('names the component whose body writes a state its parent also reads', async () => {
  // A cap above the guard's: without it the test would hang, not fail.
  const HARD_STOP = 500;
  let renders = 0;
  const { RenderCycleStore } = craftService(
    { name: 'RenderCycleStore', providedIn: 'global' },
    function* () {
      yield* state('visits', 0, function* ({ set }) {
        yield* craftMethod('to', (value: number) => set(value));
      });
    },
  );
  const RenderCycleChild = craftComponent('RenderCycleChild', function* () {
    const store = yield* RenderCycleStore();
    const visits = yield* store.visits();
    if (++renders < HARD_STOP) yield* store.visits.to(visits + 1);
    return p('child');
  });
  let write!: (value: number) => void;
  const RenderCycleParent = craftComponent('RenderCycleParent', function* () {
    const store = yield* RenderCycleStore();
    write = (value) => craftUse(store.visits.to(value));
    const visits = yield* store.visits();
    return div([RenderCycleChild({}), p(`visits ${visits}`)]);
  });

  const view = await renderCraftComponent(RenderCycleParent);

  expect(() => write(100)).toThrow(/RenderCycleChild/);
  expect(renders).toBeLessThan(HARD_STOP);

  // The rest of the page is alive.
  write(7);
  expect(view.element.textContent).toContain('visits 7');
  view.destroy();
});

it('renders a list row holding an asyncStateNode once per change of its item', async () => {
  let renders = 0;
  const { RowCycleStore } = craftService(
    { name: 'RowCycleStore', providedIn: 'global' },
    function* () {
      yield* state('rows', [{ key: 1 }], function* ({ set }) {
        yield* craftMethod('to', (rows: { key: number }[]) => set(rows));
      });
      yield* mutation('save', {
        method: (key: number) => ({ key }),
        loader: async ({ params }) => `saved ${params.key}`,
      });
    },
  );
  const RowCycleItem = craftComponent(
    'RowCycleItem',
    function* (inputs: { rowKey: Input<number> }) {
      const key = yield* inputs.rowKey();
      renders++;
      return div([
        p(`row ${key}`),
        slotted(
          asyncStateNode(RowCycleStore.save, {
            idle: () => p('idle'),
            loading: () => p('saving'),
          }),
        ),
        div([p(RowCycleStore.save.settledValue)]).pipe(pendingNode()),
      ]);
    },
  );
  let write!: (rows: { key: number }[]) => void;
  const RowCycleList = craftComponent('RowCycleList', function* () {
    const store = yield* RowCycleStore();
    write = (rows) => craftUse(store.rows.to(rows));
    return div([
      forNode(RowCycleStore.rows, { track: (row) => row.key }, (row) =>
        RowCycleItem({
          rowKey: function* () {
            return (yield* row()).key;
          },
        }),
      ),
    ]);
  });

  const view = await renderCraftComponent(RowCycleList);
  expect(renders).toBe(1);

  // Same key, new object: what a `craftComputed` mapping the rows gives.
  write([{ key: 1 }]);
  expect(renders).toBe(2);
  expect(view.element.textContent).toContain('row 1');
  expect(view.element.textContent).toContain('idle');
  view.destroy();
});
