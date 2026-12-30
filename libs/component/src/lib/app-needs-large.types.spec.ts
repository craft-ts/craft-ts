import {
  craftAppConfig,
  craftException,
  craftExceptionHandler,
  craftExpose,
  craftRoute,
  craftRouteHead,
  craftRoutes,
  craftRouteTarget,
  craftService,
  provideCraftRouter,
  provideRouteLoadErrorComponent,
  withProviders,
  type CRAFT_COMPONENT_DEPS,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { bootstrapCraft } from './bootstrap';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { a, div, p } from './hyperscript';
import type { CraftComponent, Input } from './types';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    AppNeedsLargeTypes: readonly { path: 'large-shop/:id' }[];
  }
}

// The start check first looks, by name, for the routes that may miss something,
// then writes messages for those alone. A type that gives up on a long list may
// do it in silence, so each case is refused at the start, in the middle and at
// the end of 400 routes, and the exact messages are compared.

const { Cart, provideCart } = craftService(
  { name: 'cart', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('value', 1);
  },
);
const { User, provideUser } = craftService(
  { name: 'user', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('value', 1);
  },
);
const { provideOrder } = craftService(
  { name: 'order', providedIn: 'toProvide' },
  function* () {
    const cart = yield* Cart();
    yield* craftExpose('total', () => cart.value);
  },
);

const Page = craftComponent('Page', () => p(Cart.value));
const Account = craftComponent('Account', () => p(User.value));
const Plain = craftComponent('Plain', () => p('plain'));
const Detail = craftComponent('Detail', (inputs: { id: Input<string> }) =>
  p(inputs.id),
);
const App = craftComponent('App', () => div([CraftRouterOutlet()]));

const page = () => ({ ...loadCraftComponent(async () => Page) });
const plain = () => ({ ...loadCraftComponent(async () => Plain) });
const account = () => ({ ...loadCraftComponent(async () => Account) });

// Twenty complete routes, of the shapes an application has.
const twenty = [
  craftRoute('a', account()),
  craftRoute('b/:id', { ...loadCraftComponent(async () => Detail) }),
  craftRoute('c', page()).withProviders(() => [provideCart()]),
  craftRoute('d', { ...plain(), pendingComponent: craftRouteTarget(Account) }),
  craftRoute('e', {
    ...plain(),
    canActivate: function* () {
      const user = yield* User();
      return Boolean(user.value);
    },
  }),
  craftRoute('f', plain()),
  craftRoute('g', plain()),
  craftRoute('h', plain()),
  craftRoute('i', plain()),
  craftRoute('j', plain()),
  craftRoute('k', account()),
  craftRoute('l', account()),
  craftRoute('m', account()),
  craftRoute('n', account()),
  craftRoute('o', account()),
  craftRoute('p', plain()),
  craftRoute('q', plain()),
  craftRoute('r', plain()),
  craftRoute('s', plain()),
  craftRoute('t', plain()),
] as const;
const hundred = [
  ...twenty,
  ...twenty,
  ...twenty,
  ...twenty,
  ...twenty,
] as const;
const half = [...hundred, ...hundred] as const;

function app<const Routes extends readonly CraftCompiledRoute[]>(
  routes: Routes,
) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(App),
      provideCraftRouter(routes),
      provideUser(),
    ]),
  );
}

const withCart = withProviders(() => [provideCart()]);

type Position = 'first' | 'middle' | 'last';
type MissingCart<Where extends string> =
  `Missing provider for the cart service in ${Where}. Fix: withProviders(() => [provideCart()])`;

describe('one fault among 400 routes', () => {
  it('is alone: the other routes are complete', () => {
    const { bigRoutes } = craftRoutes('big', [...half, ...half]);
    expectTypeOf<(typeof half)['length']>().toEqualTypeOf<200>();
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('a page whose service nobody provides', () => {
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', page()),
      ...half,
      craftRoute('middle', page()),
      ...half,
      craftRoute('last', page()),
    ]);
    const config = app(bigRoutes.toRoutes());
    const provided = config.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<`path: "${Position}"`>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
    // @ts-expect-error three pages read the cart
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('a page whose service is provided under a condition', () => {
    const flag = Math.random() > 2;
    const maybe = withProviders(() => (flag ? [provideCart()] : []));
    const Maybe = Page.pipe(maybe);
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', page()).withProviders(() =>
        flag ? [provideCart()] : [],
      ),
      ...half,
      craftRoute('middle', { ...loadCraftComponent(async () => Maybe) }),
      ...half,
      craftRoute('last', page()).withProviders(() => [
        flag ? provideCart() : provideUser(),
      ]),
    ]);
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<`path: "${Position}"`>
    >();
  });

  it('a guard, a title and the provider of a route', () => {
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', {
        ...plain(),
        canActivate: function* () {
          const cart = yield* Cart();
          return Boolean(cart.value);
        },
      }),
      ...half,
      craftRoute('middle', {
        ...plain(),
        head: craftRouteHead(function* () {
          const cart = yield* Cart();
          return { title: String(cart.value) };
        }),
      }),
      ...half,
      craftRoute('last', plain()).withProviders(() => [provideOrder()]),
    ]);
    const config = app(bigRoutes.toRoutes());
    const provided = config.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<`path: "${Position}"`>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });

  it('an answer to a navigation', () => {
    const Opens = craftComponent('Opens', () => a('openCart', {}, 'Open'));
    const answered = <const Path extends string>(path: Path) =>
      craftRoute(path, {
        ...loadCraftComponent(async () => Opens),
        handleNavigations: {
          openCart: function* () {
            const cart = yield* Cart();
            return { to: 'large-shop/:id', params: { id: String(cart.value) } };
          },
        },
      });
    const { bigRoutes } = craftRoutes('big', [
      answered('first'),
      ...half,
      answered('middle'),
      ...half,
      answered('last'),
    ]);
    const config = app(bigRoutes.toRoutes());
    const provided = config.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<`path: "${Position}"`>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
    // @ts-expect-error three answers read the cart
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('a reaction that leaves the page', () => {
    const leaves = <const Path extends string>(path: Path) =>
      craftRoute(path, {
        ...plain(),
        navigateWhen: {
          cartReady: function* () {
            const cart = yield* Cart();
            return cart.value
              ? { to: 'large-shop/:id', params: { id: String(cart.value) } }
              : undefined;
          },
        },
      });
    const { bigRoutes } = craftRoutes('big', [
      leaves('first'),
      ...half,
      leaves('middle'),
      ...half,
      leaves('last'),
    ]);
    const config = app(bigRoutes.toRoutes());
    const provided = config.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<`path: "${Position}"`>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
    // @ts-expect-error three reactions read the cart
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('an input the route does not give', () => {
    const detail = () => ({ ...loadCraftComponent(async () => Detail) });
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', detail()),
      ...half,
      craftRoute('middle', detail()),
      ...half,
      craftRoute('last', detail()),
    ]);
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<`Input "id" is not provided in path: "${Position}"`>();
  });

  it('an input named like a provided service', () => {
    const Named = craftComponent('Named', (inputs: { user: Input<string> }) =>
      p(inputs.user),
    );
    const named = () => ({ ...loadCraftComponent(async () => Named) });
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', named()),
      ...half,
      craftRoute('middle', named()),
      ...half,
      craftRoute('last', named()),
    ]);
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<`Input "user" is not provided in path: "${Position}"`>();
  });

  it('a pending screen and a load error screen', () => {
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', {
        ...plain(),
        pendingComponent: craftRouteTarget(Page),
      }),
      ...half,
      craftRoute('middle', plain()).withProviders(() => [
        provideRouteLoadErrorComponent({ component: Page }),
      ]),
      ...half,
      craftRoute('last', {
        ...plain(),
        pendingComponent: craftRouteTarget(Page),
      }),
    ]);
    const config = app(bigRoutes.toRoutes());
    const provided = config.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      | MissingCart<'the pending component of path: "first"'>
      | MissingCart<'the route load error component of path: "middle"'>
      | MissingCart<'the pending component of path: "last"'>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });

  it('an error screen and the screen of an exception handler', () => {
    const refused = <const Path extends string>(path: Path) =>
      craftRoute(path, {
        ...plain(),
        errorComponent: { component: Page },
      });
    const { smallRoutes } = craftRoutes('small', [refused('only')]);
    const { bigRoutes } = craftRoutes('big', [
      ...half,
      refused('only'),
      ...half,
    ]);
    const handled = () =>
      craftRoute(
        'only',
        {
          ...plain(),
          canActivate: function* () {
            return craftException({ _tag: 'NOPE' });
          },
        },
        {
          NOPE: craftExceptionHandler(function* ({ renderComponent }) {
            return renderComponent({ component: Page });
          }),
        },
      );
    const { oneRoutes } = craftRoutes('one', [handled()]);
    const { lastRoutes } = craftRoutes('last', [...half, ...half, handled()]);
    const small = app(smallRoutes.toRoutes());
    const big = app(bigRoutes.toRoutes());
    const one = app(oneRoutes.toRoutes());
    const last = app(lastRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof small>>().not.toBeNever();
    expectTypeOf<CraftAppMissing<typeof big>>().toEqualTypeOf<
      CraftAppMissing<typeof small>
    >();
    expectTypeOf<CraftAppMissing<typeof one>>().not.toBeNever();
    expectTypeOf<CraftAppMissing<typeof last>>().toEqualTypeOf<
      CraftAppMissing<typeof one>
    >();
  });

  it('children that cannot be seen', () => {
    const { kidRoutes } = craftRoutes('kid', [craftRoute('kid', plain())]);
    const erased = {
      loadChildren: async (): Promise<CraftCompiledRoute[]> => [
        ...kidRoutes.toRoutes(),
      ],
    };
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', erased),
      ...half,
      craftRoute('middle', erased),
      ...half,
      craftRoute('last', erased),
    ]);
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<`The child routes of path: "${Position}" are not visible to the type check. Fix: load or list them from a craftRoutes(...) collection, without annotating the list`>();
  });

  it('a contract with an entry of type any, even for a provided name', () => {
    type Loaded = ReturnType<typeof plain>;
    const lost = () =>
      plain() as Omit<Loaded, typeof CRAFT_COMPONENT_DEPS> & {
        readonly [CRAFT_COMPONENT_DEPS]?: {
          deps: {};
          provided: {};
          missingProvider: { user: any };
          publicProperties: {};
        };
      };
    const { bigRoutes } = craftRoutes('big', [
      craftRoute('first', lost()),
      ...half,
      ...half,
    ]);
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'The component dependency contract could not be computed; type-safe DI validation is unavailable'>();
  });

  it('a component typed by hand or any', () => {
    const Hand = Plain as CraftComponent<any>;
    const Loose = Plain as any;
    const hand = () => ({ ...loadCraftComponent(async () => Hand) });
    const loose = () => ({ ...loadCraftComponent(async () => Loose) });
    const { handRoutes } = craftRoutes('hand', [
      craftRoute('first', hand()),
      ...half,
      craftRoute('middle', hand()),
      ...half,
      craftRoute('last', hand()),
    ]);
    const { looseRoutes } = craftRoutes('loose', [
      craftRoute('first', loose()),
      ...half,
      craftRoute('middle', loose()),
      ...half,
      craftRoute('last', loose()),
    ]);
    const { smallHandRoutes } = craftRoutes('smallHand', [
      craftRoute('first', hand()),
      craftRoute('middle', hand()),
      craftRoute('last', hand()),
    ]);
    const { smallLooseRoutes } = craftRoutes('smallLoose', [
      craftRoute('first', loose()),
      craftRoute('middle', loose()),
      craftRoute('last', loose()),
    ]);
    const typed = app(handRoutes.toRoutes());
    const any = app(looseRoutes.toRoutes());
    const smallTyped = app(smallHandRoutes.toRoutes());
    const smallAny = app(smallLooseRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof typed>>().not.toBeAny();
    expectTypeOf<CraftAppMissing<typeof typed>>().not.toBeNever();
    expectTypeOf<CraftAppMissing<typeof typed>>().toEqualTypeOf<
      CraftAppMissing<typeof smallTyped>
    >();
    expectTypeOf<CraftAppMissing<typeof any>>().not.toBeAny();
    expectTypeOf<CraftAppMissing<typeof any>>().not.toBeNever();
    expectTypeOf<CraftAppMissing<typeof any>>().toEqualTypeOf<
      CraftAppMissing<typeof smallAny>
    >();
  });
});

describe('child routes of a large collection', () => {
  const { leafRoutes } = craftRoutes('leaf', [
    craftRoute('ok', plain()),
    craftRoute('cart', page()),
  ]);
  const { midRoutes } = craftRoutes('mid', [
    craftRoute('mid', { ...account(), loadChildren: async () => leafRoutes }),
  ]);
  const parent = <const Path extends string>(path: Path) =>
    craftRoute(path, {
      ...loadCraftComponent(async () => App),
      loadChildren: async () => midRoutes.toRoutes(),
    });

  it('finds what a page three levels down misses', () => {
    const { bigRoutes } = craftRoutes('big', [
      parent('first'),
      ...half,
      parent('middle'),
      ...half,
      parent('last'),
    ]);
    const config = app(bigRoutes.toRoutes());
    const provided = config.pipe(withCart);
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<`path: "${Position}/mid/cart"`>
    >();
    expectTypeOf<CraftAppMissing<typeof provided>>().toBeNever();
  });

  it('accepts the service of a parent route, only below it', () => {
    const { bigRoutes } = craftRoutes('big', [
      parent('first').withProviders(() => [provideCart()]),
      ...half,
      parent('middle').withProviders(() => [provideCart()]),
      ...half,
      parent('last'),
    ]);
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'path: "last/mid/cart"'>
    >();
  });

  it('checks a guard below a parent whose page reads a provided service', () => {
    const { guardedRoutes } = craftRoutes('guarded', [
      craftRoute('guarded', {
        ...plain(),
        canActivate: function* () {
          const cart = yield* Cart();
          return Boolean(cart.value);
        },
      }),
    ]);
    const { bigRoutes } = craftRoutes('big', [
      ...half,
      craftRoute('shop', {
        ...account(),
        loadChildren: async () => guardedRoutes,
      }),
      ...half,
    ]);
    const config = app(bigRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      MissingCart<'path: "shop/guarded"'>
    >();
  });

  it('accepts the service of the root component', () => {
    const Root = App.pipe(withProviders(() => [provideCart()]));
    const { bigRoutes } = craftRoutes('big', [...half, parent('only')]);
    const config = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(Root),
        provideCraftRouter(bigRoutes.toRoutes()),
        provideUser(),
      ]),
    );
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
  });
});
