// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { craftMethod, craftService, craftUse, state } from '@craft-ts/core';
import { craftComponent } from './component';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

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
