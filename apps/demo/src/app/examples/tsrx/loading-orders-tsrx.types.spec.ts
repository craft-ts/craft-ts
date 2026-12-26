import type { Equal, Expect } from 'test-type';
import type { loadingOrders as hyperscript } from '../component/loading-orders';
import type { loadingOrders as tsrx } from './loading-orders-tsrx.tsrx';

type IsAny<T> = 0 extends 1 & T ? true : false;

// Vérifié par `typecheck-spec` : une inégalité casse la compilation.
export type NotAny = Expect<Equal<IsAny<typeof tsrx>, false>>;
export type SameAsHyperscript = Expect<Equal<typeof tsrx, typeof hyperscript>>;

it('a son critère vérifié par le compilateur de types', () => {
  const proof: [NotAny, SameAsHyperscript] = [true, true];
  expect(proof).toHaveLength(2);
});
