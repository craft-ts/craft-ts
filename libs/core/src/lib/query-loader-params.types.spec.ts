import { expectTypeOf, it } from 'vitest';
import { query } from './query';

// Type only: never called.
function queries(s: () => string | undefined, n: () => string | null) {
  const p = () => {
    const id = s();
    return id ? { id } : undefined;
  };
  const nullable = () => ({ id: n() });

  query('plain', {
    params: p,
    loader: async ({ params }) => ({ v: params.id }),
  });
  query('generatorLoader', {
    params: p,
    loader: function* ({ params }) {
      return { v: params.id };
    },
  });
  query('identified', {
    params: p,
    identifier: (x) => x.id,
    loader: async ({ params }) => ({ v: params.id }),
  });
  query('generatorParams', {
    params: function* () {
      return p();
    },
    loader: async ({ params }) => ({ v: params.id }),
  });
  query('nullStays', {
    params: nullable,
    loader: async ({ params }) => {
      expectTypeOf(params.id).toEqualTypeOf<string | null>();
      return { v: params.id };
    },
  });
}

it('never types params as undefined in a query loader', () => {
  expectTypeOf(queries).toBeFunction();
});
