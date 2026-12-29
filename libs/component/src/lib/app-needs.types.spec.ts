import {
  abstract,
  craftAppConfig,
  craftException,
  craftExceptionHandler,
  craftExpose,
  craftRoute,
  craftRoutes,
  craftRouteTarget,
  craftService,
  CraftRouter,
  provideAppStart,
  provideCraftLoading,
  provideCraftRouter,
  provideCraftSsrPolicy,
  provideRouteLoadErrorComponent,
  provideRouteLoadRetry,
  withErrorComponent,
  withPendingComponent,
  withProviders,
  withRouteLoadError,
  withTransitionTimings,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';
import { bootstrapCraft } from './bootstrap';
import {
  loadCraftComponent,
  provideCraftGlobalErrorComponent,
  provideCraftPendingComponent,
  provideCraftRootComponent,
  provideCraftRouteLoadErrorComponent,
} from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { div, p } from './hyperscript';
import { hydrateCraft } from './hydrate';
import { renderCraft } from './server-render';
import { startCraft } from './start';
import type { CraftComponent, Input } from './types';

// The call that starts an application checks every route, every screen and the
// root component. No file states a proof. Each case is accepted once and
// refused once.

const { Cart, provideCart } = craftService(
  { name: 'cart', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('value', 1);
  },
);
const { provideOther } = craftService(
  { name: 'other', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('value', 1);
  },
);

const Page = craftComponent('Page', () => p(Cart.value));
const Plain = craftComponent('Plain', () => p('plain'));
const Detail = craftComponent('Detail', (inputs: { id: Input<string> }) =>
  p(inputs.id),
);
const Links = craftComponent('Links', function* () {
  const router = yield* CraftRouter();
  return p(router.url);
});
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

const withCart = withProviders(() => [provideCart()]);

type MissingCart<Where extends string> =
  `Missing provider for the cart service in ${Where}. Fix: withProviders(() => [provideCart()])`;

const { cartRoutes } = craftRoutes('cart', [
  craftRoute('cart', { ...loadCraftComponent(async () => Page) }),
]);
const { plainRoutes } = craftRoutes('plain', [
  craftRoute('plain', { ...loadCraftComponent(async () => Plain) }),
]);

describe('the services of a page', () => {
  it('refuses a page whose service nobody provides', () => {
    const config = app(cartRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'path: "cart"'>
    >();
    // The call itself refuses it.
    // @ts-expect-error nobody provides the cart
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts the service from the route, the app, a parent or the root', () => {
    const { ownRoutes } = craftRoutes('own', [
      craftRoute('cart', {
        ...loadCraftComponent(async () => Page),
      }).withProviders(() => [provideCart()]),
    ]);
    const { parentRoutes } = craftRoutes('parent', [
      craftRoute('shop', {
        ...loadCraftComponent(async () => App),
        loadChildren: async () => cartRoutes,
      }).withProviders(() => [provideCart()]),
    ]);
    const Root = App.pipe(withProviders(() => [provideCart()]));
    const byRoute = app(ownRoutes.toRoutes());
    const byApp = app(cartRoutes.toRoutes()).pipe(withCart);
    const byParent = app(parentRoutes.toRoutes());
    const byRoot = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(Root),
        provideCraftRouter(cartRoutes.toRoutes()),
      ]),
    );
    expectTypeOf<CraftAppMissing<typeof byRoute>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof byApp>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof byParent>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof byRoot>>().toBeNever();
    const start = () => [
      bootstrapCraft({ config: byRoute }),
      bootstrapCraft({ config: byApp }),
      bootstrapCraft({ config: byParent }),
      bootstrapCraft({ config: byRoot }),
    ];
    void start;
  });

  it('is not silenced by a provider that names no service', () => {
    // `provideRouteLoadRetry(...)` is a plain provider: it proves nothing, and
    // hides neither what is missing nor what is provided beside it.
    const retry = { attempts: 3, delayMs: 1 };
    const { withoutRoutes } = craftRoutes('without', [
      craftRoute('cart', {
        ...loadCraftComponent(async () => Page),
      }).withProviders(() => [provideRouteLoadRetry(retry)]),
    ]);
    const { besideRoutes } = craftRoutes('beside', [
      craftRoute('cart', {
        ...loadCraftComponent(async () => Page),
      }).withProviders(() => [provideRouteLoadRetry(retry), provideCart()]),
    ]);
    const without = app(withoutRoutes.toRoutes());
    const beside = app(besideRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof without>>().toEqualTypeOf<
      MissingCart<'path: "cart"'>
    >();
    expectTypeOf<CraftAppMissing<typeof beside>>().toBeNever();
  });

  it('does not trust a root component that may not provide the service', () => {
    const flag = Math.random() > 2;
    const Root = App.pipe(withProviders(() => (flag ? [provideCart()] : [])));
    const config = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(Root),
        provideCraftRouter(cartRoutes.toRoutes()),
      ]),
    );
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'path: "cart"'>
    >();
  });
});

describe('a provider that may be left out', () => {
  const flag = Math.random() > 2;
  const page = () => ({ ...loadCraftComponent(async () => Page) });

  it('does not count on a route, however the list is written', () => {
    const { branchesRoutes } = craftRoutes('branches', [
      craftRoute('cart', page()).withProviders(() =>
        flag ? [provideCart()] : [],
      ),
    ]);
    const { memberRoutes } = craftRoutes('member', [
      craftRoute('cart', page()).withProviders(() => [
        flag ? provideCart() : [],
      ]),
    ]);
    const { spreadRoutes } = craftRoutes('spread', [
      craftRoute('cart', page()).withProviders(() => [
        ...(flag ? [provideCart()] : []),
      ]),
    ]);
    const { otherRoutes } = craftRoutes('other', [
      craftRoute('cart', page()).withProviders(() => [
        flag ? provideCart() : provideOther(),
      ]),
    ]);
    const branches = app(branchesRoutes.toRoutes());
    const member = app(memberRoutes.toRoutes());
    const spread = app(spreadRoutes.toRoutes());
    const other = app(otherRoutes.toRoutes());
    type Missing = MissingCart<'path: "cart"'>;
    expectTypeOf<CraftAppMissing<typeof branches>>().toEqualTypeOf<Missing>();
    expectTypeOf<CraftAppMissing<typeof member>>().toEqualTypeOf<Missing>();
    expectTypeOf<CraftAppMissing<typeof spread>>().toEqualTypeOf<Missing>();
    expectTypeOf<CraftAppMissing<typeof other>>().toEqualTypeOf<Missing>();
  });

  it('is not passed on to the child routes', () => {
    const { shopRoutes } = craftRoutes('shop', [
      craftRoute('shop', {
        ...loadCraftComponent(async () => App),
        loadChildren: async () => cartRoutes,
      }).withProviders(() => (flag ? [provideCart()] : [])),
    ]);
    const config = app(shopRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'path: "shop/cart"'>
    >();
  });

  it('counts when every branch provides the service', () => {
    const { Price, providePrice } = craftService(
      { name: 'price', providedIn: 'abstract' },
      abstract<{ value: number }>(),
    );
    const Priced = craftComponent('Priced', function* () {
      const price = yield* Price();
      return p(String(price.value));
    });
    const one = () =>
      providePrice(function* () {
        return { value: 1 };
      });
    const two = () =>
      providePrice(function* () {
        return { value: 2 };
      });
    const { entryRoutes } = craftRoutes('entry', [
      craftRoute('price', {
        ...loadCraftComponent(async () => Priced),
      }).withProviders(() => [flag ? one() : two()]),
    ]);
    const { listRoutes } = craftRoutes('list', [
      craftRoute('price', {
        ...loadCraftComponent(async () => Priced),
      }).withProviders(() => (flag ? [one()] : [two()])),
    ]);
    const { noneRoutes } = craftRoutes('none', [
      craftRoute('price', { ...loadCraftComponent(async () => Priced) }),
    ]);
    const entry = app(entryRoutes.toRoutes());
    const list = app(listRoutes.toRoutes());
    const none = app(noneRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof entry>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof list>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof none>>().not.toBeNever();
  });

  it('follows the same rule through .pipe(withProviders(...))', () => {
    const maybe = withProviders(() => (flag ? [provideCart()] : []));
    const maybeMember = withProviders(() => [flag ? provideCart() : []]);
    const either = withProviders(() => [flag ? provideCart() : provideCart()]);
    const config = app(cartRoutes.toRoutes());
    const piped = config.pipe(maybe);
    const pipedMember = config.pipe(maybeMember);
    const accepted = config.pipe(either);
    type Missing = MissingCart<'path: "cart"'>;
    expectTypeOf<CraftAppMissing<typeof piped>>().toEqualTypeOf<Missing>();
    expectTypeOf<
      CraftAppMissing<typeof pipedMember>
    >().toEqualTypeOf<Missing>();
    expectTypeOf<CraftAppMissing<typeof accepted>>().toBeNever();

    const Maybe = Page.pipe(maybeMember);
    const Either = Page.pipe(either);
    const { maybeRoutes } = craftRoutes('maybe', [
      craftRoute('cart', { ...loadCraftComponent(async () => Maybe) }),
    ]);
    const { eitherRoutes } = craftRoutes('either', [
      craftRoute('cart', { ...loadCraftComponent(async () => Either) }),
    ]);
    const refused = app(maybeRoutes.toRoutes());
    const allowed = app(eitherRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof refused>>().not.toBeNever();
    expectTypeOf<CraftAppMissing<typeof allowed>>().toBeNever();
  });
});

describe('the inputs of a page', () => {
  it('reads them from the path of the route', () => {
    const { missingRoutes } = craftRoutes('missing', [
      craftRoute('detail', { ...loadCraftComponent(async () => Detail) }),
    ]);
    const { givenRoutes } = craftRoutes('given', [
      craftRoute('detail/:id', { ...loadCraftComponent(async () => Detail) }),
    ]);
    const missing = app(missingRoutes.toRoutes());
    const given = app(givenRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof missing>
    >().toEqualTypeOf<'Input "id" is not provided in path: "detail"'>();
    expectTypeOf<CraftAppMissing<typeof given>>().toBeNever();
  });
});

describe('child routes', () => {
  it('sees a loaded collection, a loaded list and a listed one', () => {
    const { shopRoutes } = craftRoutes('shop', [
      craftRoute('a', { loadChildren: async () => cartRoutes }),
      craftRoute('b', { loadChildren: async () => cartRoutes.toRoutes() }),
      craftRoute('c', {
        ...loadCraftComponent(async () => App),
        children: cartRoutes.toRoutes(),
      }),
    ]);
    const config = app(shopRoutes.toRoutes());
    const provided = config.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      | MissingCart<'path: "a/cart"'>
      | MissingCart<'path: "b/cart"'>
      | MissingCart<'path: "c/cart"'>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });

  it('refuses children whose type is erased', () => {
    const { shopRoutes } = craftRoutes('shop', [
      craftRoute('a', {
        loadChildren: async (): Promise<CraftCompiledRoute[]> => [
          ...plainRoutes.toRoutes(),
        ],
      }),
    ]);
    const config = app(shopRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'The child routes of path: "a" are not visible to the type check. Fix: load or list them from a craftRoutes(...) collection, without annotating the list'>();
  });
});

describe('the screens', () => {
  const { screenRoutes } = craftRoutes('screen', [
    craftRoute('pending', {
      ...loadCraftComponent(async () => Plain),
      pendingComponent: craftRouteTarget(Page),
    }),
    craftRoute('error', {
      ...loadCraftComponent(async () => Plain),
      errorComponent: { component: Page },
    }),
    craftRoute(
      'handler',
      {
        ...loadCraftComponent(async () => Plain),
        canActivate: function* () {
          return craftException({ _tag: 'NOPE' });
        },
      },
      {
        NOPE: craftExceptionHandler(function* ({ renderComponent }) {
          return renderComponent({ component: Page });
        }),
      },
    ),
  ]);

  it('checks the screens of a route', () => {
    const config = app(screenRoutes.toRoutes());
    const provided = config.pipe(withCart);
    // @ts-expect-error three screens read the cart
    const start = () => bootstrapCraft({ config });
    void start;
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
    expectTypeOf<
      MissingCart<'the pending component of path: "pending"'>
    >().toExtend<CraftAppMissing<typeof config>>();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });

  it('checks the load error screen a route provides', () => {
    const { localRoutes } = craftRoutes('local', [
      craftRoute('local', {
        ...loadCraftComponent(async () => Plain),
      }).withProviders(() => [
        provideRouteLoadRetry({ attempts: 3, delayMs: 1 }),
        provideRouteLoadErrorComponent({ component: Page }),
      ]),
    ]);
    const { ownRoutes } = craftRoutes('own', [
      craftRoute('own', {
        ...loadCraftComponent(async () => Plain),
      }).withProviders(() => [
        provideCart(),
        provideRouteLoadRetry({ attempts: 3, delayMs: 1 }),
        provideRouteLoadErrorComponent({ component: Page }),
      ]),
    ]);
    const config = app(localRoutes.toRoutes());
    const provided = app(ownRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'the route load error component of path: "local"'>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });

  it('keeps the screens of a list built outside of the call', () => {
    const besideAppStart = [
      provideRouteLoadErrorComponent({ component: Page }),
      provideAppStart(() => undefined),
    ];
    const besideService = [
      provideOther(),
      provideCraftGlobalErrorComponent(Page),
    ];
    const besideNested = [
      provideRouteLoadRetry({ attempts: 1, delayMs: 1 }),
      provideCraftPendingComponent(Page),
    ];
    const besidePlainValue = [
      { provide: {}, useValue: 1 },
      provideCraftRouteLoadErrorComponent(Page),
    ];
    const features = [
      withTransitionTimings({ stayMs: 1 }),
      withErrorComponent({ component: Page }),
    ];
    const loadFeatures = [
      withTransitionTimings({ stayMs: 1 }),
      withRouteLoadError({ component: Page }),
    ];
    const pendingFeatures = [
      withTransitionTimings({ stayMs: 1 }),
      withPendingComponent(Page),
    ];
    const base = app(plainRoutes.toRoutes());
    const first = base.pipe(withProviders(() => [...besideAppStart]));
    const second = base.pipe(withProviders(() => [...besideService]));
    const third = base.pipe(withProviders(() => [...besideNested]));
    const fourth = base.pipe(withProviders(() => [...besidePlainValue]));
    const direct = base.pipe(withProviders(() => besideAppStart));
    const root = [
      provideAppStart(() => undefined),
      provideCraftRootComponent(Page),
    ];
    const rooted = craftAppConfig().pipe(withProviders(() => [...root]));
    const routed = <const Features extends readonly unknown[]>(
      ...listed: Features
    ) =>
      craftAppConfig().pipe(
        withProviders(() => [
          provideCraftRootComponent(App),
          provideCraftRouter(plainRoutes.toRoutes(), ...listed),
        ]),
      );
    const fifth = routed(...features);
    const sixth = routed(...loadFeatures);
    const seventh = routed(...pendingFeatures);
    expectTypeOf<CraftAppMissing<typeof base>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof first>>().toEqualTypeOf<
      MissingCart<'the route load error component'>
    >();
    expectTypeOf<CraftAppMissing<typeof direct>>().toEqualTypeOf<
      MissingCart<'the route load error component'>
    >();
    expectTypeOf<CraftAppMissing<typeof second>>().toEqualTypeOf<
      MissingCart<'the global error component'>
    >();
    expectTypeOf<CraftAppMissing<typeof third>>().toEqualTypeOf<
      MissingCart<'the application pending component'>
    >();
    expectTypeOf<CraftAppMissing<typeof fourth>>().toEqualTypeOf<
      MissingCart<'the route load error component'>
    >();
    expectTypeOf<CraftAppMissing<typeof rooted>>().toEqualTypeOf<
      MissingCart<'the root component'>
    >();
    expectTypeOf<CraftAppMissing<typeof fifth>>().toEqualTypeOf<
      MissingCart<'the global error component'>
    >();
    expectTypeOf<CraftAppMissing<typeof sixth>>().toEqualTypeOf<
      MissingCart<'the route load error component'>
    >();
    expectTypeOf<CraftAppMissing<typeof seventh>>().toEqualTypeOf<
      MissingCart<'the application pending component'>
    >();
    const provided = first.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });

  it('checks the screens of the router', () => {
    const config = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(App),
        provideCraftRouter(
          plainRoutes.toRoutes(),
          withPendingComponent(Page),
          withErrorComponent({ component: craftRouteTarget(Page) }),
          withRouteLoadError({
            component: Page,
            retry: { attempts: 1, delayMs: 1 },
          }),
        ),
      ]),
    );
    const provided = config.pipe(withCart);
    // @ts-expect-error the screens read the cart
    const start = () => bootstrapCraft({ config });
    void start;
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });
});

describe('the root component', () => {
  it('is checked, and has to be there', () => {
    const config = craftAppConfig().pipe(
      withProviders(() => [provideCraftRootComponent(Page)]),
    );
    const provided = config.pipe(withCart);
    const empty = craftAppConfig();
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'the root component'>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
    expectTypeOf<
      CraftAppMissing<typeof empty>
    >().toEqualTypeOf<'The root component is not visible to the type check. Fix: list provideCraftRootComponent(App) directly in withProviders(() => [...])'>();
  });

  it('refuses a component typed by hand', () => {
    const Hand = Plain as CraftComponent<any>;
    const config = craftAppConfig().pipe(
      withProviders(() => [provideCraftRootComponent(Hand)]),
    );
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
  });
});

describe('a type that no longer says what it holds', () => {
  it('refuses an annotated route list', () => {
    const list: readonly CraftCompiledRoute[] = plainRoutes.toRoutes();
    const config = app(list);
    const mixed = app([...plainRoutes.toRoutes(), ...list]);
    type Erased =
      'The routes given to provideCraftRouter(...) are not visible to the type check. Fix: pass routes.toRoutes() directly, without annotating the list as CraftCompiledRoute[]';
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<Erased>();
    expectTypeOf<CraftAppMissing<typeof mixed>>().toEqualTypeOf<Erased>();
  });

  it('keeps both collections of a joined list', () => {
    const config = app([...plainRoutes.toRoutes(), ...cartRoutes.toRoutes()]);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'path: "cart"'>
    >();
  });

  it('still sees the router between two spread lists', () => {
    const { linkRoutes } = craftRoutes('link', [
      craftRoute('links', { ...loadCraftComponent(async () => Links) }),
    ]);
    const extra = [provideOther()];
    const accepted = craftAppConfig().pipe(
      withProviders(() => [
        ...extra,
        provideCraftRootComponent(App),
        ...provideCraftRouter(linkRoutes.toRoutes()),
      ]),
    );
    const refused = craftAppConfig().pipe(
      withProviders(() => [
        ...extra,
        provideCraftRootComponent(App),
        ...provideCraftRouter(cartRoutes.toRoutes()),
      ]),
    );
    expectTypeOf<CraftAppMissing<typeof accepted>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof refused>>().toEqualTypeOf<
      MissingCart<'path: "cart"'>
    >();
  });
});

describe('an unchecked config, for tests', () => {
  it('is accepted by the start calls and keeps the rest of its type', () => {
    const config = app(cartRoutes.toRoutes());
    const unchecked = uncheckedAppConfig(config);
    expectTypeOf(unchecked).toExtend<typeof config>();
    expectTypeOf(unchecked).not.toBeAny();
    expectTypeOf<CraftAppMissing<typeof unchecked>>().toBeNever();
    const start = () => [
      bootstrapCraft({ config: unchecked }),
      hydrateCraft({ config: unchecked }),
      renderCraft({ config: unchecked }),
      startCraft({ config: unchecked }),
    ];
    void start;
  });

  it('is checked again once providers are added to it', () => {
    const piped = uncheckedAppConfig(app(cartRoutes.toRoutes())).pipe(
      withProviders(() => [provideOther()]),
    );
    expectTypeOf<CraftAppMissing<typeof piped>>().toEqualTypeOf<
      MissingCart<'path: "cart"'>
    >();
  });
});

describe('a provider typed unknown or any', () => {
  const { opaqueRoutes } = craftRoutes('opaque', [
    craftRoute('cart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const plain: unknown = provideCraftLoading();
  const loose = plain as any;

  it('does not hide what the other providers need or render', () => {
    const provided = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(App),
        provideCraftRouter(opaqueRoutes.toRoutes()),
        provideCraftSsrPolicy({ mode: 'block' }),
        loose,
        provideCart(),
      ]),
    );
    const missing = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(App),
        provideCraftRouter(opaqueRoutes.toRoutes()),
        provideCraftSsrPolicy({ mode: 'block' }),
        loose,
      ]),
    );

    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof missing>>().not.toBeNever();
  });
});
