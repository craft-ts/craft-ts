import { craftService, insertQueryCache, query } from '../craft-runtime';

export const { Users } = craftService(
  { name: 'Users', providedIn: 'global' },
  function* () {
    yield* query(
      'leaked',
      {},
      insertQueryCache({ key: 'user', storeName: 'app' }),
    );
  },
);
