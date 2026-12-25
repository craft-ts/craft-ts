// Links take the value a path codec decodes. The lookup goes through the route
// registry, which TypeScript 6 and 7 must read alike.
import {
  CraftRouterLink,
  pathParams,
  type CraftRouterNavigationInput,
} from '@craft-ts/core';

const orderId = pathParams('orderId', {
  codec: {
    decode: (value: string) => Number(value),
    encode: (value: number) => `${value}`,
  },
});

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    TypeScript6Check: readonly (
      | { path: 'ts6/:orderId'; pathParams: { orderId: typeof orderId } }
      | { path: 'ts6/:orderId/lines/:lineId' }
    )[];
  }
}

export const parent = CraftRouterLink({
  to: 'ts6/:orderId',
  params: { orderId: 1 },
});

export const child: CraftRouterNavigationInput = {
  to: 'ts6/:orderId/lines/:lineId',
  params: { orderId: 1, lineId: 'a' },
};

// @ts-expect-error the codec decodes a number
export const refused = CraftRouterLink({
  to: 'ts6/:orderId',
  params: { orderId: 'abc' },
});
