import { craftService, insertQueryCache, query } from '../craft-runtime';

export const { Users } = craftService(
  { name: 'Users', providedIn: 'global' },
  function* () {
    // In memory only: no identity, so no craftUnique is required.
    yield* query('fresh', {}, insertQueryCache());
    yield* query(
      'cached',
      {},
      insertQueryCache({ staleTime: 60_000, gcTime: 300_000 }),
    );
  },
);
