import { button, craftComponent, main } from '@craft-ts/component';
import {
  craftComputed,
  craftService,
  mutation,
  pathParams,
} from '@craft-ts/core';

export const productIdPathParam = pathParams('productId');

// #region basket
export const { Basket, provideBasket } = craftService(
  { name: 'Basket', providedIn: 'toProvide' },
  function* () {
    const add = yield* mutation('add', {
      method: (productId: string) => productId,
      loader: async ({ params: productId }) => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { productId };
      },
    });
    yield* craftComputed('addedProductId', function* () {
      return (yield* add.value())?.productId;
    });
  },
);
// #endregion basket

export const ProductPage = craftComponent('ProductPage', function* () {
  const productId = yield* productIdPathParam();
  return main([
    button(
      'add',
      {
        type: 'button',
        *click() {
          yield* Basket.add.mutate(yield* productId());
        },
      },
      'Add',
    ),
  ]);
});
