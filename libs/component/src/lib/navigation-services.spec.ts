// @vitest-environment jsdom
import {
  craftComputed,
  craftMethod,
  craftRoute,
  craftRoutes,
  craftService,
  deepYieldable,
  navigate,
  parentRoute,
  provideCraftRouter,
  query,
  state,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { afterEach, describe, expect, it } from 'vitest';
import { slotted } from './async-slot.fixture';
import { asyncStateNode } from './async-state-node';
import { loadCraftComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { handleNavigations } from './handle-navigations';
import { a, button, div, main, p, ul } from './hyperscript';
import { renderCraftComponent } from './testing';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NavigationServicesRuntime: readonly (
      | { path: 'svcrun' }
      | { path: 'svcrun-login' }
      | { path: 'svcrun-product/:productId' }
    )[];
  }
}

interface Product {
  readonly id: string;
  readonly name: string;
}

const { ShopView, provideShopView } = craftService(
  { name: 'ShopView', providedIn: 'toProvide' },
  function* () {
    const products = yield* state(
      'products',
      [
        { id: 'p1', name: 'Pain' },
        { id: 'p2', name: 'Lait' },
      ] as readonly Product[],
      function* ({ set }) {
        yield* craftMethod('replace', (next: readonly Product[]) => set(next));
      },
    );
    yield* craftComputed('cards', function* () {
      return (yield* products()).map((product) => ({
        product,
        openProductData: { productId: product.id },
      }));
    });
    yield* craftComputed('openProductData', function* () {
      const [first] = yield* products();
      return first && { productId: first.id };
    });
  },
);
const { Session } = craftService(
  { name: 'Session', providedIn: 'global' },
  function* () {
    yield* state('isSignedIn', false, function* ({ set }) {
      yield* craftMethod('signIn', () => set(true));
      yield* craftMethod('signOut', () => set(false));
    });
  },
);
const { Access, provideAccess } = craftService(
  { name: 'Access', providedIn: 'toProvide' },
  function* () {
    yield* state('isOpen', true);
  },
);

let release: (productId: string) => void = () => undefined;
const { Offer, provideOffer } = craftService(
  { name: 'Offer', providedIn: 'toProvide' },
  function* () {
    const offer = yield* query('offer', {
      params: () => true,
      loader: async () => ({
        productId: await new Promise<string>((resolve) => (release = resolve)),
      }),
    });
    yield* craftComputed('offerData', function* () {
      return { productId: (yield* offer.settledValue()).productId };
    });
  },
);

const Page = craftComponent('SvcRunPage', () =>
  main([
    a('openProduct', { class: 'open', data: ShopView.openProductData }, 'Voir'),
    button({ class: 'in', click: () => Session.isSignedIn.signIn() }, 'In'),
    button({ class: 'out', click: () => Session.isSignedIn.signOut() }, 'Out'),
    button({ class: 'none', click: () => ShopView.products.replace([]) }, '0'),
  ]),
);
const Login = craftComponent('SvcRunLogin', () => main('Connexion'));
const Product = craftComponent('SvcRunProduct', () => main('Produit'));

const login = craftRoute('svcrun-login', {
  ...loadCraftComponent(async () => Login),
});
const product = craftRoute('svcrun-product/:productId', {
  ...loadCraftComponent(async () => Product),
});

const destroys: Array<() => void> = [];
async function open(routes: readonly CraftCompiledRoute[], url: string) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routes) as never,
  });
  destroys.push(() => view.destroy());
  return {
    text: () => view.element.textContent,
    all: (selector: string) =>
      [...view.element.querySelectorAll(selector)].map((link) =>
        link.getAttribute('href'),
      ),
    href: (selector: string) =>
      view.element.querySelector(selector)?.getAttribute('href'),
    click: (selector: string) =>
      view.element
        .querySelector(selector)!
        .dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true }),
        ),
  };
}
const path = () => window.location.pathname;

afterEach(() => {
  for (const destroy of destroys.splice(0)) destroy();
});

describe('the data of a link comes from a service', () => {
  it('and leads nowhere once the service has none', async () => {
    const { svcRunRoutes } = craftRoutes('svcRun', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          openProduct: ({ productId }) => ({
            to: 'svcrun-product/:productId',
            params: { productId },
          }),
        },
      }).withProviders(() => [provideShopView()]),
    ]);
    const page = await open(svcRunRoutes.toRoutes(), '/svcrun');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-product/p1');
    page.click('.none');
    await expect.poll(() => page.href('.open')).toBeNull();
  });

  it('row by row in a list', async () => {
    const List = craftComponent('SvcRunList', () =>
      ul(
        forNode(
          deepYieldable(ShopView.cards),
          { track: (card) => card.product.id },
          (card) =>
            a(
              'openProduct',
              { class: 'row', data: card.openProductData },
              card.product.name,
            ),
        ),
      ),
    );
    const { svcListRoutes } = craftRoutes('svcList', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => List),
        handleNavigations: {
          openProduct: ({ productId }) => ({
            to: 'svcrun-product/:productId',
            params: { productId },
          }),
        },
      }).withProviders(() => [provideShopView()]),
    ]);
    const page = await open(svcListRoutes.toRoutes(), '/svcrun');
    await expect
      .poll(() => page.all('.row'))
      .toEqual(['/svcrun-product/p1', '/svcrun-product/p2']);
    expect(page.text()).toBe('PainLait');
  });
});

describe('an answer reads a service', () => {
  it('global: the link and the click follow it', async () => {
    const { svcGlobalRoutes } = craftRoutes('svcGlobal', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          openProduct: function* ({ productId }) {
            const signedIn = yield* Session.isSignedIn();
            return signedIn
              ? { to: 'svcrun-product/:productId', params: { productId } }
              : { to: 'svcrun-login' };
          },
        },
      }).withProviders(() => [provideShopView()]),
      login,
      product,
    ]);
    const page = await open(svcGlobalRoutes.toRoutes(), '/svcrun');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-login');
    page.click('.in');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-product/p1');
    page.click('.out');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-login');
    page.click('.in');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-product/p1');
    page.click('.open');
    await expect.poll(path).toBe('/svcrun-product/p1');
    await expect.poll(page.text).toBe('Produit');
  });

  const answerWithAccess = {
    openProduct: function* ({ productId }: { productId: string }) {
      return (yield* Access.isOpen())
        ? ({ to: 'svcrun-product/:productId', params: { productId } } as const)
        : ({ to: 'svcrun-login' } as const);
    },
  };
  const Shell = craftComponent('SvcRunShell', () =>
    main([CraftRouterOutlet()]),
  );

  it('of its route', async () => {
    const { svcOwnRoutes } = craftRoutes('svcOwn', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: answerWithAccess,
      }).withProviders(() => [provideShopView(), provideAccess()]),
    ]);
    const page = await open(svcOwnRoutes.toRoutes(), '/svcrun');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-product/p1');
  });

  it('of a parent route', async () => {
    const { svcChildRoutes } = craftRoutes('svcChild', [
      craftRoute('', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: answerWithAccess,
      }),
    ]);
    const { svcParentRoutes } = craftRoutes('svcParent', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Shell),
        loadChildren: async () => svcChildRoutes,
      }).withProviders(() => [provideShopView(), provideAccess()]),
    ]);
    const page = await open(svcParentRoutes.toRoutes(), '/svcrun');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-product/p1');
  });

  it('in the answer of a parent route', async () => {
    const { svcAskRoutes } = craftRoutes('svcAsk', [
      craftRoute('', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: { openProduct: parentRoute },
      }),
    ]);
    const { svcAnswerRoutes } = craftRoutes('svcAnswer', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Shell),
        children: svcAskRoutes.toRoutes(),
        handleNavigations: answerWithAccess,
      }).withProviders(() => [provideShopView(), provideAccess()]),
    ]);
    const page = await open(svcAnswerRoutes.toRoutes(), '/svcrun');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-product/p1');
  });

  it('in the answer of a component', async () => {
    const Layout = craftComponent('SvcRunLayout', () =>
      div([handleNavigations(Page(), answerWithAccess)]),
    );
    const { svcLayoutRoutes } = craftRoutes('svcLayout', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Layout),
      }).withProviders(() => [provideShopView(), provideAccess()]),
    ]);
    const page = await open(svcLayoutRoutes.toRoutes(), '/svcrun');
    await expect.poll(() => page.href('.open')).toBe('/svcrun-product/p1');
  });
});

describe('a value that is still loading', () => {
  it('leaves the link and navigate() without an address, for now', async () => {
    const asked: boolean[] = [];
    const Waiting = craftComponent('SvcRunWaiting', () =>
      main([
        a('openOffer', { class: 'offer' }, 'Offre'),
        button(
          {
            class: 'go',
            *click() {
              void (yield* navigate('openOffer')).then((went) =>
                asked.push(went),
              );
            },
          },
          'Ouvrir',
        ),
      ]),
    );
    const { svcWaitRoutes } = craftRoutes('svcWait', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Waiting),
        handleNavigations: {
          // @ts-expect-error This answer waits for "offer". Kept to show what runs.
          openOffer: function* () {
            const { offer } = yield* Offer();
            const { productId } = yield* offer.settledValue();
            return { to: 'svcrun-product/:productId', params: { productId } };
          },
        },
      }).withProviders(() => [provideOffer()]),
      product,
    ]);
    const page = await open(svcWaitRoutes.toRoutes(), '/svcrun');
    await expect.poll(() => page.href('.offer')).toBeNull();
    page.click('.go');
    await expect.poll(() => asked).toEqual([false]);
    expect(path()).toBe('/svcrun');
    release('p9');
    await expect.poll(() => page.href('.offer')).toBe('/svcrun-product/p9');
    page.click('.go');
    await expect.poll(path).toBe('/svcrun-product/p9');
  });

  it('in the data of a link too', async () => {
    const Waiting = craftComponent('SvcRunData', () =>
      main([
        a('openOffer', { class: 'offer', data: Offer.offerData }, 'Offre'),
        slotted(
          asyncStateNode(Offer.offer, {
            loading: () => p('Chargement'),
            reloading: () => p('Chargement'),
          }),
        ),
      ]),
    );
    const { svcDataRoutes } = craftRoutes('svcData', [
      craftRoute('svcrun', {
        ...loadCraftComponent(async () => Waiting),
        handleNavigations: {
          openOffer: ({ productId }) => ({
            to: 'svcrun-product/:productId',
            params: { productId },
          }),
        },
      }).withProviders(() => [provideOffer()]),
    ]);
    const page = await open(svcDataRoutes.toRoutes(), '/svcrun');
    await expect.poll(page.text).toBe('OffreChargement');
    expect(page.href('.offer')).toBeNull();
    release('p9');
    await expect.poll(() => page.href('.offer')).toBe('/svcrun-product/p9');
  });
});
