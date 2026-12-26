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
  CraftHttpClient,
  craftService,
  insertReactOnMutation,
  mutation,
  query,
} from '@craft-ts/core';

export const { Animals } = craftService(
  { name: 'animals', providedIn: 'global' },
  function* () {
    const addAnimal = yield* mutation('addAnimal', {
      method: (name: string) => name,
      loader: function* ({ params: name }) {
        return yield* CraftHttpClient.post(({ response }) => ({
          url: '/api/animals',
          payload: { name },
          success: response<{ name: string }>(),
        }));
      },
    });

    yield* query(
      'animals',
      {
        params: () => 'all',
        loader: function* () {
          return yield* CraftHttpClient.get(({ response }) => ({
            url: '/api/animals',
            success: response<string[]>(),
          }));
        },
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

/** One server for every tab of the example. */
function serveAnimals() {
  const animals = ['heron'];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      if (init?.method !== 'POST') return Response.json(animals);
      const { name } = JSON.parse(String(init.body)) as { name: string };
      animals.push(name);
      return Response.json({ name });
    }),
  );
  onTestFinished(() => void vi.unstubAllGlobals());
}

describe('crossTab', () => {
  it('reads again the query of the other tab', async () => {
    serveAnimals();
    const first = openTab();
    const second = openTab();
    await settle();

    first.addAnimal.mutate('otter');
    await settle();

    expect(craftUse(second.animals.value())).toEqual(['heron', 'otter']);
  });
});
