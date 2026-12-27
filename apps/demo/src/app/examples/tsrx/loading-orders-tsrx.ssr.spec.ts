// @vitest-environment node
import { renderToString } from '@craft-ts/component';
import { provideAsyncTimings, provideCraftSsrPolicy } from '@craft-ts/core';
import { expect, it } from 'vitest';
import { loadingOrders } from '../component/loading-orders';
import { loadingOrdersTsrx } from './loading-orders-tsrx.tsrx';

// Ce que la route fournirait : le serveur attend les commandes.
const providers = () => [
  provideAsyncTimings({ after: 0, minimum: 0 }),
  provideCraftSsrPolicy({ mode: 'block' }),
];

it('rend côté serveur le même HTML que la page hyperscript', async () => {
  const expected = await renderToString(loadingOrders, {
    providers: providers(),
  });
  const actual = await renderToString(loadingOrdersTsrx, {
    providers: providers(),
  });

  // Les commandes sont bien dans le HTML : on ne compare pas deux chargements.
  expect(expected).toContain('4821');
  expect(expected).not.toContain('Chargement des commandes…');
  console.log(
    `HTML serveur : ${actual.length} / ${expected.length} caractères`,
  );
  // Deux écarts attendus, et eux seuls. Le nom du composant, puis la clé de la
  // boucle : un bloc `for` est nommé d'après sa source, et la page `.tsrx` écrit
  // `deepYieldable(...)` pour lire `order.customer`, là où l'original itère sur
  // `settledValue`. Serveur et client d'une même page calculent la même clé ;
  // `libs/tsrx/tools/measure-hydration.mjs` le vérifie dans un navigateur.
  expect(actual).toContain('loadingOrdersTsrx');
  expect(expected).toContain('for%3AsettledValue');
  expect(expected).not.toContain('for%3Adeep-yieldable');
  expect(actual).toContain('for%3Adeep-yieldable');
  expect(actual).not.toContain('for%3AsettledValue');
  expect(
    actual
      .replaceAll('loadingOrdersTsrx', 'loadingOrders')
      .replaceAll('for%3Adeep-yieldable', 'for%3AsettledValue'),
  ).toBe(expected);
});
