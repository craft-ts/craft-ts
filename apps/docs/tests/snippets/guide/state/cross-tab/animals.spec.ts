// @vitest-environment jsdom
import {
  createCraftInjector,
  craftUse,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵcreateCraftChildInjector } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';

// #region cross-tab
import {
  craftService,
  insertReactOnMutation,
  mutation,
  query,
} from '@craft-ts/core';

// The server of the example: every tab reads and writes the same list.
const server = { animals: ['heron'] };

export const { Animals } = craftService(
  { name: 'animals', providedIn: 'global' },
  function* () {
    const addAnimal = yield* mutation('addAnimal', {
      method: (name: string) => name,
      loader: async ({ params }) => {
        server.animals = [...server.animals, params];
        return params;
      },
    });

    yield* query(
      'animals',
      {
        params: () => 'all',
        loader: async () => server.animals,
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

const tabs: { destroy(): void }[] = [];

function openTab() {
  const injector = ɵcreateCraftChildInjector([], createCraftInjector([]));
  tabs.push(injector);
  return runInCraftContext(injector, () => craftUse(Animals()));
}

const settle = async () => {
  await vi.dynamicImportSettled();
  await new Promise((resolve) => setTimeout(resolve, 400));
};

afterEach(() => {
  for (const tab of tabs.splice(0)) tab.destroy();
});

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
