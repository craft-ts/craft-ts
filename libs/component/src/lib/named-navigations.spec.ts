// @vitest-environment jsdom
import {
  craftMethod,
  craftRoute,
  craftAwait,
  craftRoutes,
  craftRouteTarget,
  craftService,
  CraftRouterLink,
  historyBack,
  mutation,
  navigate,
  parentRoute,
  provideCraftRouter,
  craftSignal,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { handleNavigations } from './handle-navigations';
import { runInCraftContext } from './host-runtime';
import { hydrateCraft } from './hydrate';
import { a, button, div, main, nav, p } from './hyperscript';
import { renderCraft } from './server-render';
import { renderCraftComponent } from './testing';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NamedNavigationsRuntime: readonly (
      | { path: 'nav-list' }
      | { path: 'nav-list/other' }
      | { path: 'nav-detail/:productId' }
    )[];
  }
}

const product = craftSignal<string | null>('p1');

const List = craftComponent('NavList', () =>
  main([
    a(
      'openProduct',
      {
        class: 'open',
        data: () => {
          const productId = product();
          return productId === null ? null : { productId };
        },
      },
      'Voir',
    ),
    a('refresh', { class: 'self' }, 'Ici'),
  ]),
);
const Detail = craftComponent('NavDetail', () =>
  p([a('back', { class: 'back' }, 'Retour')]),
);
const list = craftRoute('nav-list', {
  ...loadCraftComponent(async () => List),
  handleNavigations: {
    openProduct: ({ productId }) => ({
      to: 'nav-detail/:productId',
      params: { productId },
    }),
    refresh: () => ({ to: 'nav-list' }),
  },
});
const detail = craftRoute('nav-detail/:productId', {
  ...loadCraftComponent(async () => Detail),
  handleNavigations: {
    back: () => historyBack({ fallback: { to: 'nav-list' } }),
  },
});
const { navPagesRoutes } = craftRoutes('navPages', [list, detail]);

const destroys: Array<() => void> = [];

async function open(routes: readonly CraftCompiledRoute[], url: string) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routes) as never,
  });
  destroys.push(() => view.destroy());
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  return {
    router,
    flush: () => view.flush(),
    text: () => view.element.textContent,
    link: (selector: string) =>
      view.element.querySelector<HTMLAnchorElement>(selector),
    href: (selector: string) =>
      view.element.querySelector(selector)?.getAttribute('href'),
  };
}

/** Whether the page took the click, instead of leaving it to the browser. */
function click(target: Element | null, init: MouseEventInit = {}): boolean {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target!.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  document.body.replaceChildren();
  product.set('p1');
});
afterEach(() => {
  for (const destroy of destroys.splice(0)) destroy();
});

describe('a named link', () => {
  it('carries the address its route answers', async () => {
    const page = await open(navPagesRoutes.toRoutes(), '/nav-list');
    await expect.poll(() => page.href('.open')).toBe('/nav-detail/p1');
    expect(page.link('.open')!.getAttribute('data')).toBeNull();
  });

  it('follows its data, and leads nowhere while there is none', async () => {
    const page = await open(navPagesRoutes.toRoutes(), '/nav-list');
    await expect.poll(() => page.href('.open')).toBe('/nav-detail/p1');
    product.set('p2');
    await expect.poll(() => page.href('.open')).toBe('/nav-detail/p2');
    product.set(null);
    await expect.poll(() => page.href('.open')).toBeNull();
    expect(click(page.link('.open'))).toBe(false);
  });

  it('takes a plain click and leaves the others to the browser', async () => {
    const page = await open(navPagesRoutes.toRoutes(), '/nav-list');
    await expect.poll(() => page.href('.open')).toBe('/nav-detail/p1');
    expect(click(page.link('.open'), { button: 1 })).toBe(false);
    expect(click(page.link('.open'), { ctrlKey: true })).toBe(false);
    expect(click(page.link('.open'), { metaKey: true })).toBe(false);
    expect(window.location.pathname).toBe('/nav-list');
    expect(click(page.link('.open'))).toBe(true);
    await expect.poll(() => window.location.pathname).toBe('/nav-detail/p1');
    await expect.poll(page.text).toBe('Retour');
  });

  it('is the current page when its address is', async () => {
    const page = await open(navPagesRoutes.toRoutes(), '/nav-list');
    await expect
      .poll(() => page.link('.self')?.getAttribute('aria-current'))
      .toBe('page');
    expect(page.link('.open')!.hasAttribute('aria-current')).toBe(false);
  });

  it('asks the route when its address is undefined', async () => {
    const written: { href?: string } = { href: undefined };
    const Page = craftComponent('NavUndefined', () =>
      a('list', { class: 'list', ...written }, 'Liste'),
    );
    const { navUndefinedRoutes } = craftRoutes('navUndefined', [
      craftRoute('nav-undefined', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: { list: () => ({ to: 'nav-list' }) },
      }),
    ]);
    const page = await open(navUndefinedRoutes.toRoutes(), '/nav-undefined');
    await expect.poll(() => page.href('.list')).toBe('/nav-list');
  });

  it('keeps an address written beside its name', async () => {
    const Page = craftComponent('NavHref', () =>
      div([
        a('docs', { class: 'docs', href: 'https://example.test/' }, 'Docs'),
        a('chosen', { class: 'chosen' }, 'Choisi').pipe(
          CraftRouterLink({ to: 'nav-list' }),
        ),
      ]),
    );
    const { navHrefRoutes } = craftRoutes('navHref', [
      craftRoute('nav-href', { ...loadCraftComponent(async () => Page) }),
    ]);
    const page = await open(navHrefRoutes.toRoutes(), '/nav-href');
    await expect.poll(() => page.href('.chosen')).toBe('/nav-list');
    expect(page.href('.docs')).toBe('https://example.test/');
  });
});

describe('historyBack', () => {
  it('goes to its fallback when the page was opened directly', async () => {
    const page = await open(navPagesRoutes.toRoutes(), '/nav-detail/p1');
    await expect.poll(() => page.href('.back')).toBe('/nav-list');
    click(page.link('.back'));
    await expect.poll(() => window.location.pathname).toBe('/nav-list');
  });

  it('goes to the previous page of the application', async () => {
    const { navOtherRoutes } = craftRoutes('navOther', [
      list,
      detail,
      craftRoute('nav-list/other', {
        ...loadCraftComponent(async () => List),
        handleNavigations: {
          openProduct: ({ productId }) => ({
            to: 'nav-detail/:productId',
            params: { productId },
          }),
          refresh: () => ({ to: 'nav-list' }),
        },
      }),
    ]);
    const page = await open(navOtherRoutes.toRoutes(), '/nav-list/other');
    await expect.poll(() => page.href('.open')).toBe('/nav-detail/p1');
    click(page.link('.open'));
    // The link says the fallback; a plain click goes where the person was.
    await expect.poll(() => page.href('.back')).toBe('/nav-list');
    click(page.link('.back'));
    await expect.poll(() => window.location.pathname).toBe('/nav-list/other');
  });

  it('ignores the second click of a double click', async () => {
    const page = await open(navPagesRoutes.toRoutes(), '/nav-detail/p1');
    await expect.poll(() => page.href('.back')).toBe('/nav-list');
    const second = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 2,
    });

    page.link('.back')!.dispatchEvent(second);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(second.defaultPrevented).toBe(true);
    expect(window.location.pathname).toBe('/nav-detail/p1');
  });
});

describe('navigate', () => {
  it('asks the same table without a link', async () => {
    const Page = craftComponent('NavButton', () =>
      button(
        {
          class: 'go',
          *click() {
            yield* navigate('openProduct', { productId: 'p9' });
          },
        },
        'Ouvrir',
      ),
    );
    const { navButtonRoutes } = craftRoutes('navButton', [
      craftRoute('nav-button', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          openProduct: ({ productId }) => ({
            to: 'nav-detail/:productId',
            params: { productId },
          }),
        },
      }),
      detail,
    ]);
    const page = await open(navButtonRoutes.toRoutes(), '/nav-button');
    await expect.poll(() => page.link('.go')).not.toBeNull();
    click(page.link('.go'));
    await expect.poll(() => window.location.pathname).toBe('/nav-detail/p9');
  });

  it('from a service of the route, once its mutation succeeded', async () => {
    const { NavOrders, provideNavOrders } = craftService(
      { name: 'NavOrders', providedIn: 'toProvide' },
      function* () {
        const saved = yield* mutation('saved', {
          method: (productId: string) => productId,
          loader: function* ({ params: productId }) {
            const order = yield* craftAwait(
              Promise.resolve({ id: `${productId}-order` }),
            );
            yield* navigate('orderSaved', { orderId: order.id });
            return order;
          },
        });
        yield* craftMethod('save', function* (productId: string) {
          yield* saved.mutate(productId);
        });
      },
    );
    const Page = craftComponent('NavOrder', function* () {
      const orders = yield* NavOrders();
      return button(
        {
          class: 'save',
          click: () => orders.save('p7'),
        },
        'Enregistrer',
      );
    });
    const { navOrderRoutes } = craftRoutes('navOrder', [
      craftRoute('nav-order', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: {
          orderSaved: ({ orderId }) => ({
            to: 'nav-detail/:productId',
            params: { productId: orderId },
          }),
        },
      }).withProviders(() => [provideNavOrders()]),
      detail,
    ]);
    const page = await open(navOrderRoutes.toRoutes(), '/nav-order');
    await expect.poll(() => page.link('.save')).not.toBeNull();
    click(page.link('.save'));
    await expect
      .poll(() => window.location.pathname)
      .toBe('/nav-detail/p7-order');
  });
});

describe('who answers', () => {
  it('a component above the link, before the route', async () => {
    const Page = craftComponent('NavLayout', () =>
      div([
        handleNavigations(nav([a('go', { class: 'inner' }, 'Menu')]), {
          go: () => ({ to: 'nav-list' }),
        }),
        a('go', { class: 'outer' }, 'Page'),
      ]),
    );
    const { navLayoutRoutes } = craftRoutes('navLayout', [
      craftRoute('nav-layout', {
        ...loadCraftComponent(async () => Page),
        handleNavigations: { go: () => ({ to: 'nav-list/other' }) },
      }),
    ]);
    const page = await open(navLayoutRoutes.toRoutes(), '/nav-layout');
    await expect.poll(() => page.href('.inner')).toBe('/nav-list');
    expect(page.href('.outer')).toBe('/nav-list/other');
  });

  it('the table a component renders now: its address and the click', async () => {
    const moved = craftSignal(false);
    const Menu = craftComponent('NavMenu', () =>
      nav([a('local', { class: 'local' }, 'Menu')]),
    );
    const Page = craftComponent('NavReplaced', () => {
      const to = moved() ? 'nav-list/other' : 'nav-list';
      return div([handleNavigations(Menu(), { local: () => ({ to }) })]);
    });
    const { navReplacedRoutes } = craftRoutes('navReplaced', [
      craftRoute('nav-replaced', { ...loadCraftComponent(async () => Page) }),
      craftRoute('nav-list/other', {
        ...loadCraftComponent(async () => Detail),
        handleNavigations: { back: () => ({ to: 'nav-list' }) },
      }),
    ]);
    const page = await open(navReplacedRoutes.toRoutes(), '/nav-replaced');
    await expect.poll(() => page.href('.local')).toBe('/nav-list');
    const link = page.link('.local');
    moved.set(true);
    await expect.poll(() => page.href('.local')).toBe('/nav-list/other');
    expect(page.link('.local')).toBe(link);
    expect(click(link)).toBe(true);
    await expect.poll(page.text).toContain('Retour');
    expect(window.location.pathname).toBe('/nav-list/other');
  });

  it('without asking again when the same table comes back', async () => {
    const title = craftSignal('one');
    let asked = 0;
    const answers = {
      local: () => {
        asked += 1;
        return { to: 'nav-list' } as const;
      },
    };
    const Menu = craftComponent('NavSameMenu', () =>
      nav([a('local', { class: 'local' }, 'Menu')]),
    );
    const Page = craftComponent('NavSame', () => {
      const shown = title();
      return div([p(shown), handleNavigations(Menu(), { ...answers })]);
    });
    const { navSameRoutes } = craftRoutes('navSame', [
      craftRoute('nav-same', { ...loadCraftComponent(async () => Page) }),
    ]);
    const page = await open(navSameRoutes.toRoutes(), '/nav-same');
    await expect.poll(() => page.href('.local')).toBe('/nav-list');
    title.set('two');
    await expect.poll(page.text).toContain('two');
    expect(asked).toBe(1);
  });

  it('a parent route, for the children that leave it the name', async () => {
    const Shell = craftComponent('NavShell', () => main([CraftRouterOutlet()]));
    const { navChildRoutes } = craftRoutes('navChild', [
      craftRoute('one', {
        ...loadCraftComponent(async () => Detail),
        handleNavigations: { back: parentRoute },
      }),
      craftRoute('two', {
        ...loadCraftComponent(async () => Detail),
        handleNavigations: { back: () => ({ to: 'nav-list/other' }) },
      }),
    ]);
    const { navShellRoutes } = craftRoutes('navShell', [
      craftRoute('nav-shell', {
        ...loadCraftComponent(async () => Shell),
        loadChildren: async () => navChildRoutes,
        handleNavigations: { back: () => ({ to: 'nav-list' }) },
      }),
    ]);
    const page = await open(navShellRoutes.toRoutes(), '/nav-shell/one');
    await expect.poll(() => page.href('.back')).toBe('/nav-list');
    await page.router.navigateByUrl('/nav-shell/two');
    await expect.poll(() => page.href('.back')).toBe('/nav-list/other');
  });
});

describe('the screens of a route', () => {
  it('are answered by the route that shows them', async () => {
    const Broken = craftComponent('NavBroken', () => {
      throw new Error('broken page');
    });
    const Failed = craftComponent('NavFailed', () =>
      p([a('leave', { class: 'leave' }, 'Quitter')]),
    );
    const { navScreenRoutes } = craftRoutes('navScreen', [
      list,
      craftRoute('nav-screen', {
        component: Broken,
        errorComponent: { component: Failed },
        handleNavigations: { leave: () => ({ to: 'nav-list' }) },
      }),
    ]);
    const page = await open(navScreenRoutes.toRoutes(), '/nav-list');
    await expect.poll(() => page.href('.self')).toBe('/nav-list');
    await expect(async () =>
      page.router.navigateByUrl('/nav-screen'),
    ).rejects.toThrow('broken page');
    await expect.poll(() => page.href('.leave')).toBe('/nav-list');
  });

  it('while its page is loading too', async () => {
    const Waiting = craftComponent('NavWaiting', () =>
      p([a('cancel', { class: 'cancel' }, 'Annuler')]),
    );
    const { navWaitRoutes } = craftRoutes('navWait', [
      craftRoute('nav-wait', {
        ...loadCraftComponent(async () => Detail),
        canActivate: function* () {
          yield* craftAwait(Promise.race<void>([]));
          return true;
        },
        pendingComponent: craftRouteTarget(Waiting),
        stayMs: 0,
        blankMs: 0,
        handleNavigations: {
          back: () => ({ to: 'nav-list' }),
          cancel: () => ({ to: 'nav-list' }),
        },
      }),
    ]);
    const page = await open(navWaitRoutes.toRoutes(), '/nav-wait');
    await expect.poll(() => page.href('.cancel')).toBe('/nav-list');
  });
});

describe('a name nobody answers', () => {
  it('fails with what to write', async () => {
    const view = renderCraftComponent(Detail as never, {
      providers: provideCraftRouter(navPagesRoutes.toRoutes()) as never,
    });
    await expect(view).rejects.toThrow(
      'Navigation "back" is not answered: no route or component above it lists "back" in handleNavigations.',
    );
  });
});

describe('on a server', () => {
  const App = craftComponent('NavApp', () => div([CraftRouterOutlet()]));

  it('is an address in the HTML, that hydration keeps and follows', async () => {
    const config = uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(navPagesRoutes.toRoutes()),
      ],
    });
    const { html, rootHtml } = await renderCraft({ config, url: '/nav-list' });
    expect(rootHtml).toContain('href="/nav-detail/p1"');

    window.history.replaceState(null, '', '/nav-list');
    document.body.innerHTML = new DOMParser().parseFromString(
      html,
      'text/html',
    ).body.innerHTML;
    const before = document.querySelector<HTMLAnchorElement>('.open');
    expect(before).not.toBeNull();
    const ref = await hydrateCraft({ config });
    destroys.push(() => ref.destroy());
    expect(document.querySelector('.open')).toBe(before);
    product.set('p2');
    await expect
      .poll(() => before!.getAttribute('href'))
      .toBe('/nav-detail/p2');
    expect(click(before)).toBe(true);
    await expect.poll(() => window.location.pathname).toBe('/nav-detail/p2');
  });
});
