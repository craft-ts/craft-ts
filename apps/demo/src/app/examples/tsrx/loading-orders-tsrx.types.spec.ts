import type { PropsOf } from '@craft-ts/component';
import type { Equal, Expect } from 'test-type';
import type { loadingOrders } from '../component/loading-orders';
import type { loadingOrdersTsrx } from './loading-orders-tsrx.tsrx';

type IsAny<T> = 0 extends 1 & T ? true : false;

// Vérifié par `typecheck-spec`. Les noms diffèrent, donc les types aussi :
// l'égalité complète est mesurée par `libs/tsrx/tools/measure-type-equality.mjs`.
export type NotAny = Expect<Equal<IsAny<typeof loadingOrdersTsrx>, false>>;
export type SameProps = Expect<
  Equal<PropsOf<typeof loadingOrdersTsrx>, PropsOf<typeof loadingOrders>>
>;

it('a son critère vérifié par le compilateur de types', () => {
  const proof: [NotAny, SameProps] = [true, true];
  expect(proof).toHaveLength(2);
});
