import {
  craftAppConfig,
  craftAwait,
  craftComputed,
  craftException,
  craftMethod,
  craftRoute,
  craftRoutes,
  craftService,
  craftSignal,
  craftSleep,
  deepYieldable,
  navigate,
  parentRoute,
  provideCraftRouter,
  query,
  state,
  withProviders,
  type ComponentDepsOf,
  type CraftAppMissing,
  type CraftCompiledRoute,
  type CraftNavigationHandler,
  type CraftNavigationsOf,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { handleNavigations } from './handle-navigations';
import { a, button, div, ul } from './hyperscript';
import { renameNavigations } from './rename-navigations';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NavigationServices: readonly (
      | { path: 'svc-login' }
      | { path: 'svc-product/:productId' }
      | { path: 'svc-formula/:productId' }
    )[];
  }
}

interface Product {
  readonly id: string;
  readonly kind: 'simple' | 'formula';
  readonly name: string;
}
interface OpenProductData {
  productId: string;
  kind: Product['kind'];
}

const { ProductView, provideProductView } = craftService(
  { name: 'ProductView', providedIn: 'toProvide' },
  function* () {
    const product = yield* state('product', undefined as Product | undefined);
    const products = yield* state('products', [] as readonly Product[]);
    yield* craftComputed('openProductData', function* () {
      const current = yield* product();
      return current && { productId: current.id, kind: current.kind };
    });
    yield* craftComputed('cards', function* () {
      return (yield* products()).map((item) => ({
        product: item,
        openProductData: { productId: item.id, kind: item.kind },
      }));
    });
  },
);
const { Session } = craftService(
  { name: 'Session', providedIn: 'global' },
  function* () {
    yield* state('isSignedIn', false);
  },
);
const { Access, provideAccess } = craftService(
  { name: 'Access', providedIn: 'toProvide' },
  function* () {
    yield* state('isOpen', false);
  },
);
const { Account } = craftService(
  { name: 'Account', providedIn: 'global' },
  function* () {
    const user = yield* query('user', {
      params: () => true,
      loader: function* () {
        if (Math.random() > 2) return craftException({ _tag: 'NoUser' });
        return { id: 'u1' };
      },
    });
    yield* craftComputed('userId', function* () {
      return (yield* user.settledValue()).id;
    });
    yield* craftComputed('maybeUserId', function* () {
      return (yield* user.value())?.id;
    });
  },
);

const Page = craftComponent('SvcPage', () =>
  div([a('openProduct', { data: ProductView.openProductData }, 'Voir')]),
);
const List = craftComponent('SvcList', () =>
  ul(
    forNode(
      deepYieldable(ProductView.cards),
      { track: (card) => card.product.id },
      (card) =>
        a('openProduct', { data: card.openProductData }, card.product.name),
    ),
  ),
);

type DataOf<Component> =
  CraftNavigationsOf<Component> extends {
    openProduct: (data: infer Data) => unknown;
  }
    ? Data
    : never;

const App = craftComponent('App', () => div([CraftRouterOutlet()]));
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

describe('the data of a link comes from a service', () => {
  it('with its exact type, and the need of the service', () => {
    expectTypeOf<DataOf<typeof Page>>().toEqualTypeOf<OpenProductData>();
    expectTypeOf<DataOf<typeof List>>().toEqualTypeOf<OpenProductData>();
    expectTypeOf<
      keyof ComponentDepsOf<typeof Page>['missingProvider']
    >().toEqualTypeOf<'ProductView' | 'navigation:openProduct'>();
    expectTypeOf<
      keyof ComponentDepsOf<typeof List>['missingProvider']
    >().toEqualTypeOf<'ProductView' | 'navigation:openProduct'>();
  });
});

describe('an answer written in the route', () => {
  it('needs no type and no `as const`', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        openProduct: ({ productId, kind }) =>
          kind === 'formula'
            ? { to: 'svc-formula/:productId', params: { productId } }
            : { to: 'svc-product/:productId', params: { productId } },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => List),
      handleNavigations: {
        openProduct: function* ({ productId }) {
          expectTypeOf(productId).toEqualTypeOf<string>();
          const signedIn = yield* Session.isSignedIn();
          expectTypeOf(signedIn).toEqualTypeOf<boolean>();
          return signedIn
            ? { to: 'svc-product/:productId', params: { productId } }
            : { to: 'svc-login' };
        },
      },
    });
  });
  it('has its address and its params checked in each branch', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error no route has the first path
        openProduct: ({ productId, kind }) =>
          kind === 'formula'
            ? { to: 'svc-nowhere/:productId', params: { productId } }
            : { to: 'svc-product/:productId', params: { productId } },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error the param is named productId
        openProduct: function* ({ productId }) {
          return (yield* Session.isSignedIn())
            ? { to: 'svc-product/:productId', params: { id: productId } }
            : { to: 'svc-login' };
        },
      },
    });
  });
});

describe('an answer reads services', () => {
  const answerWithAccess = {
    openProduct: function* ({ productId }: OpenProductData) {
      return (yield* Access.isOpen())
        ? ({ to: 'svc-product/:productId', params: { productId } } as const)
        : ({ to: 'svc-login' } as const);
    },
  };
  it('global, of its route or of a parent route', () => {
    const { ownRoutes } = craftRoutes('own', [
      craftRoute('own', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: answerWithAccess,
      }).withProviders(() => [provideProductView(), provideAccess()]),
    ]);
    const own = app(ownRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof own>>().toBeNever();

    const { childRoutes } = craftRoutes('child', [
      craftRoute('child', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: answerWithAccess,
      }),
    ]);
    const { parentRoutes } = craftRoutes('parent', [
      craftRoute('parent', {
        ...loadCraftComponent(async () => App),
        loadChildren: async () => childRoutes,
      }).withProviders(() => [provideProductView(), provideAccess()]),
    ]);
    const parent = app(parentRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof parent>>().toBeNever();
  });
  it('and the path of the one nobody provides is given', () => {
    const { ownRoutes } = craftRoutes('own', [
      craftRoute('own', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: answerWithAccess,
      }).withProviders(() => [provideProductView()]),
    ]);
    const own = app(ownRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof own>
    >().toEqualTypeOf<'Missing provider for the Access service in path: "own". Fix: withProviders(() => [provideAccess()])'>();
  });
  it('in the answer of a parent route too', () => {
    const { childRoutes } = craftRoutes('child', [
      craftRoute('child', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: { openProduct: parentRoute },
      }).withProviders(() => [provideAccess()]),
    ]);
    // What the child provides is below the answer: it does not reach it.
    const { parentRoutes } = craftRoutes('parent', [
      craftRoute('parent', {
        ...loadCraftComponent(async () => App),
        children: childRoutes.toRoutes(),
        handleNavigations: answerWithAccess,
      }).withProviders(() => [provideProductView()]),
    ]);
    const parent = app(parentRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof parent>
    >().toEqualTypeOf<'Missing provider for the Access service in path: "parent". Fix: withProviders(() => [provideAccess()])'>();
  });
  it('like the one a guard reads, whatever the page itself needs', () => {
    const { guardedRoutes } = craftRoutes('guarded', [
      craftRoute('guarded', {
        ...loadCraftComponent(async () => App),
        canActivate: function* () {
          return yield* Access.isOpen();
        },
      }),
    ]);
    const guarded = app(guardedRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof guarded>
    >().toEqualTypeOf<'Missing provider for the Access service in path: "guarded". Fix: withProviders(() => [provideAccess()])'>();
  });
  it('and in the answer of a component', () => {
    const Layout = craftComponent('SvcLayout', () =>
      handleNavigations(Page(), {
        openProduct: function* ({ productId }) {
          return (yield* Access.isOpen())
            ? { to: 'svc-product/:productId', params: { productId } }
            : { to: 'svc-login' };
        },
      }),
    );
    const { layoutRoutes } = craftRoutes('layout', [
      craftRoute('layout', {
        ...loadCraftComponent(async () => Layout),
      }).withProviders(() => [provideProductView()]),
    ]);
    const layout = app(layoutRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof layout>
    >().toEqualTypeOf<'Missing provider for the Access service in path: "layout". Fix: withProviders(() => [provideAccess()])'>();
  });
});

describe('an answer that may raise an exception', () => {
  it('is refused: nobody is there to handle it', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer lets the exception "NoUser" out.
        openProduct: function* () {
          const productId = yield* Account.userId();
          return { to: 'svc-product/:productId', params: { productId } };
        },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer lets the exception "NoUser" out.
        openProduct: function* () {
          const { user } = yield* Account();
          const { id: productId } = yield* user.settledValue();
          return { to: 'svc-product/:productId', params: { productId } };
        },
      },
    });
    handleNavigations(Page(), {
      // @ts-expect-error This answer lets the exception "NoUser" out.
      openProduct: function* () {
        const productId = yield* Account.userId();
        return { to: 'svc-product/:productId', params: { productId } };
      },
    });
  });
  it('unless it answers for the missing value', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        openProduct: function* () {
          const productId = yield* Account.maybeUserId();
          return productId
            ? { to: 'svc-product/:productId', params: { productId } }
            : { to: 'svc-login' };
        },
      },
    });
  });
});

describe('an answer that waits', () => {
  const { Offers, provideOffers } = craftService(
    { name: 'Offers', providedIn: 'toProvide' },
    function* () {
      const offer = yield* query('offer', {
        params: () => true,
        loader: async () => ({ productId: 'p1' }),
      });
      yield* craftComputed('settledId', function* () {
        return (yield* offer.settledValue()).productId;
      });
      yield* craftComputed('knownId', function* () {
        return (yield* offer.value())?.productId;
      });
    },
  );

  it('for a loading value is refused, however it reads it', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer waits for "offer".
        openProduct: function* () {
          const { productId } = yield* Offers.offer.settledValue();
          return { to: 'svc-product/:productId', params: { productId } };
        },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer waits for "offer".
        openProduct: function* () {
          const { offer } = yield* Offers();
          const { productId } = yield* offer.settledValue();
          return { to: 'svc-product/:productId', params: { productId } };
        },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer waits for "offer".
        openProduct: function* () {
          const productId = yield* Offers.settledId();
          return { to: 'svc-product/:productId', params: { productId } };
        },
      },
    });
    handleNavigations(Page(), {
      // @ts-expect-error This answer waits for "offer".
      openProduct: function* () {
        const productId = yield* Offers.settledId();
        return { to: 'svc-product/:productId', params: { productId } };
      },
    });
  });

  it('for a promise or a delay is refused, even with its failure handled', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer is synchronous.
        openProduct: function* ({ productId }) {
          const id = yield* craftAwait(Promise.resolve(productId));
          return { to: 'svc-product/:productId', params: { productId: id } };
        },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer is synchronous.
        openProduct: function* ({ productId }) {
          yield* craftSleep(10);
          return { to: 'svc-product/:productId', params: { productId } };
        },
      },
    });
  });

  it('is accepted once it answers for the missing value', () => {
    const { offerRoutes } = craftRoutes('offer', [
      craftRoute('a', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          openProduct: function* () {
            const productId = yield* Offers.knownId();
            return productId
              ? { to: 'svc-product/:productId', params: { productId } }
              : { to: 'svc-login' };
          },
        },
      }).withProviders(() => [provideProductView(), provideOffers()]),
    ]);
    const config = app(offerRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
  });
});

describe('an answer with several forms has each of them checked', () => {
  const signedIn = craftSignal(true);
  const opens = ({ productId }: OpenProductData) =>
    ({ to: 'svc-product/:productId', params: { productId } }) as const;
  function* delayed(data: OpenProductData) {
    yield* craftSleep(2);
    return opens(data);
  }
  function* failing(data: OpenProductData) {
    yield* Account.userId();
    return opens(data);
  }
  function* reading(data: OpenProductData) {
    return (yield* Access.isOpen()) ? opens(data) : opens(data);
  }

  it('an address or a wait, whatever the order', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer is synchronous.
        openProduct: (data) => (signedIn() ? opens(data) : delayed(data)),
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer is synchronous.
        openProduct: (data) => (signedIn() ? delayed(data) : reading(data)),
      },
    });
    handleNavigations(Page(), {
      // @ts-expect-error This answer is synchronous.
      openProduct: (data) => (signedIn() ? opens(data) : delayed(data)),
    });
  });

  it('an address or an exception', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error This answer lets the exception "NoUser" out.
        openProduct: (data) => (signedIn() ? opens(data) : failing(data)),
      },
    });
  });

  it('and what each reads is a need', () => {
    const { formRoutes } = craftRoutes('form', [
      craftRoute('a', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          openProduct: (data) => (signedIn() ? opens(data) : reading(data)),
        },
      }).withProviders(() => [provideProductView()]),
    ]);
    const config = app(formRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'Missing provider for the Access service in path: "a". Fix: withProviders(() => [provideAccess()])'>();
  });
});

describe('an answer that hides what it reads is refused', () => {
  const annotated: CraftNavigationHandler<OpenProductData> = function* (data) {
    yield* craftSleep(2);
    return {
      to: 'svc-product/:productId',
      params: { productId: data.productId },
    };
  };
  const satisfying = (({ productId }) => ({
    to: 'svc-product/:productId',
    params: { productId },
  })) satisfies CraftNavigationHandler<OpenProductData>;

  it('by an annotation, on the route and in a component', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error This answer hides what it reads.
      handleNavigations: { openProduct: annotated },
    });
    // @ts-expect-error This answer hides what it reads.
    handleNavigations(Page(), { openProduct: annotated });
  });

  it('but not one checked with satisfies', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: { openProduct: satisfying },
    });
    handleNavigations(Page(), { openProduct: satisfying });
  });
});

describe('a service that navigates from above the answer is refused', () => {
  it('global, or provided at the root', () => {
    // @ts-expect-error navigate in a service above the routes
    craftService({ name: 'G1', providedIn: 'global' }, function* () {
      yield* craftMethod('leave', function* () {
        yield* navigate('leave');
      });
    });
    // @ts-expect-error in the method of a state too
    craftService({ name: 'G2', providedIn: 'global' }, function* () {
      yield* state('step', 0, function* () {
        yield* craftMethod('leave', function* () {
          yield* navigate('leave');
        });
      });
    });
    craftService(
      { name: 'G3', providedIn: 'manuallyProvidedAtRoot' },
      // @ts-expect-error navigate in a service above the routes
      function* () {
        yield* craftMethod('leave', function* () {
          yield* navigate('leave');
        });
      },
    );
  });

  const { Checkout, provideCheckout } = craftService(
    { name: 'Checkout', providedIn: 'toProvide' },
    function* () {
      yield* craftMethod('leave', function* () {
        yield* navigate('leave');
      });
    },
  );
  const Pay = craftComponent('Pay', function* () {
    return button(
      'pay',
      { type: 'button', click: (yield* Checkout()).leave },
      'Pay',
    );
  });

  it('provided above the component that answers', () => {
    handleNavigations(Pay(), {
      // @ts-expect-error The service "Checkout" is provided above this answer
      leave: () => ({ to: 'svc-login' }),
    });
  });
  it('provided above the rename of what it asks, answered here or not', () => {
    // @ts-expect-error The service "Checkout" is provided above this new name
    Pay().pipe(renameNavigations({ leave: 'exit' }));
    handleNavigations(
      // @ts-expect-error The service "Checkout" is provided above this new name
      Pay().pipe(renameNavigations({ leave: 'exit' })),
      { exit: () => ({ to: 'svc-login' }) },
    );
    // Without holding the service first.
    const Shortcut = craftComponent('Shortcut', () =>
      button({ type: 'button', click: Checkout.leave }, 'Pay'),
    );
    // @ts-expect-error The service "Checkout" is provided above this new name
    div([Shortcut()]).pipe(renameNavigations({ leave: 'exit' }));
  });
  it('but a rename above the service, or of another name, is accepted', () => {
    const PayAlone = Pay.pipe(withProviders(() => [provideCheckout()]));
    handleNavigations(PayAlone().pipe(renameNavigations({ leave: 'exit' })), {
      exit: () => ({ to: 'svc-login' }),
    });
    div([Pay(), a('help', {}, 'Aide')]).pipe(
      renameNavigations({ help: 'openHelp' }),
    );
  });
  it('but not below it, nor on the route', () => {
    const PayAlone = Pay.pipe(withProviders(() => [provideCheckout()]));
    handleNavigations(PayAlone(), { leave: () => ({ to: 'svc-login' }) });
    craftRoute('a', {
      ...loadCraftComponent(async () => Pay),
      handleNavigations: { leave: () => ({ to: 'svc-login' }) },
    }).withProviders(() => [provideCheckout()]);
  });
});
