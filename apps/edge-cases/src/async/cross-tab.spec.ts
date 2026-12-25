/**
 * `crossTab` : une mutation réussie fait relire la query des autres onglets.
 * Deux injecteurs d'application jouent deux onglets.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  craftUse,
  createCraftInjector,
  insertReactOnMutation,
  mutation,
  provideCraftCrossTabChannel,
  query,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵcreateCraftChildInjector } from '@craft-ts/core/internal';

let channels = 0;
const opened: { destroy(): void }[] = [];

/** Un canal par test : un message en retard ne touche pas le test suivant. */
function openTabs() {
  const name = `edge-cases:${++channels}`;
  const server = { animals: ['heron'], reads: 0 };
  const openTab = () => {
    const injector = ɵcreateCraftChildInjector(
      [provideCraftCrossTabChannel(name)],
      createCraftInjector([]),
    );
    opened.push(injector);
    return runInCraftContext(injector, () => {
      const add = craftUse(
        mutation('addAnimal', {
          method: (animal: string) => animal,
          loader: async ({ params }) => {
            server.animals = [...server.animals, params];
            return params;
          },
        }),
      );
      const list = craftUse(
        query(
          'animals',
          {
            params: () => 'all',
            loader: async () => {
              server.reads++;
              return server.animals;
            },
          },
          insertReactOnMutation(add, {
            reload: { onMutationResolved: true },
            crossTab: true,
          }),
        ),
      );
      return { add, list: () => craftUse(list.value()) };
    });
  };
  return { name, server, first: openTab(), second: openTab() };
}

/** Le canal est chargé à la demande et regroupe les signaux. */
const settle = async () => {
  await vi.dynamicImportSettled();
  await new Promise((resolve) => setTimeout(resolve, 400));
};

afterEach(() => {
  for (const injector of opened.splice(0)) injector.destroy();
});

describe('[MUT] mutations entre onglets', () => {
  it('[MUT-09] une mutation réussie recharge la query d’un autre onglet — query `packages/query-broadcast-client-experimental`', async () => {
    const { first, second } = openTabs();
    await settle();
    first.add.mutate('otter');
    await settle();
    expect(second.list()).toEqual(['heron', 'otter']);
  });

  it('[MUT-10] un message étranger ou mal formé sur le canal est ignoré sans erreur', async () => {
    const { name, server } = openTabs();
    await settle();
    const reads = server.reads;
    const intruder = new BroadcastChannel(name);
    for (const message of [
      null,
      'addAnimal',
      { v: 2, mutation: 'addAnimal' },
      { v: 1, mutation: 'addAnimal', animals: ['wolf'] },
      { v: 1, mutation: 'removeAnimal' },
    ])
      intruder.postMessage(message);
    await settle();
    intruder.close();
    expect(server.reads).toBe(reads);
  });

  it('[MUT-11] un signal reçu n’est jamais republié', async () => {
    const { name, first } = openTabs();
    await settle();
    const heard: unknown[] = [];
    const listener = new BroadcastChannel(name);
    listener.onmessage = ({ data }) => heard.push(data);
    first.add.mutate('otter');
    await settle();
    listener.close();
    expect(heard).toEqual([{ v: 1, mutation: 'addAnimal' }]);
  });

  it('[MUT-12] une rafale de mutations envoie au plus deux signaux', async () => {
    const { name, first } = openTabs();
    await settle();
    const heard: unknown[] = [];
    const listener = new BroadcastChannel(name);
    listener.onmessage = ({ data }) => heard.push(data);
    for (let i = 0; i < 10; i++) {
      first.add.mutate(`otter-${i}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await settle();
    listener.close();
    expect(heard.length).toBeLessThanOrEqual(2);
  });
});
