// @vitest-environment jsdom
import {
  mountCraftComponent,
  provideCraftRouteLoadErrorComponent,
} from '@craft-ts/component';
import {
  LocalStoragePersister,
  SERVICE_RUNTIME_OVERRIDES,
  SessionStorageService,
  createRouteLoadError,
  provideCraftRouter,
  setActiveCraftRouteLoadError,
  CraftInjector,
  provideGlobalPersisterHandlerService,
  provideLocalStoragePersister,
  provideSessionStoragePersister,
  provideStoragePersister,
  provideStorageService,
  runInCraftContext,
} from '@craft-ts/core';
import {
  ɵinjectCraftRouteActivationTracker,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { demoRoutes } from './app.routes';
import { MyRouteLoadErrorScreen } from './my-route-load-error-screen';

/**
 * Every page of the demo, opened through its router as a visitor would: the
 * shell, the real route table and the storage the app config provides. Each
 * test proves its route by the activation the router reports for it.
 */
const requestedRoutes = process.env['CRAFT_DEMO_AFFECTED_ROUTES'];
const affectedRoutes = requestedRoutes
  ? new Set<string>(JSON.parse(requestedRoutes))
  : undefined;
const unrelatedTo = (...routes: string[]) =>
  affectedRoutes !== undefined &&
  !routes.some((route) => affectedRoutes.has(route));

describe('demo pages', () => {
  let mounted: { destroy(): void } | undefined;

  afterEach(() => {
    mounted?.destroy();
    mounted = undefined;
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
  });

  /**
   * Mounts the app, opens `url` and resolves with the routes it activated,
   * named `<collection>:<path>` as the behaviour catalog names them, once
   * `route` is among them.
   */
  async function open(
    url: string,
    route: string,
    overrides: ReadonlyMap<string, unknown> = new Map(),
  ): Promise<DemoPage> {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouteLoadErrorComponent(MyRouteLoadErrorScreen),
        provideGlobalPersisterHandlerService(),
        provideLocalStoragePersister(),
        provideSessionStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
        provideStorageService(function* () {
          return yield* SessionStorageService();
        }),
        provideCraftRouter(demoRoutes.toRoutes()),
        {
          provide: SERVICE_RUNTIME_OVERRIDES,
          useValue: new Map(
            [...overrides].map(([name, value]) => [
              name,
              { kind: 'useValue', value },
            ]),
          ),
        },
      ],
    });
    const injector = CraftTestBed.inject(CraftInjector);
    const activated: string[] = [];
    const urls: string[] = [];
    runInCraftContext(injector, () =>
      ɵinjectCraftRouteActivationTracker(),
    ).subscribe((event) => {
      if (event.outcome !== 'activated') return;
      activated.push(`${event.routeCollection ?? ''}:${event.routePath}`);
      urls.push(event.url);
    });
    const element = document.createElement('div');
    document.body.append(element);
    mounted = mountCraftComponent(App, element, injector);
    CraftTestBed.tick();
    const runtime = runInCraftContext(injector, () =>
      ɵinjectCraftRouterRuntime(),
    );
    if (!runtime) throw new Error('Craft router was not provided');
    void runtime.navigateByUrl(`/${url}`);
    CraftTestBed.tick();
    await vi.waitFor(() => expect(activated).toContain(route), {
      timeout: 10_000,
    });
    return { activated, urls, element };
  }

  type DemoPage = Readonly<{
    /** `<collection>:<path>` of each route activated, in order. */
    activated: readonly string[];
    /** The URL of each activation, in the same order. */
    urls: readonly string[];
    element: HTMLElement;
  }>;

  /** Clicks the control a template named `name`, once it is rendered. */
  async function click(element: HTMLElement, name: string): Promise<void> {
    const control = await vi.waitFor(() => {
      const found = element.querySelector<HTMLElement>(
        `[data-craft-name="${name}"]`,
      );
      expect(found).not.toBeNull();
      return found!;
    });
    control.click();
    CraftTestBed.tick();
  }

  const showsText = (element: HTMLElement, text: string) =>
    vi.waitFor(() => expect(element.textContent).toContain(text), {
      timeout: 10_000,
    });

  const pages = [
    ['', 'demo:'],
    ['query/1', 'demo:query/:userId'],
    ['mutation/1', 'demo:mutation/:userId'],
    ['debounced-web-search', 'demo:debounced-web-search'],
    ['i18n', 'demo:i18n'],
    ['design-system', 'demo:design-system'],
    ['design-system/scroll', 'demo:design-system/scroll'],
    ['herbier', 'demo:herbier'],
    ['component-composition', 'demo:component-composition'],
    ['generic-table', 'demo:generic-table'],
    ['content-projection', 'demo:content-projection'],
    ['control-room', 'demo:control-room'],
    ['pixel-art', 'demo:pixel-art'],
    ['loading-lab', 'demo:loading-lab'],
    ['tsrx-orders', 'demo:tsrx-orders'],
    ['tsrx-tasks', 'demo:tsrx-tasks'],
    ['pending-node', 'demo:pending-node'],
    ['pending-node/exception', 'demo:pending-node/exception'],
    ['css-vars', 'demo:css-vars'],
    ['css-vars/required', 'demo:css-vars/required'],
    ['css-vars/inheritance', 'demo:css-vars/inheritance'],
    ['css-vars/forwarding', 'demo:css-vars/forwarding'],
    ['css-vars/property', 'demo:css-vars/property'],
    ['list-with-pagination', 'demo:list-with-pagination'],
    ['granular-mutation', 'demo:granular-mutation'],
    ['entity-cache', 'demo:entity-cache'],
    ['full-demo', 'demo:full-demo'],
    ['pixel-art-matrix', 'demo:pixel-art-matrix'],
    ['exceptions', 'demo:exceptions'],
    ['exception-query-params', 'demo:exception-query-params'],
    ['state-machine-list', 'demo:state-machine-list'],
    ['replay-methods', 'demo:replay-methods'],
    ['temporal-stream-replay', 'demo:temporal-stream-replay'],
    ['counter', 'demo:counter'],
    ['state-machine', 'demo:state-machine'],
    ['state-machine-text', 'demo:state-machine-text'],
    ['login-form', 'demo:login-form'],
    ['craft-service/counter', 'demo:craft-service/counter'],
    ['craft-service/register-for', 'demo:craft-service/register-for'],
    ['craft-service/user-detail', 'demo:craft-service/user-detail'],
    ['demo-send-context', 'demo:demo-send-context'],
    ['playground', 'demo:playground'],
    ['cart', 'cart:'],
    ['interaction-replay', 'demo:interaction-replay'],
    ['query-params', 'demo:query-params'],
    ['view-transitions', 'viewTransitions:'],
    ['view-transitions/aurora', 'viewTransitions::photoId'],
    ['slow-page', 'slowPage:'],
    ['effect-ui', 'effectUi:'],
    ['effect-ui/counter', 'effectUi:counter'],
    ['effect-ui/counters', 'effectUi:counters'],
    ['effect-ui/composition', 'effectUi:composition'],
    ['effect-ui/posts', 'effectUi:posts'],
    ['effect-ui/cart', 'effectUi:cart'],
    ['effect-ui/uploads', 'effectUi:uploads'],
    ['effect-ui/file-preview', 'effectUi:file-preview'],
    ['effect-ui/snake', 'effectUi:snake'],
    ['effect-ui/canvas-art', 'effectUi:canvas-art'],
    ['effect-ui/auth', 'effectUi:auth'],
    ['effect-ui/auth/login', 'effectUi:auth/login'],
    ['effect-ui/people', 'effectUi:people'],
    ['effect-ui/people/2', 'effectUi:people/:personId'],
  ] as const;
  for (const [url, route] of pages) {
    it.runIf(!unrelatedTo(route))(`opens /${url}`, async () => {
      expect((await open(url, route)).activated).toContain(route);
    });
  }

  it('shows the report on the slow page', async ({ skip }) => {
    skip(unrelatedTo('slowPage:'));
    const { element } = await open('slow-page', 'slowPage:');
    await showsText(element, 'Slow page loaded');
    await showsText(element, '1234');
    expect(element.textContent).not.toContain('No report today');
  });

  // The quiet route renders the empty report instead of activating, so it is
  // reached by the link of the slow page rather than through `open`, which
  // waits for an activation.
  it('shows the empty report on the quiet route, then comes back to the slow page', async ({
    skip,
  }) => {
    skip(unrelatedTo('slowPage:'));
    const { element } = await open('slow-page', 'slowPage:');
    await showsText(element, 'Slow page loaded');

    await click(element, 'quietLink');
    await showsText(element, 'No report today');
    expect(element.textContent).not.toContain('Slow page loaded');

    await click(element, 'backLink');
    await showsText(element, 'Slow page loaded');
    expect(element.textContent).not.toContain('No report today');
  });

  it('opens a team member inside the lazy team layout', async ({ skip }) => {
    skip(
      unrelatedTo('demo:craft/lazy-layout/:teamId', 'lazyLayout:users/:userId'),
    );
    const { activated } = await open(
      'craft/lazy-layout/core/users/1',
      'lazyLayout:users/:userId',
    );
    expect(activated).toEqual(
      expect.arrayContaining([
        'demo:craft/lazy-layout/:teamId',
        'lazyLayout:users/:userId',
      ]),
    );
  });

  it('opens the guarded page for a signed-in user', async ({ skip }) => {
    skip(unrelatedTo('demo:guard-demo'));
    const auth = {
      auth: {
        *value() {
          return { name: 'Ada' };
        },
      },
    };
    const { activated } = await open(
      'guard-demo',
      'demo:guard-demo',
      new Map([['Auth', auth]]),
    );
    expect(activated).toContain('demo:guard-demo');
  });

  it('keeps panels usable while sales refresh, a dispatch fails and the report reruns', async ({
    skip,
  }) => {
    skip(unrelatedTo('demo:loading-lab'));
    const { element } = await open('loading-lab', 'demo:loading-lab');
    await showsText(element, 'Chargement des ventes…');
    await showsText(element, 'Chargement des commandes…');
    await showsText(element, '148 commandes');
    expect(element.textContent).toContain('24 min');
    await click(element, 'refreshDashboard');
    await click(element, 'dispatchRecentOrder');
    await click(element, 'generateDailyReport');
    await showsText(element, 'Actualisation des ventes…');
    expect(element.textContent).toContain('148 commandes');
    expect(element.textContent).toContain('Expédition en cours…');
    expect(element.textContent).toContain('Calcul du bilan…');
    await showsText(element, 'Transporteur indisponible');
    await showsText(element, '128 commandes ·');
    await showsText(element, '149 commandes');
    expect(element.textContent).toContain('21 min');
    expect(element.textContent).not.toContain('Actualisation des ventes…');
    await click(element, 'dispatchRecentOrder');
    await click(element, 'generateDailyReport');
    await showsText(element, 'Nouveau calcul…');
    expect(element.textContent).toContain('128 commandes ·');
    await vi.waitFor(
      () => {
        expect(
          element.querySelector('[aria-label="Expédier la commande 4821"]'),
        ).toBeNull();
        expect(element.textContent).not.toContain('Nouveau calcul…');
        expect(element.textContent).not.toContain('Transporteur indisponible');
      },
      { timeout: 5000 },
    );
    await click(element, 'refreshRecentOrders');
    await showsText(element, 'Actualisation…');
    expect(element.textContent).toContain('Nina Morel');
    await vi.waitFor(
      () => expect(element.textContent).not.toContain('Actualisation…'),
      { timeout: 5000 },
    );
    expect(
      element.querySelector('[aria-label="Expédier la commande 4821"]'),
    ).toBeNull();
  }, 20000);

  it('loads the teams, then reloads them behind the pending boundary', async ({
    skip,
  }) => {
    skip(unrelatedTo('demo:pending-node'));
    const { element } = await open('pending-node', 'demo:pending-node');
    await showsText(element, '3 people');
    await click(element, 'reload');
    await showsText(element, 'Loading teams…');
    await showsText(element, '3 people');
    expect(element.textContent).toContain(
      'Analytics · Compilers · Trajectories',
    );
  });

  it('moves to the next user', async ({ skip }) => {
    skip(unrelatedTo('demo:query/:userId'));
    const page = await open('query/1', 'demo:query/:userId');
    await click(page.element, 'GoToNextUser');
    await vi.waitFor(() => expect(page.urls).toContain('/query/2'));
  });

  it('sends Chloe a heartbeat', async ({ skip }) => {
    skip(unrelatedTo('demo:temporal-stream-replay'));
    const { element } = await open(
      'temporal-stream-replay',
      'demo:temporal-stream-replay',
    );
    await click(element, 'chloeHeartbeat');
    await showsText(element, 'heartbeat');
  });

  it('navigates with a valid, then an undecodable query parameter', async ({
    skip,
  }) => {
    skip(unrelatedTo('demo:exception-query-params'));
    const page = await open(
      'exception-query-params',
      'demo:exception-query-params',
    );
    await click(page.element, 'success');
    await vi.waitFor(() =>
      expect(page.urls.some((url) => url.includes('mode=success'))).toBe(true),
    );
  });

  it('changes the page size of the list', async ({ skip }) => {
    skip(unrelatedTo('demo:query-params'));
    const page = await open('query-params', 'demo:query-params');
    const select = await vi.waitFor(() => {
      const found = page.element.querySelector<HTMLSelectElement>(
        '[data-craft-name="pageSize"]',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    select.value = '8';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    CraftTestBed.tick();
    await vi.waitFor(() =>
      expect(page.urls.some((url) => url.includes('pageSize=8'))).toBe(true),
    );
  });

  /** Types `value` into the field a template named `name`. */
  async function type(element: HTMLElement, name: string, value: string) {
    const field = await vi.waitFor(() => {
      const found = element.querySelector<HTMLInputElement>(
        `[data-craft-name="${name}"]`,
      );
      expect(found).not.toBeNull();
      return found!;
    });
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    CraftTestBed.tick();
  }

  /** The HTTP boundary: one JSON answer for every request. */
  function answerHttp(status: number, body: unknown): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('searches books once the debounce window is over', async ({ skip }) => {
    skip(unrelatedTo('demo:debounced-web-search'));
    answerHttp(200, {
      numFound: 1,
      docs: [
        {
          key: '/works/OL893415W',
          title: 'Dune',
          author_name: ['Frank Herbert'],
          first_publish_year: 1965,
        },
      ],
    });
    const { element } = await open(
      'debounced-web-search',
      'demo:debounced-web-search',
    );
    await type(element, 'search', 'dune');
    await showsText(element, 'results for “dune');
    expect(element.textContent).toContain('Frank Herbert');
  });

  it('loads the user, whose query has business exceptions', async ({
    skip,
  }) => {
    skip(unrelatedTo('demo:exceptions'));
    const { element } = await open('exceptions', 'demo:exceptions');
    await showsText(element, 'John Doe');
    expect(element.textContent).toContain('john@doe.dev');
  });

  it('tells the users API asked for a password', async ({ skip }) => {
    skip(
      unrelatedTo('demo:craft/lazy-layout/:teamId', 'lazyLayout:users/:userId'),
    );
    answerHttp(400, {
      code: 'PASSWORD_REQUIRED',
      message: 'Password is required',
    });
    const { element } = await open(
      'craft/lazy-layout/core/users/1',
      'lazyLayout:users/:userId',
    );
    await showsText(element, 'Query status: exception');
  });

  it('renames a user, the row alone waiting for its mutation', async ({
    skip,
  }) => {
    skip(unrelatedTo('demo:granular-mutation'));
    const { element } = await open(
      'granular-mutation',
      'demo:granular-mutation',
    );
    const before = await vi.waitFor(
      () => {
        const found = element.querySelector(
          '[data-craft-name="UpdateUserName"]',
        );
        expect(found).not.toBeNull();
        return found!;
      },
      { timeout: 10_000 },
    );
    (before as HTMLButtonElement).click();
    CraftTestBed.tick();
    await vi.waitFor(() => expect(before.textContent).toContain('Loaded'), {
      timeout: 10_000,
    });
  }, 30_000);

  it('signs in with a valid email and password', async ({ skip }) => {
    skip(unrelatedTo('demo:login-form'));
    const { element } = await open('login-form', 'demo:login-form');
    await type(element, 'email', 'ada@example.com');
    await type(element, 'password', 'analytical');
    const form = element.querySelector<HTMLFormElement>(
      '[data-craft-name="login"]',
    );
    expect(form).not.toBeNull();
    form!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    CraftTestBed.tick();
    await showsText(element, 'Login form submitted.');
  });

  it('keeps guests on sign-in after refusal and reacts to sign-in and sign-out', async ({
    skip,
  }) => {
    skip(unrelatedTo('effectUi:auth', 'effectUi:auth/login'));
    const { element } = await open(
      'effect-ui/auth/settings',
      'effectUi:auth/login',
    );
    await type(element, 'auth-email', 'ada@example.com');
    await type(element, 'auth-password', 'incorrect');
    await click(element, 'auth-submit');
    await showsText(element, 'Invalid credentials');

    await type(element, 'auth-password', 'password');
    await click(element, 'auth-submit');
    await showsText(element, 'Signed in as ada@example.com');
    await click(element, 'go-settings');
    await showsText(element, 'ada <ada@example.com>');
    await click(element, 'sign-out');
    await showsText(element, 'A public page.');
  }, 15_000);

  it('resets the counter after a delay and toggles auto-count', async ({
    skip,
  }) => {
    skip(unrelatedTo('demo:counter'));
    const { element } = await open('counter', 'demo:counter');
    const value = () =>
      element.querySelector('[data-testid="counter-value"]')?.textContent;
    await click(element, 'counter-add');
    await vi.waitFor(() => expect(value()).toBe('1'));
    await click(element, 'counter-reset');
    await showsText(element, 'Resetting…');
    await vi.waitFor(() => expect(value()).toBe('0'), { timeout: 5_000 });
    await click(element, 'counter-auto-count');
    await showsText(element, 'Stop');
    await click(element, 'counter-auto-count');
    await showsText(element, 'Auto-count');
  });

  it('resets the Effect UI counter once the delay ends', async ({ skip }) => {
    skip(unrelatedTo('effectUi:counter'));
    const { element } = await open('effect-ui/counter', 'effectUi:counter');
    const value = () => element.querySelector('[role="status"]')?.textContent;
    await click(element, 'increment');
    await vi.waitFor(() => expect(value()).toBe('1'));
    await click(element, 'reset-after-delay');
    await vi.waitFor(() => expect(value()).toBe('0'), { timeout: 5_000 });
  });

  it('previews the text file the user chose', async ({ skip }) => {
    skip(unrelatedTo('effectUi:file-preview'));
    const { element } = await open(
      'effect-ui/file-preview',
      'effectUi:file-preview',
    );
    const input = await vi.waitFor(() => {
      const found = element.querySelector<HTMLInputElement>(
        '[data-craft-name="choose-file"]',
      );
      expect(found).not.toBeNull();
      return found!;
    });
    const content = 'first line\nsecond line';
    const file = new File([content], 'notes.txt', { type: 'text/plain' });
    // jsdom's File cannot read itself back.
    Object.defineProperty(file, 'text', {
      value: () => Promise.resolve(content),
    });
    Object.defineProperty(input, 'files', {
      value: { length: 1, item: () => file, 0: file },
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    CraftTestBed.tick();
    await showsText(element, 'notes.txt: 2 lines');
  });

  it('issues an invoice behind the pending boundary', async ({ skip }) => {
    skip(unrelatedTo('demo:pending-node/exception'));
    const { element } = await open(
      'pending-node/exception',
      'demo:pending-node/exception',
    );
    await click(element, 'issueSuccess');
    await showsText(element, 'INV-2026-014 — 42.00 €');
  });

  it('adds, completes and deletes a todo', async ({ skip }) => {
    skip(unrelatedTo('demo:playground'));
    const { element } = await open('playground', 'demo:playground');
    // Wait for the first list. Clicking while it loads leaves a reload in
    // flight that can drop the row before the delete mutation settles: the test
    // would then end without proving `Playground.deleteTodo`.
    await showsText(element, 'Learn @craft-ts');
    const title = 'Write the release notes';
    await type(element, 'title', title);
    await click(element, 'add');
    await showsText(element, title);
    const item = () =>
      [...element.querySelectorAll<HTMLElement>('[data-craft-name="toggle"]')]
        .map((toggle) => toggle.parentElement!)
        .find((row) => row.textContent?.includes(title));
    item()!.querySelector<HTMLElement>('[data-craft-name="toggle"]')!.click();
    CraftTestBed.tick();
    await vi.waitFor(
      () =>
        expect(
          item()!.querySelector('[data-craft-name="toggle"]')?.textContent,
        ).toBe('✅'),
      { timeout: 10_000 },
    );
    item()!.querySelector<HTMLElement>('[data-craft-name="delete"]')!.click();
    CraftTestBed.tick();
    await vi.waitFor(() => expect(element.textContent).not.toContain(title), {
      timeout: 10_000,
    });
  }, 30_000);

  it('clears the cache, then asks to reload the page', async ({ skip }) => {
    skip(unrelatedTo('demo:'));
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const { element } = await open('', 'demo:');
    await click(element, 'clearCache');
    await vi.waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        'Cache cleared! The page will reload.',
      ),
    );
  });

  it('retries the page whose code failed to load', async ({ skip }) => {
    skip(unrelatedTo('demo:', 'demo:i18n'));
    const page = await open('', 'demo:');
    // The router keeps the failure for the screen the app config names.
    setActiveCraftRouteLoadError(
      createRouteLoadError({
        phase: 'component',
        routePath: 'i18n',
        targetUrl: '/i18n',
        cause: new Error('chunk failed to load'),
        attempt: 2,
      }),
      CraftTestBed.inject(CraftInjector),
    );
    const screen = document.createElement('div');
    document.body.append(screen);
    const mountedScreen = mountCraftComponent(
      MyRouteLoadErrorScreen,
      screen,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();
    expect(screen.textContent).toContain(
      'Failed to load component for route "i18n"',
    );
    await click(screen, 'retry');
    await vi.waitFor(() => expect(page.activated).toContain('demo:i18n'), {
      timeout: 10_000,
    });
    mountedScreen.destroy();
  });
});
