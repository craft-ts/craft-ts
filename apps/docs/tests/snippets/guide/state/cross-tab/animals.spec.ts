// @vitest-environment jsdom
import {
  createCraftInjector,
  craftUse,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵcreateCraftChildInjector } from '@craft-ts/core/internal';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

// #region cross-tab
import {
  craftService,
  insertReactOnMutation,
  mutation,
  query,
} from '@craft-ts/core';
import { api } from './fake-server';

export const { Animals } = craftService(
  { name: 'animals', providedIn: 'global' },
  function* () {
    const addAnimal = yield* mutation('addAnimal', {
      method: (name: string) => name,
      loader: async ({ params }) => api.add(params),
    });

    yield* query(
      'animals',
      {
        params: () => 'all',
        loader: async () => api.list(),
      },
      insertReactOnMutation(addAnimal, {
        reload: { onMutationResolved: true },
        // Another tab resolved `addAnimal`: this query reads again here too.
        crossTab: true,
      }),
    );
  },
);
// #endregion cross-tab

function openTab() {
  const injector = ɵcreateCraftChildInjector([], createCraftInjector([]));
  onTestFinished(() => injector.destroy());
  return runInCraftContext(injector, () => craftUse(Animals()));
}

const settle = async () => {
  await vi.dynamicImportSettled();
  await new Promise((resolve) => setTimeout(resolve, 400));
};

describe('crossTab', () => {
  it('reads again the query of the other tab', async () => {
    const first = openTab();
    const second = openTab();
    await settle();

    first.addAnimal.mutate('otter');
    await settle();

    expect(craftUse(second.animals.value())).toEqual(['heron', 'otter']);
  });
});
