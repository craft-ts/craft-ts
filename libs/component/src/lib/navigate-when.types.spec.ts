import {
  craftAppConfig,
  craftAwait,
  craftComputed,
  craftException,
  craftRoute,
  craftRoutes,
  craftService,
  craftSignal,
  craftSleep,
  mutation,
  navigate,
  provideCraftRouter,
  query,
  state,
  withProviders,
  type CraftAppMissing,
  type CraftCompiledRoute,
  type CraftNavigateWhenReaction,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { div, main } from './hyperscript';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NavigateWhenTypes: readonly (
      | { path: 'nwt-pay' }
      | { path: 'nwt-login' }
      | { path: 'nwt-thanks/:orderId' }
    )[];
  }
}

const { Checkout, provideCheckout } = craftService(
  { name: 'Checkout', providedIn: 'toProvide' },
  function* () {
    const pay = yield* mutation('pay', {
      method: (amount: number) => amount,
      loader: async () => ({ orderId: 'o1' }),
    });
    yield* craftComputed('paidOrderId', function* () {
      return (yield* pay.value())?.orderId;
    });
  },
);
const { Session } = craftService(
  { name: 'Session', providedIn: 'global' },
  function* () {
    yield* state('isOver', false);
    yield* query('user', {
      params: () => true,
      loader: function* () {
        if (Math.random() > 2) return craftException({ _tag: 'NoUser' });
        return { id: 'u1' };
      },
    });
  },
);

const Page = craftComponent('NwtPage', () => main('Payer'));
const page = loadCraftComponent(async () => Page);

const App = craftComponent('NwtApp', () => div([CraftRouterOutlet()]));
function app<const Routes extends readonly CraftCompiledRoute[]>(
  routes: Routes,
) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(App),
      provideCraftRouter(routes),
    ]),
  );
}

const orderPaid = function* () {
  const orderId = yield* Checkout.paidOrderId();
  return orderId
    ? ({ to: 'nwt-thanks/:orderId', params: { orderId } } as const)
    : undefined;
};

describe('a route that goes away by itself', () => {
  it('reads the services provided on it', () => {
    const { nwtPayRoutes } = craftRoutes('nwtPay', [
      craftRoute('nwt-pay', {
        ...page,
        navigateWhen: { orderPaid },
      }).withProviders(() => [provideCheckout()]),
    ]);
    const config = app(nwtPayRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<never>();
  });

  it('is refused with its path when nobody provides what it reads', () => {
    const { nwtBareRoutes } = craftRoutes('nwtBare', [
      craftRoute('nwt-pay', { ...page, navigateWhen: { orderPaid } }),
    ]);
    const config = app(nwtBareRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toExtend<string>();
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
  });

  it('nor when only one of its branches reads it', () => {
    const { nwtBranchRoutes } = craftRoutes('nwtBranch', [
      craftRoute('nwt-pay', {
        ...page,
        navigateWhen: {
          orderPaid: () => (Math.random() > 2 ? orderPaid() : undefined),
        },
      }),
    ]);
    const config = app(nwtBranchRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toExtend<string>();
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
  });

  it('goes to an address of the application, with its parameters', () => {
    craftRoute('nwt-pay', {
      ...page,
      navigateWhen: {
        // @ts-expect-error no such path
        typo: () => ({ to: 'nwt-thank' }),
        // @ts-expect-error the order is missing
        noParams: () => ({ to: 'nwt-thanks/:orderId' }),
        // @ts-expect-error not the parameter of the path
        otherParam: () => ({ to: 'nwt-thanks/:orderId', params: { id: '1' } }),
        login: function* () {
          return (yield* Session.isOver()) ? { to: 'nwt-login' } : undefined;
        },
      },
    });
  });

  it('may read a value that is loading, but handles its exceptions', () => {
    craftRoute('nwt-pay', {
      ...page,
      navigateWhen: {
        paid: function* () {
          const { orderId } = yield* Checkout.pay.settledValue();
          return { to: 'nwt-thanks/:orderId', params: { orderId } };
        },
        // @ts-expect-error This reaction lets the exception "NoUser" out
        signedIn: function* () {
          yield* Session.user.settledValue();
          return { to: 'nwt-login' };
        },
      },
    });
  });

  it('neither waits nor navigates: it says where to go', () => {
    craftRoute('nwt-pay', {
      ...page,
      navigateWhen: {
        // @ts-expect-error This reaction is synchronous
        waits: function* () {
          yield* craftAwait(async () => 1);
          return { to: 'nwt-login' };
        },
        // @ts-expect-error This reaction calls navigate("login")
        navigates: function* () {
          yield* navigate('login');
          return undefined;
        },
      },
    });
  });

  const paid = craftSignal(false);
  function* delayed() {
    yield* craftSleep(1);
    return { to: 'nwt-login' } as const;
  }

  it('neither waits on one of its branches', () => {
    craftRoute('nwt-pay', {
      ...page,
      navigateWhen: {
        // @ts-expect-error This reaction is synchronous
        conditional: () => (paid() ? delayed() : undefined),
        // @ts-expect-error This reaction is synchronous
        otherAddress: () => (paid() ? delayed() : { to: 'nwt-login' as const }),
        plain: () => (paid() ? { to: 'nwt-login' } : undefined),
      },
    });
  });

  it('nor hides what it reads behind an annotation', () => {
    const annotated: CraftNavigateWhenReaction = function* () {
      return paid() ? yield* delayed() : undefined;
    };
    const checked = function* () {
      return (yield* Session.isOver())
        ? ({ to: 'nwt-login' } as const)
        : undefined;
    } satisfies CraftNavigateWhenReaction;
    craftRoute('nwt-pay', {
      ...page,
      navigateWhen: {
        // @ts-expect-error The type of this reaction hides what it reads
        annotated,
        checked,
      },
    });
  });
});
