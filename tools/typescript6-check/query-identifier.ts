// A `query` with an `identifier` used to exceed the union size limit of
// TypeScript 6 (TS2590), in a component or not. TypeScript 7 accepts it, so
// only this check sees a regression.
import { craftMethod, query } from '@craft-ts/core';
import { craftComponent, div, p } from '@craft-ts/component';

type User = { id: string; name: string };
const load = (id: string): User => ({ id, name: 'Ada' });

export const AsyncLoader = craftComponent('AsyncLoader', function* () {
  yield* query('user', {
    params: () => ({ id: '1' }),
    identifier: (params) => params.id,
    loader: async ({ params }) => load(params.id),
  });
  return div([p('users')]);
});

export const GeneratorLoader = craftComponent('GeneratorLoader', function* () {
  yield* query('user', {
    params: () => ({ id: '1' }),
    identifier: (params) => params.id,
    loader: function* ({ params }) {
      return load(params.id);
    },
  });
  return div([p('users')]);
});

export const WithInsertion = craftComponent('WithInsertion', function* () {
  yield* query(
    'user',
    {
      params: () => ({ id: '1' }),
      identifier: (params) => params.id,
      loader: function* ({ params }) {
        return load(params.id);
      },
    },
    function* ({ resourceById }) {
      yield* craftMethod('resources', () => resourceById);
    },
  );
  return div([p('users')]);
});

export const WithMethod = craftComponent('WithMethod', function* () {
  yield* query('user', {
    method: (id: string) => ({ id }),
    identifier: (params) => params.id,
    loader: function* ({ params }) {
      return load(params.id);
    },
  });
  return div([p('users')]);
});

export function* outsideAComponent() {
  return yield* query('user', {
    params: () => ({ id: '1' }),
    identifier: (params) => params.id,
    loader: async ({ params }) => load(params.id),
  });
}
