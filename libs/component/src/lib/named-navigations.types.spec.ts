import {
  craftAppConfig,
  craftMethod,
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftRouteTarget,
  CraftRouterLink,
  craftService,
  craftSleep,
  historyBack,
  navigate,
  parentRoute,
  provideCraftRouter,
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
import { eventAction } from './event-action';
import { forNode } from './for-node';
import { handleNavigations } from './handle-navigations';
import {
  a,
  h,
  button,
  div,
  img,
  li,
  main,
  nav,
  section,
  ul,
} from './hyperscript';
import { ifNode } from './if-node';
import { renameNavigations } from './rename-navigations';
import type { Input } from './types';
import { sealComponent } from './sealed-component';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NamedNavigations: readonly (
      | { path: 'named-home' }
      | { path: 'named-product/:productId' }
    )[];
  }
}

const { Product, provideProduct } = craftService(
  { name: 'Product', providedIn: 'toProvide' },
  function* () {
    yield* state('id', 'p1');
  },
);

// The link says what it does; nothing is declared, imported or provided for it.
const ProductCard = craftComponent('ProductCard', () =>
  li([
    a(
      'openProduct',
      {
        data: function* () {
          return { productId: yield* Product.id() };
        },
      },
      'Voir',
    ),
  ]),
);

const Deep = craftComponent('Deep', () =>
  section([
    a('back', {}, 'Retour'),
    craftComponent('Middle', () => div([ProductCard()]))(),
  ]),
);
const Loop = craftComponent('Loop', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li(
        a(
          'openRow',
          {
            data: function* () {
              return { rowId: (yield* row()).id };
            },
          },
          'Voir',
        ),
      ),
    ),
  ),
);
const Condition = craftComponent('Condition', function* () {
  const open = yield* state('open', true);
  return div([
    ifNode(open, () => a('whenOpen', {}, 'Ouvert')),
    a('piped', { class: 'x' }, 'Suivi').pipe(eventAction({})),
  ]);
});
const Sealed = sealComponent(craftComponent('Sealed', () => section([Deep()])));
const Generic = craftComponent(
  'Generic',
  <Item extends { id: number }>(inputs: { item: Input<Item> }) =>
    a(
      'openGeneric',
      {
        data: function* () {
          return { id: (yield* inputs.item()).id };
        },
      },
      'Voir',
    ),
);

type NamesOf<Component> = keyof CraftNavigationsOf<Component>;
type DataOf<
  Component,
  Name extends NamesOf<Component>,
> = CraftNavigationsOf<Component>[Name] extends (data: infer Data) => unknown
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

describe('a navigation rises from the link to the route', () => {
  it('from a child, a list, a condition, a pipe and a sealed component', () => {
    expectTypeOf<NamesOf<typeof Deep>>().toEqualTypeOf<
      'back' | 'openProduct'
    >();
    expectTypeOf<DataOf<typeof Deep, 'openProduct'>>().toEqualTypeOf<{
      productId: string;
    }>();
    expectTypeOf<DataOf<typeof Loop, 'openRow'>>().toEqualTypeOf<{
      rowId: string;
    }>();
    expectTypeOf<NamesOf<typeof Condition>>().toEqualTypeOf<
      'whenOpen' | 'piped'
    >();
    expectTypeOf<NamesOf<typeof Sealed>>().toEqualTypeOf<
      'back' | 'openProduct'
    >();
    expectTypeOf<DataOf<typeof Generic, 'openGeneric'>>().toEqualTypeOf<{
      id: number;
    }>();
    // What the data reads is a need of the component, like any other reading.
    expectTypeOf<
      keyof ComponentDepsOf<typeof Deep>['missingProvider']
    >().toEqualTypeOf<
      'Product' | 'navigation:back' | 'navigation:openProduct'
    >();
  });
});

describe('the route answers', () => {
  it('with the names and the data of the page', () => {
    const { shopRoutes } = craftRoutes('shop', [
      craftRoute('sealed', {
        ...loadCraftComponent(async () => Sealed),
        handleNavigations: {
          back: () => historyBack({ fallback: { to: 'named-home' } }),
          openProduct: ({ productId }) => {
            expectTypeOf(productId).toEqualTypeOf<string>();
            return { to: 'named-product/:productId', params: { productId } };
          },
        },
      }).withProviders(() => [provideProduct()]),
    ]);
    const config = app(shopRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
  });

  it('refuses a name left out, a name too many and data that is not there', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Deep),
      // @ts-expect-error openProduct is not answered
      handleNavigations: { back: () => ({ to: 'named-home' }) },
    });
    craftRoute(
      'a',
      // @ts-expect-error nothing is answered
      { ...loadCraftComponent(async () => Deep) },
    );
    craftRoute('a', {
      ...loadCraftComponent(async () => Loop),
      handleNavigations: {
        openRow: () => ({ to: 'named-home' }),
        // @ts-expect-error no link has this name
        close: () => ({ to: 'named-home' }),
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Loop),
      handleNavigations: {
        // @ts-expect-error the link does not give a productId
        openRow: ({ productId }) => ({
          to: 'named-product/:productId',
          params: { productId },
        }),
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Loop),
      handleNavigations: {
        // @ts-expect-error no route has this path
        openRow: () => ({ to: 'nowhere' }),
      },
    });
  });

  it('beside the exceptions of its guard', () => {
    craftRoute(
      'a',
      {
        ...loadCraftComponent(async () => Loop),
        canActivate: function* () {
          return craftException({ _tag: 'NotAllowed' }, { reason: 'x' });
        },
        handleNavigations: {
          openRow: ({ rowId }) => ({
            to: 'named-product/:productId',
            params: { productId: rowId },
          }),
        },
      },
      {
        NotAllowed: craftExceptionHandler(function* ({ globalError }) {
          return globalError();
        }),
      },
    );
  });

  it('with what the answer reads as a need of the route', () => {
    const { shopRoutes } = craftRoutes('shop', [
      craftRoute('loop', {
        ...loadCraftComponent(async () => Loop),
        handleNavigations: {
          openRow: function* () {
            const productId = yield* Product.id();
            return { to: 'named-product/:productId', params: { productId } };
          },
        },
      }),
    ]);
    const config = app(shopRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'Missing provider for the Product service in path: "loop". Fix: withProviders(() => [provideProduct()])'>();
  });
});

describe('two links of the same name', () => {
  const Same = craftComponent('Same', () =>
    div([
      a('open', { data: () => ({ id: 'p1' }) }, img({ src: '/p1', alt: '' })),
      a('open', { data: () => ({ id: 'p1' }) }, 'Titre'),
    ]),
  );
  const Different = craftComponent('Different', () =>
    div([
      a('open', { data: () => ({ id: 'p1' }) }, 'Un'),
      a('open', { data: () => ({ id: 'p1', page: 2 }) }, 'Deux'),
    ]),
  );
  it('give the route the data they both have, or either of them', () => {
    expectTypeOf<DataOf<typeof Same, 'open'>>().toEqualTypeOf<{ id: string }>();
    craftRoute('a', {
      ...loadCraftComponent(async () => Different),
      handleNavigations: {
        open: (data) => {
          expectTypeOf(data).toEqualTypeOf<
            { id: string } | { id: string; page: number }
          >();
          return {
            to: 'named-product/:productId',
            params: { productId: data.id },
          };
        },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Different),
      handleNavigations: {
        // @ts-expect-error one of the two links has no page
        open: ({ id, page }) => ({
          to: 'named-product/:productId',
          params: { productId: id + page },
        }),
      },
    });
  });
});

describe('a component above the link answers first', () => {
  it('for the names it lists; the others rise', () => {
    const Layout = craftComponent('Layout', () =>
      handleNavigations(div([ProductCard(), a('back', {}, 'Retour')]), {
        openProduct: ({ productId }) => {
          expectTypeOf(productId).toEqualTypeOf<string>();
          return { to: 'named-product/:productId', params: { productId } };
        },
      }),
    );
    expectTypeOf<NamesOf<typeof Layout>>().toEqualTypeOf<'back'>();
    expectTypeOf<
      keyof ComponentDepsOf<typeof Layout>['missingProvider']
    >().toEqualTypeOf<'Product' | 'navigation:back'>();
  });
  it('with a name and data that exist', () => {
    handleNavigations(a('back', {}, 'Retour'), {
      // @ts-expect-error no link has this name
      close: () => ({ to: 'named-home' }),
    });
    handleNavigations(a('back', {}, 'Retour'), {
      // @ts-expect-error the link gives no id
      back: ({ id }) => ({
        to: 'named-product/:productId',
        params: { productId: id },
      }),
    });
  });
  it('with what its answer reads as a need of the component', () => {
    const _Layout = craftComponent('Reads', () =>
      handleNavigations(nav([a('open', {}, 'Voir')]), {
        open: function* () {
          const productId = yield* Product.id();
          return { to: 'named-product/:productId', params: { productId } };
        },
      }),
    );
    expectTypeOf<
      keyof ComponentDepsOf<typeof _Layout>['missingProvider']
    >().toEqualTypeOf<'Product'>();
  });
});

describe('a table whose names are not all written', () => {
  const Leaf = craftComponent('OpenLeaf', () => div([a('go', {}, 'Voir')]));
  const home = () => ({ to: 'named-home' }) as const;
  const anyName: Record<string, typeof home> = {};

  it('answers none of them in a component, where it is refused', () => {
    const Open = craftComponent('OpenTable', () =>
      // @ts-expect-error the names are not written
      handleNavigations(Leaf(), anyName),
    );
    expectTypeOf<NamesOf<typeof Open>>().toEqualTypeOf<'go'>();
    const { openTableRoutes } = craftRoutes('openTable', [
      // @ts-expect-error the route must list "go"
      craftRoute('open', { ...loadCraftComponent(async () => Open) }),
    ]);
    const config = app(openTableRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'Navigation "go" is not answered in path: "open". Fix: list "go" in handleNavigations of this route, or of a route above it'>();
  });
  it('answers the ones it surely has', () => {
    const some: { readonly go?: typeof home } = {};
    const Maybe = craftComponent('MaybeTable', () =>
      handleNavigations(Leaf(), some),
    );
    expectTypeOf<NamesOf<typeof Maybe>>().toEqualTypeOf<'go'>();
    const Either = craftComponent('EitherTable', () =>
      // @ts-expect-error one table or another
      handleNavigations(Leaf(), Math.random() > 2 ? { go: home } : {}),
    );
    expectTypeOf<NamesOf<typeof Either>>().toEqualTypeOf<'go'>();
    const Spread = craftComponent('SpreadTable', () =>
      handleNavigations(Leaf(), { ...anyName, go: home }),
    );
    expectTypeOf<NamesOf<typeof Spread>>().toBeNever();
  });
  it('still has its answers checked', () => {
    const waiting: Record<
      string,
      () => Generator<
        CraftYieldOf<typeof craftSleep>,
        { readonly to: 'named-home' },
        never
      >
    > = {};
    // @ts-expect-error This answer is synchronous.
    handleNavigations(Leaf(), waiting);
    const hidden: Record<string, CraftNavigationHandler<{}>> = {};
    // @ts-expect-error nobody can check these answers
    handleNavigations(Leaf(), hidden);
  });
  it('is refused on a route, and for new names', () => {
    craftRoute('open', {
      ...loadCraftComponent(async () => Leaf),
      // @ts-expect-error the route must list "go"
      handleNavigations: anyName,
    });
    const names: Record<string, 'exit'> = {};
    // @ts-expect-error no name of the table is known
    Leaf().pipe(renameNavigations(names));
  });
  it('leaves to the route above the name it may leave', () => {
    const { mayLeaveRoutes } = craftRoutes('mayLeave', [
      craftRoute('open', {
        ...loadCraftComponent(async () => Leaf),
        handleNavigations: { go: Math.random() > 2 ? home : parentRoute },
      }),
    ]);
    const config = app(mayLeaveRoutes.toRoutes());
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'Navigation "go" is not answered in path: "open". Fix: list "go" in handleNavigations of this route, or of a route above it'>();
  });
});

type CraftYieldOf<Program extends (...args: never[]) => unknown> =
  ReturnType<Program> extends Generator<infer Yielded, unknown, never>
    ? Yielded
    : never;

describe('a link that leads nowhere', () => {
  it('is no child: a name or an address is missing', () => {
    // @ts-expect-error no name, no href
    div([a({ class: 'x' }, 'Voir')]);
    // @ts-expect-error no name, no href
    div([a('Voir')]);
    // @ts-expect-error a pipe that gives no address changes nothing
    div([a({ class: 'x' }, 'Voir').pipe(eventAction({}))]);
    div([a('Voir').pipe(CraftRouterLink({ to: 'named-home' }))]);
    div([
      a({ class: 'x' }, 'Voir')
        .pipe(eventAction({}))
        .pipe(CraftRouterLink({ to: 'named-home' })),
    ]);
  });

  it('nor one whose address hides in its attributes', () => {
    // @ts-expect-error write href beside attrs
    a('home', { attrs: { href: '/named-home' } }, 'Accueil');
    div([a('home', { attrs: { 'aria-current': 'page' }, href: '/x' }, 'X')]);
  });

  it('nor one without data to give', () => {
    // @ts-expect-error remove data, or read it from a service
    a('open', { data: undefined }, 'Voir');
  });

  it('nor one whose data reader waits for an argument nobody gives', () => {
    const read = (row: { id: string }) => ({ id: row.id });
    function* readLater(row: { id: string }) {
      return row;
    }
    // @ts-expect-error a link calls its reader without argument
    a('open', { data: read }, 'Voir');
    // @ts-expect-error nor without children
    a('open', { data: read });
    // @ts-expect-error nor when the reader may be missing
    a('open', {} as { data?: typeof read }, 'Voir');
    // @ts-expect-error a generator neither
    a('open', { data: readLater }, 'Voir');
    a('open', { data: (row?: { id: string }) => ({ id: row?.id }) }, 'Voir');
    a('open', { data: () => read({ id: 'p1' }) }, 'Voir');
  });
});

describe('a link that may have an address, or data', () => {
  it('is still a navigation, for the form that has none', () => {
    const props: { href?: string } = {};
    const Page = craftComponent('MaybeHref', () => a('open', props, 'Voir'));
    expectTypeOf<NamesOf<typeof Page>>().toEqualTypeOf<'open'>();
  });
  it('nor is an address that is undefined one', () => {
    const maybe = { href: undefined } as { href: string | undefined };
    const Page = craftComponent('UndefinedHref', () =>
      div([
        a('open', maybe, 'Voir'),
        a('close', { href: undefined }, 'Fermer'),
        a('read', { href: () => undefined }, 'Lire'),
      ]),
    );
    expectTypeOf<NamesOf<typeof Page>>().toEqualTypeOf<'open' | 'close'>();
    // @ts-expect-error without a name, it leads nowhere
    div([a({ href: undefined }, 'Voir')]);
    // @ts-expect-error nor when the address may be missing
    div([a(maybe, 'Voir')]);
    // @ts-expect-error h('a', …) follows the same rule
    div([h('a', maybe, 'Voir')]);
  });
  it('gives {} beside the data it may have', () => {
    const props: { data?: { id: string } } = {};
    const Page = craftComponent('MaybeData', () => a('open', props, 'Voir'));
    expectTypeOf<DataOf<typeof Page, 'open'>>().toEqualTypeOf<
      { id: string } | {}
    >();
  });
});

describe('the screens of a route', () => {
  const Refused = craftComponent('Refused', () =>
    div([a('openRow', { data: () => ({ rowId: 'r1' }) }, 'Voir')]),
  );
  const Empty = craftComponent('Empty', () => div([]));
  const guarded = {
    ...loadCraftComponent(async () => Empty),
    canActivate: function* () {
      return craftException({ _tag: 'NotAllowed' });
    },
  };
  const screen = {
    NotAllowed: craftExceptionHandler(function* ({ renderComponent }) {
      return renderComponent({ component: Refused });
    }),
  };

  it('have links the route answers, with their data', () => {
    craftRoute(
      'a',
      {
        ...guarded,
        handleNavigations: {
          openRow: ({ rowId }) => {
            expectTypeOf(rowId).toEqualTypeOf<string>();
            return {
              to: 'named-product/:productId',
              params: { productId: rowId },
            };
          },
        },
      },
      screen,
    );
    // @ts-expect-error openRow is not answered
    craftRoute('a', guarded, screen);
  });

  it('may leave them to the parent route', () => {
    const { screenRoutes } = craftRoutes('screen', [
      craftRoute(
        'refused',
        { ...guarded, handleNavigations: { openRow: parentRoute } },
        screen,
      ),
      craftRoute('waiting', {
        ...loadCraftComponent(async () => Empty),
        pendingComponent: craftRouteTarget(Refused),
        handleNavigations: { openRow: parentRoute },
      }),
    ]);
    craftRoute('parent', {
      ...loadCraftComponent(async () => App),
      children: screenRoutes.toRoutes(),
      handleNavigations: {
        openRow: ({ rowId }) => {
          expectTypeOf(rowId).toEqualTypeOf<string>();
          return { to: 'named-home' };
        },
      },
    });
  });
});

describe('links the route cannot see', () => {
  it('are refused with the form that shows them', () => {
    craftRoute('a', {
      loadComponent: async () => Loop,
      handleNavigations: {
        // @ts-expect-error Fix: ...loadCraftComponent(() => import('./page'))
        openRow: () => ({ to: 'named-home' }),
      },
    });
  });
});

describe('a parent route answers for its children', () => {
  const { childRoutes } = craftRoutes('child', [
    craftRoute('one', {
      ...loadCraftComponent(async () => Deep),
      handleNavigations: { back: parentRoute, openProduct: parentRoute },
    }),
    craftRoute('two', {
      ...loadCraftComponent(async () => Condition),
      handleNavigations: {
        whenOpen: () => ({ to: 'named-home' }),
        piped: parentRoute,
      },
    }),
  ]);
  it('with the names and data they left, for children and loadChildren', () => {
    const { shopRoutes } = craftRoutes('shop', [
      craftRoute('direct', {
        ...loadCraftComponent(async () => App),
        children: childRoutes.toRoutes(),
        handleNavigations: {
          back: () => ({ to: 'named-home' }),
          piped: () => ({ to: 'named-home' }),
          openProduct: ({ productId }) => ({
            to: 'named-product/:productId',
            params: { productId },
          }),
        },
      }).withProviders(() => [provideProduct()]),
      craftRoute('lazy', {
        ...loadCraftComponent(async () => App),
        loadChildren: async () => childRoutes,
        handleNavigations: {
          back: () => ({ to: 'named-home' }),
          piped: () => ({ to: 'named-home' }),
          openProduct: ({ productId }) => ({
            to: 'named-product/:productId',
            params: { productId },
          }),
        },
      }).withProviders(() => [provideProduct()]),
    ]);
    const config = app(shopRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    craftRoute('direct', {
      ...loadCraftComponent(async () => App),
      children: childRoutes.toRoutes(),
      handleNavigations: {
        // @ts-expect-error a child answered it already
        whenOpen: () => ({ to: 'named-home' }),
      },
    });
  });
  it('and the application does not start when no route above does', () => {
    const { shopRoutes } = craftRoutes('shop', [
      craftRoute('direct', {
        ...loadCraftComponent(async () => App),
        children: childRoutes.toRoutes(),
        handleNavigations: { back: () => ({ to: 'named-home' }) },
      }).withProviders(() => [provideProduct()]),
    ]);
    const config = app(shopRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      | 'Navigation "openProduct" is not answered in path: "direct/one". Fix: list "openProduct" in handleNavigations of this route, or of a route above it'
      | 'Navigation "piped" is not answered in path: "direct/two". Fix: list "piped" in handleNavigations of this route, or of a route above it'
    >();
  });
});

describe('a page the route loads without loadCraftComponent', () => {
  const Leaf = craftComponent('RawLeaf', function* () {
    const id = yield* Product.id();
    return a('go', { title: id }, 'Voir');
  });
  it('is told to use it first: the route does not see the links', () => {
    const { rawRoutes } = craftRoutes('raw', [
      craftRoute('page', { loadComponent: () => Promise.resolve(Leaf) }),
    ]);
    const config = app(rawRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      | `Navigation "go" is not answered in path: "page". Fix: ...loadCraftComponent(() => import('./page')) instead of loadComponent, then list "go" in handleNavigations of this route, or of a route above it`
      | 'Missing provider for the Product service in path: "page". Fix: withProviders(() => [provideProduct()])'
    >();
  });
});

describe('a navigation without a link', () => {
  it('has the same table, from a button or a service', () => {
    const { Checkout, provideCheckout } = craftService(
      { name: 'Checkout', providedIn: 'toProvide' },
      function* () {
        yield* craftMethod('pay', function* () {
          yield* navigate('paid', { orderId: 'o1' });
        });
      },
    );
    const Page = craftComponent('Page', () =>
      main([
        button(
          {
            *click() {
              yield* navigate('cancel');
            },
          },
          'Annuler',
        ),
        button({ click: Checkout.pay }, 'Payer'),
      ]),
    );
    expectTypeOf<NamesOf<typeof Page>>().toEqualTypeOf<'cancel' | 'paid'>();
    expectTypeOf<DataOf<typeof Page, 'paid'>>().toEqualTypeOf<{
      orderId: string;
    }>();
    craftRoute('pay', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        cancel: () => historyBack({ fallback: { to: 'named-home' } }),
        paid: ({ orderId }) => ({
          to: 'named-product/:productId',
          params: { productId: orderId },
        }),
      },
    }).withProviders(() => [provideCheckout()]);
  });
});

describe('what a link may be', () => {
  it('keeps href for the outside and the anchors, with or without a name', () => {
    const _Page = craftComponent('Links', () =>
      div([
        a({ href: 'https://example.com' }, 'Dehors'),
        a('help', { href: '#aide' }, 'Aide'),
      ]),
    );
    expectTypeOf<NamesOf<typeof _Page>>().toBeNever();
  });
  it('refuses a link that leads nowhere', () => {
    // @ts-expect-error neither a name nor an href
    div([a({ class: 'x' }, 'Perdu')]);
    // @ts-expect-error neither a name nor an href
    div([a('Perdu')]);
  });
  it('still takes CraftRouterLink, and its name then asks for nothing', () => {
    const _Page = craftComponent('Old', () =>
      div([
        a({ class: 'x' }, 'Accueil').pipe(
          CraftRouterLink({ to: 'named-home' }),
        ),
        a('home', { class: 'x' }, 'Accueil').pipe(
          CraftRouterLink({ to: 'named-home' }),
        ),
      ]),
    );
    expectTypeOf<NamesOf<typeof _Page>>().toBeNever();
  });
});

const WaitingScreen = craftComponent('Waiting', () =>
  a('cancel', {}, 'Annuler'),
);

describe('the screens of a route', () => {
  const Failed = craftComponent('Failed', () =>
    div([a('retry', { data: { from: 'error' } }, 'Encore')]),
  );
  it('are answered by the route that shows them', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => Deep),
      pendingComponent: craftRouteTarget(WaitingScreen),
      errorComponent: { component: Failed },
      handleNavigations: {
        back: () => ({ to: 'named-home' }),
        openProduct: () => ({ to: 'named-home' }),
        cancel: () => ({ to: 'named-home' }),
        retry: ({ from }) => {
          expectTypeOf(from).toEqualTypeOf<'error'>();
          return { to: 'named-home' };
        },
      },
    });
    craftRoute('a', {
      ...loadCraftComponent(async () => Deep),
      errorComponent: { component: Failed },
      // @ts-expect-error the error screen also names "retry"
      handleNavigations: {
        back: () => ({ to: 'named-home' }),
        openProduct: () => ({ to: 'named-home' }),
      },
    });
  });
});

describe('a screen whose type was lost to a cast', () => {
  it('asks for nothing, and hides nothing the page asks', () => {
    craftRoute('a', {
      ...loadCraftComponent(async () => WaitingScreen),
      pendingComponent: async () => ({ default: WaitingScreen as never }),
      errorComponent: { component: WaitingScreen as never },
      handleNavigations: { cancel: () => ({ to: 'named-home' }) },
    });
    craftRoute('a', {
      pendingComponent: craftRouteTarget(WaitingScreen as never),
      loadComponent: async () => WaitingScreen as never,
    });
    craftRoute(
      'a',
      // @ts-expect-error "cancel" of the page is still not answered
      {
        ...loadCraftComponent(async () => WaitingScreen),
        pendingComponent: async () => ({ default: WaitingScreen as never }),
      },
    );
  });
});

describe('a route that lists its component directly', () => {
  it('answers the same names', () => {
    craftRoute('a', {
      component: Deep,
      handleNavigations: {
        back: () => ({ to: 'named-home' }),
        openProduct: ({ productId }) => ({
          to: 'named-product/:productId',
          params: { productId },
        }),
      },
    });
    craftRoute('a', {
      component: Deep,
      // @ts-expect-error "openProduct" is not answered
      handleNavigations: { back: () => ({ to: 'named-home' }) },
    });
  });
});
