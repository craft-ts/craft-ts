// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import {
  LocalStoragePersister,
  provideCraftRouter,
  provideGlobalPersisterHandlerService,
  provideLocalStoragePersister,
  provideSessionStoragePersister,
  provideStoragePersister,
  provideStorageService,
  SessionStorageService,
  CraftInjector,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { CraftTestBed } from '@craft-ts/core/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';
import { demoAccounts } from '../shared/accounts';
import { AppShell } from './app-shell';
import { appRoutes } from './app.routes';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

/**
 * The shop as a visitor uses it, against the real server on a store of its
 * own (pages.global-setup.ts).
 */
describe('demo e-commerce pages', () => {
  const serverUrl = inject('ecommerceServerUrl');
  let element: HTMLElement;
  let mounted: { destroy(): void };

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    // jsdom has no page origin: the relative `/api/...` calls reach the server.
    const nativeFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      nativeFetch(`${serverUrl}${input}`, init),
    );
    document.body.replaceChildren();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: memoryStorage(),
    });
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      value: memoryStorage(),
    });
    window.localStorage.clear();
    window.sessionStorage.clear();
    CraftTestBed.configureTestingModule({
      providers: [
        // As app.config.ts provides them, without the dev tools.
        provideGlobalPersisterHandlerService(),
        provideLocalStoragePersister(),
        provideSessionStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
        provideStorageService(function* () {
          return yield* SessionStorageService();
        }),
        provideCraftRouter(appRoutes.toRoutes()),
      ],
    });
    element = document.createElement('div');
    document.body.append(element);
    mounted = mountCraftComponent(
      AppShell,
      element,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    mounted.destroy();
    CraftTestBed.resetTestingModule();
  });

  const open = (url: string) => {
    const router = runInCraftContext(CraftTestBed.inject(CraftInjector), () =>
      ɵinjectCraftRouterRuntime(),
    );
    if (!router) throw new Error('Craft router was not provided');
    void router.navigateByUrl(url);
    CraftTestBed.tick();
  };
  const shows = (text: string) =>
    vi.waitFor(() => expect(element.textContent).toContain(text), {
      timeout: 5_000,
    });
  const button = (name: string) =>
    vi.waitFor(
      () => {
        const found = [
          ...element.querySelectorAll<HTMLButtonElement>('button'),
        ].find(
          (candidate) =>
            candidate.textContent?.trim() === name && !candidate.disabled,
        );
        expect(found).toBeDefined();
        return found!;
      },
      { timeout: 5_000 },
    );
  const addCroissant = async () => {
    open('/produit/croissant');
    const add = await vi.waitFor(
      () => {
        const found = [...element.querySelectorAll('button')].find(
          (candidate) =>
            candidate.textContent?.trim().startsWith('Ajouter au panier'),
        );
        expect(found).toBeDefined();
        return found!;
      },
      { timeout: 5_000 },
    );
    add.click();
    CraftTestBed.tick();
  };

  it.each([
    ['/', 'Du bon, tout simplement.'],
    ['/produit/croissant', 'Croissant pur beurre'],
    ['/formule/pause-cafe', 'Composez votre formule'],
    ['/panier-logs', 'Un panier sous observation'],
  ])('opens %s', async (url, text) => {
    open(url);
    await shows(text);
  });

  it('shows the week’s promotion counting down, and the pastries at its price', async () => {
    open('/catalogue');
    await shows('La semaine des pâtisseries');
    await shows('−20 % sur toutes les pâtisseries');
    const countdown = () =>
      element.querySelector('.promo-countdown')?.textContent ?? '';
    await vi.waitFor(() =>
      expect(countdown()).toMatch(/(\d+ j )?(\d{2} h )?\d{2} min \d{2} s/),
    );
    // One second later, the counter has moved.
    const first = countdown();
    await vi.waitFor(() => expect(countdown()).not.toBe(first), {
      timeout: 3_000,
    });
    const card = (name: string) =>
      [...element.querySelectorAll('.card')].find((candidate) =>
        candidate.textContent?.includes(name),
      )?.textContent ?? '';
    await vi.waitFor(() =>
      expect(card('Croissant pur beurre')).toContain('3,00\u00a0€2,40\u00a0€'),
    );
    expect(card('Espresso')).not.toContain('Promo');
  });

  it('links each card to its product page, a formula to its composer', async () => {
    open('/');
    await shows('Espresso');
    const links = (name: string) => {
      const card = [...element.querySelectorAll('.card')].find(
        (candidate) =>
          candidate.querySelector('.card-title')?.textContent === name,
      );
      return [...(card?.querySelectorAll('a') ?? [])].map((link) => [
        link.getAttribute('aria-label') ?? link.textContent?.trim(),
        link.getAttribute('href'),
      ]);
    };

    expect(links('Espresso')).toEqual([
      ['Voir Espresso', '/produit/espresso'],
      ['Espresso', '/produit/espresso'],
    ]);
    expect(links('La pause café')).toEqual([
      ['Voir La pause café', '/formule/pause-cafe'],
      ['La pause café', '/formule/pause-cafe'],
      ['Composer →', '/formule/pause-cafe'],
    ]);

    element.querySelector<HTMLAnchorElement>('.card a.add-button')?.click();
    CraftTestBed.tick();
    await shows('Composez votre formule');
    expect(window.location.pathname).toBe('/formule/pause-cafe');
  });

  it('signs a member of the team in, then out', async () => {
    const [account] = demoAccounts;
    open('/connexion');
    (await button(`Se connecter en tant que ${account.name}`)).click();
    CraftTestBed.tick();
    await shows(`Bonjour ${account.name} !`);

    (await button('Se déconnecter')).click();
    CraftTestBed.tick();
    await vi.waitFor(() => {
      expect(element.textContent).not.toContain(`Bonjour ${account.name} !`);
      expect(element.querySelector('h1')?.textContent).toBe('Connexion');
    });
  });

  it('keeps the cart of the server in step with the one on screen', async () => {
    const serverFetch = globalThis.fetch;
    let cartId: string | undefined;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const response = await serverFetch(input, init);
      if (input === '/api/carts') cartId = (await response.clone().json()).id;
      return response;
    });
    const serverLines = async () => {
      expect(cartId).toBeDefined();
      const response = await serverFetch(`/api/carts/${cartId}`);
      return (await response.json()).lines;
    };

    await addCroissant();

    await vi.waitFor(
      async () =>
        expect(await serverLines()).toEqual([
          expect.objectContaining({ productId: 'croissant', quantity: 1 }),
        ]),
      { timeout: 5_000 },
    );
  }, 20_000);

  it('goes to the thanks page once the order is placed, which Back does not undo', async () => {
    await addCroissant();
    open('/panier');
    await shows('Croissant pur beurre');
    open('/paiement');
    (await button('Confirmer la commande')).click();
    CraftTestBed.tick();

    await shows('Merci pour votre commande');
    const [, orderId] = window.location.pathname.match(/^\/merci\/(.+)$/) ?? [];
    expect(element.textContent).toContain(
      `Commande ${orderId?.slice(-5).toUpperCase()} · 2,40\u00a0€. Elle vous attend au comptoir.`,
    );

    window.history.back();
    await shows('Votre panier est encore vide');
    expect(window.location.pathname).toBe('/panier');
  }, 20_000);

  it('says why an order was refused, and keeps the cart', async () => {
    const serverFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) =>
      input === '/api/orders'
        ? Response.json(
            { code: 'STORE_ERROR', message: 'Stock insuffisant.' },
            { status: 400 },
          )
        : serverFetch(input, init),
    );

    await addCroissant();

    open('/paiement');
    (await button('Confirmer la commande')).click();
    CraftTestBed.tick();

    await shows('Stock insuffisant.');
    expect(element.textContent).not.toContain('Votre panier est vide.');
  }, 20_000);

  it('finishes an order whose checkout page was left before the answer', async () => {
    const serverFetch = globalThis.fetch;
    let release = (): void => undefined;
    const answer = new Promise<void>((resolve) => (release = resolve));
    let orderSignal: AbortSignal | null | undefined;
    let orderStatus: number | undefined;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const response = await serverFetch(input, init);
      if (input === '/api/orders') {
        orderSignal = init?.signal;
        orderStatus = response.status;
        await answer;
      }
      return response;
    });

    await addCroissant();

    open('/paiement');
    (await button('Confirmer la commande')).click();
    CraftTestBed.tick();
    // The server has the order; the browser has not had its answer yet.
    await vi.waitFor(() => expect(orderStatus).toBeDefined());

    open('/panier-logs');
    await shows('Un panier sous observation');
    release();

    open('/paiement');
    await shows('Votre panier est vide.');
    expect(orderStatus).toBe(201);
    expect(orderSignal?.aborted ?? false).toBe(false);
  }, 20_000);

  const search = () =>
    element.querySelector<HTMLInputElement>(
      '[aria-label="Rechercher un produit"]',
    )!;
  const type = (value: string) => {
    search().value = value;
    search().dispatchEvent(new Event('input', { bubbles: true }));
    CraftTestBed.tick();
  };
  const cardTitles = () =>
    [...element.querySelectorAll('.card')].map(
      (card) => card.textContent ?? '',
    );
  const pressed = () =>
    element.querySelector('.chip[aria-pressed="true"]')?.textContent?.trim();

  it('restores the catalogue filters of a shared link', async () => {
    open('/catalogue?q=croissant&category=pastries');
    await vi.waitFor(() => expect(search().value).toBe('croissant'));
    await vi.waitFor(() => expect(cardTitles()).toHaveLength(1), {
      timeout: 5_000,
    });
    expect(cardTitles()[0]).toContain('Croissant pur beurre');
    // The categories come from a request of their own, which may answer last.
    await vi.waitFor(() => expect(pressed()).toBe('Pâtisseries'), {
      timeout: 5_000,
    });
  });

  it('shows the whole shop for a category the URL made up', async () => {
    open('/catalogue?category=nulle-part&q=a&q=b');
    await shows('Espresso');
    expect(pressed()).toBe('Tout');
    expect(search().value).toBe('');
  });

  it('writes the filters to the URL: typing replaces the entry, a category adds one', async () => {
    open('/catalogue');
    await shows('Espresso');
    const entries = window.history.length;

    type('cro');
    type('croi');
    await vi.waitFor(() => expect(window.location.search).toBe('?q=croi'));
    expect(window.history.length).toBe(entries);

    type('');
    await vi.waitFor(() => expect(window.location.search).toBe(''));
    const drinks = [...element.querySelectorAll<HTMLButtonElement>('.chip')][1];
    drinks.click();
    CraftTestBed.tick();
    await vi.waitFor(() =>
      expect(window.location.search).toMatch(/^\?category=/),
    );
    expect(window.history.length).toBe(entries + 1);
    drinks.click();
    CraftTestBed.tick();
    await Promise.resolve();
    expect(window.history.length).toBe(entries + 1);

    window.history.back();
    await vi.waitFor(() => expect(pressed()).toBe('Tout'));
    expect(window.location.search).toBe('');
  });

  it('tells a failed search from an empty one, and retries it', async () => {
    const serverFetch = globalThis.fetch;
    let down = true;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) =>
      down && input.startsWith('/api/catalog/search')
        ? Response.json(
            { code: 'STORE_ERROR', message: 'Base indisponible.' },
            { status: 500 },
          )
        : serverFetch(input, init),
    );

    open('/catalogue?q=croissant');
    await shows('Le catalogue n’a pas répondu.');
    expect(element.textContent).not.toContain('Aucun produit ne correspond.');

    down = false;
    (await button('Réessayer')).click();
    CraftTestBed.tick();
    await shows('Croissant pur beurre');
    expect(element.textContent).not.toContain('Le catalogue n’a pas répondu.');
  }, 20_000);

  it('tells a lost connection from an empty search', async () => {
    const serverFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (input.startsWith('/api/catalog/search'))
        throw new TypeError('Failed to fetch');
      return serverFetch(input, init);
    });
    open('/catalogue?q=croissant');
    await shows('Le catalogue n’a pas répondu.');
  }, 20_000);

  it('pages through the catalogue, the page living in the URL', async () => {
    open('/catalogue');
    await shows('Page 1 sur 2 · 6 produits');
    expect(cardTitles()).toHaveLength(4);
    const previous = await button('← Précédente');
    expect(previous.getAttribute('aria-disabled')).toBe('true');
    const entries = window.history.length;
    previous.click();

    (await button('Suivante →')).click();
    CraftTestBed.tick();
    await shows('Page 2 sur 2');
    expect(window.location.search).toBe('?page=2');
    expect(window.history.length).toBe(entries + 1);
    expect(cardTitles()).toHaveLength(2);

    window.history.back();
    await shows('Page 1 sur 2');
    expect(window.location.search).toBe('');
  });

  it('goes back to the first page when a filter changes', async () => {
    open('/catalogue?page=2');
    await shows('Page 2 sur 2');
    type('e');
    await shows('Page 1 sur');
    expect(window.location.search).toBe('?q=e');

    open('/catalogue?page=2');
    await shows('Page 2 sur 2');
    [...element.querySelectorAll<HTMLButtonElement>('.chip')][1].click();
    CraftTestBed.tick();
    await shows('Page 1 sur 1');
    expect(window.location.search).toMatch(/^\?category=[^&]+$/);
  });

  it.each(['99', '0', '-3', 'deux'])(
    'keeps a page on screen for ?page=%s',
    async (page) => {
      open(`/catalogue?page=${page}`);
      await shows(page === '99' ? 'Page 2 sur 2' : 'Page 1 sur 2');
    },
  );
});
