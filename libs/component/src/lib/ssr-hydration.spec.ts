// @vitest-environment jsdom
import {
  craftExpose,
  craftService,
  craftSleep,
  CraftSsrTimeoutError,
  CraftUnhandledSsrResolutionError,
  provideCraftSsrPolicy,
  craftComputed,
  craftRoute,
  craftRouteTarget,
  craftRoutes,
  provideCraftRouter,
  craftSignal,
  craftStateMachine,
  initStateMachine,
  markYieldableValue,
  on$,
  provideStorageService,
  query,
  SessionStorageService,
  settled,
  source$,
  state,
  transitionStep,
  type CraftServiceInput,
  craftMethod,
  withA11yNavigationFocus,
  withBackNavigation,
  withProviders,
  withStateMachineHistory,
  withTransitionTimings,
  runInCraftContext,
} from '@craft-ts/core';
import {
  ɵinjectCraftPrimitiveRegistry,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncStateNode,
  button,
  content,
  CraftRouterOutlet,
  craftComponent,
  div,
  forNode,
  hydrateCraft,
  p,
  ifNode,
  li,
  loadCraftComponent,
  pendingNode,
  provideCraftRootComponent,
  renderContent,
  renderCraft,
  startCraft,
  span,
  ul,
  type ContentSlot,
  type CraftComponent,
  type Input,
} from '../index';
import { slotted } from './async-slot.fixture';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

function configFor(component: CraftComponent<any>) {
  return uncheckedAppConfig({
    providers: [provideCraftRootComponent(component)],
  });
}

describe('Craft SSR and hydration', () => {
  beforeEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  it('renders deterministic HTML, CSS and a serializable state snapshot', async () => {
    const { SsrCounterView, provideSsrCounterView } = craftService(
      { name: 'ssrCounterView', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly initial: CraftServiceInput<number> };
      }) {
        const { initial } = inputs.$provided;

        yield* state('count', yield* initial(), function* ({ update }) {
          yield* craftMethod('increment', () => update((value) => value + 1));
        });
      },
    );

    const counter = craftComponent(
      'SsrCounter',
      function* (inputs: { readonly initial: Input<number> }) {
        const { count } = yield* SsrCounterView();
        return div([
          p({ class: 'value' }, function* () {
            return String(yield* count());
          }),
          button(
            {
              click: function* () {
                yield* count.increment();
              },
            },
            '+',
          ),
        ]);
      },
    ).pipe(
      withProviders(({ initial }) => [provideSsrCounterView({ initial })]),
    );
    const config = configFor(counter);

    // Le transfert est fermé par défaut : ces rendus déclarent la politique
    // de migration, qui transfère tout ce qui est sérialisable.
    const legacyTransfer = { transfer: { mode: 'legacy' } } as const;
    const first = await renderCraft({
      config,
      props: { initial: 42 },
      securityPolicy: legacyTransfer,
    });
    const second = await renderCraft({
      config,
      props: { initial: 42 },
      securityPolicy: legacyTransfer,
    });

    expect(first.html).toBe(second.html);
    expect(first.rootHtml).toContain(
      '<craft-root data-craft-hk="SsrCounter/0">',
    );
    expect(first.rootHtml).toContain('data-craft-hk="SsrCounter/0/0"');
    expect(first.rootHtml).toContain('>42<');
    expect(Object.values(first.snapshot.values)).toContain(42);
    expect(first.html).not.toContain('</script><script');
  });

  it('blocks for a declared query, transfers it, reuses DOM and avoids a client reload', async () => {
    const { SsrQueryAppView, provideSsrQueryAppView } = craftService(
      { name: 'ssrQueryAppView', providedIn: 'toProvide' },
      function* () {
        const users = yield* query('users', {
          params: () => true as const,
          loader: async () => {
            loads += 1;
            await Promise.resolve();
            return [{ id: '42', name: 'Ada' }];
          },
        });
        yield* craftComputed('firstName', function* () {
          return (yield* settled(users))[0].name;
        });
      },
    );

    let loads = 0;
    const app = craftComponent('SsrQueryApp', function* () {
      const { firstName, users } = yield* SsrQueryAppView();
      return div([
        slotted(asyncStateNode(users, { loading: () => p('loading') })),
        div([
          span({ class: 'name' }, firstName),
          button({ class: 'action', click: () => undefined }, 'action'),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]);
    }).pipe(withProviders(() => [provideSsrQueryAppView()]));
    const config = configFor(app);
    const rendered = await renderCraft({
      config,
      securityPolicy: { transfer: { mode: 'legacy' } },
    });

    expect(rendered.rootHtml).toContain('Ada');
    expect(rendered.rootHtml).not.toContain('loading');
    expect(Object.values(rendered.snapshot.queries)).toContainEqual(
      expect.objectContaining({ status: 'resolved' }),
    );
    expect(loads).toBe(1);

    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const nameBefore = host.querySelector('.name');
    const buttonBefore = host.querySelector('.action');
    const hydrated = hydrateCraft({ config, host });
    await Promise.resolve();

    expect(host.querySelector('.name')).toBe(nameBefore);
    expect(host.querySelector('.action')).toBe(buttonBefore);
    expect(host.querySelectorAll('.name')).toHaveLength(1);
    expect(host.textContent).toContain('Ada');
    expect(loads).toBe(1);
    expect(hydrated.mismatches).toEqual([]);
    hydrated.destroy();
  });

  it('does not load again on the client params rebuilt as an equal object', async () => {
    let loads = 0;
    const app = craftComponent('SsrObjectParamsApp', function* () {
      const users = yield* query('users', {
        params: () => ({ shop: 's1', sort: ['name'] }),
        loader: async ({ params }) => {
          loads += 1;
          await Promise.resolve();
          return { shop: params.shop };
        },
      });
      const shop = yield* craftComputed('shop', function* () {
        return (yield* settled(users)).shop;
      });
      return div([
        slotted(
          asyncStateNode(users, {
            loading: () => p('loading'),
            reloading: () => p('reloading'),
          }),
        ),
        span({ class: 'shop' }, shop).pipe(pendingNode({ ssr: 'block' })),
      ]);
    });
    const config = configFor(app);
    const rendered = await renderCraft({
      config,
      securityPolicy: { transfer: { mode: 'legacy' } },
    });
    expect(rendered.rootHtml).toContain('s1');
    expect(loads).toBe(1);

    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const hydrated = hydrateCraft({ config, host });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(host.textContent).toContain('s1');
    expect(loads).toBe(1);
    hydrated.destroy();
  });

  it('automatically hydrates an SSR host and bootstraps a plain host', async () => {
    const { AutoStartAppView, provideAutoStartAppView } = craftService(
      { name: 'autoStartAppView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const app = craftComponent('AutoStartApp', function* () {
      yield* AutoStartAppView();
      return p('ready');
    }).pipe(withProviders(() => [provideAutoStartAppView()]));
    const config = configFor(app);
    const rendered = await renderCraft({ config });

    document.body.innerHTML = rendered.html;
    const ssrHost = document.querySelector('craft-root')!;
    const hydrated = startCraft({ config });

    expect(hydrated).toHaveProperty('mismatches');
    expect(ssrHost.textContent).toBe('ready');
    hydrated.destroy();

    document.body.replaceChildren();
    const plainHost = document.createElement('craft-root');
    document.body.append(plainHost);
    const bootstrapped = startCraft({ config, host: plainHost });

    expect(plainHost.textContent).toBe('ready');
    expect(bootstrapped).not.toHaveProperty('mismatches');
    bootstrapped.destroy();
  });

  it('renders a fallback without waiting and rejects an undeclared server policy', async () => {
    const { SsrFallbackView, provideSsrFallbackView } = craftService(
      { name: 'ssrFallbackView', providedIn: 'toProvide' },
      function* () {
        const value = yield* query('slow', {
          params: () => true as const,
          loader: never,
        });
        yield* craftComputed('text', function* () {
          return yield* settled(value);
        });
      },
    );

    const never = () => new Promise<string>(() => undefined);
    const withPolicy = craftComponent('SsrFallback', function* () {
      const { text, slow } = yield* SsrFallbackView();
      return div([
        slotted(asyncStateNode(slow, { loading: () => p('skeleton') })),
        div(
          span(function* () {
            return String(yield* text());
          }),
        ).pipe(pendingNode({ ssr: 'fallback' })),
      ]);
    }).pipe(withProviders(() => [provideSsrFallbackView()]));
    const fallback = await renderCraft({
      config: configFor(withPolicy),
      timeoutMs: 20,
    });
    expect(fallback.rootHtml).toContain('skeleton');

    const { SsrUndeclaredView, provideSsrUndeclaredView } = craftService(
      { name: 'ssrUndeclaredView', providedIn: 'toProvide' },
      function* () {
        const value = yield* query('undeclared', {
          params: () => true as const,
          loader: never,
        });
        yield* craftComputed('text', function* () {
          return yield* settled(value);
        });
      },
    );

    const withoutPolicy = craftComponent('SsrUndeclared', function* () {
      const { text, undeclared } = yield* SsrUndeclaredView();
      return div([
        slotted(asyncStateNode(undeclared, { loading: () => p('waiting') })),
        div(
          span(function* () {
            return String(yield* text());
          }),
        ).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideSsrUndeclaredView()]));
    await expect(
      renderCraft({ config: configFor(withoutPolicy), timeoutMs: 20 }),
    ).rejects.toBeInstanceOf(CraftUnhandledSsrResolutionError);
  });

  it.each(['fallback', 'client'] as const)(
    'creates the source the server left out in %s mode, without a remount',
    async (ssr) => {
      const loads: Array<(value: string) => void> = [];
      const { SsrLeftOutView, provideSsrLeftOutView } = craftService(
        { name: 'ssrLeftOutView', providedIn: 'toProvide' },
        function* () {
          const value = yield* query('leftOut', {
            params: () => true as const,
            loader: () =>
              new Promise<string>((resolve) => {
                loads.push(resolve);
              }),
          });
          yield* craftComputed('text', function* () {
            return yield* settled(value);
          });
        },
      );
      const app = craftComponent(`SsrLeftOut-${ssr}`, function* () {
        const { text, leftOut } = yield* SsrLeftOutView();
        return div([
          slotted(asyncStateNode(leftOut, { loading: () => p('skeleton') })),
          div(
            span(function* () {
              return String(yield* text());
            }),
          ).pipe(pendingNode({ ssr })),
          p({ class: 'after' }, 'after'),
        ]);
      }).pipe(withProviders(() => [provideSsrLeftOutView()]));
      const config = configFor(app);
      const rendered = await renderCraft({ config });
      expect(rendered.rootHtml).toContain('skeleton');
      expect(rendered.rootHtml).not.toContain('craft-pending-source');
      document.body.innerHTML = rendered.html;
      const host = document.querySelector('craft-root');
      const after = document.querySelector('.after');

      loads.length = 0;
      const hydrated = hydrateCraft({ config, host: host ?? undefined });
      expect(host?.textContent).toBe('skeletonafter');
      await vi.waitFor(() => expect(loads).toHaveLength(1));
      loads[0]('ready');
      await vi.waitFor(() => expect(host?.textContent).toBe('readyafter'));

      expect(hydrated.mismatches).toEqual([]);
      expect(document.querySelector('.after')).toBe(after);
      hydrated.destroy();
    },
  );

  it('still reports a source that was sent and then went missing', async () => {
    const { SsrTamperedView, provideSsrTamperedView } = craftService(
      { name: 'ssrTamperedView', providedIn: 'toProvide' },
      function* () {
        yield* state('label', 'ready');
      },
    );
    const app = craftComponent('SsrTampered', function* () {
      const { label } = yield* SsrTamperedView();
      return div([
        div(
          span(function* () {
            return yield* label();
          }),
        ).pipe(pendingNode({ ssr: 'block' })),
      ]);
    }).pipe(withProviders(() => [provideSsrTamperedView()]));
    const config = configFor(app);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    document.querySelector('craft-root span')?.remove();

    const hydrated = hydrateCraft({
      config,
      host: document.querySelector('craft-root') ?? undefined,
    });
    expect(hydrated.mismatches).toEqual([
      expect.objectContaining({
        reason: 'element-absent',
        expected: '<span>',
      }),
    ]);
    expect(document.querySelector('craft-root')?.textContent).toBe('ready');
    hydrated.destroy();
  });

  it('times out blocking sources and propagates request cancellation', async () => {
    const { SsrNeverSettlesView, provideSsrNeverSettlesView } = craftService(
      { name: 'ssrNeverSettlesView', providedIn: 'toProvide' },
      function* () {
        const value = yield* query('neverSettles', {
          params: () => true as const,
          loader: () => new Promise<string>(() => undefined),
        });
        yield* craftComputed('text', function* () {
          return yield* settled(value);
        });
      },
    );

    const app = craftComponent('SsrNeverSettles', function* () {
      const { text, neverSettles } = yield* SsrNeverSettlesView();
      return div([
        slotted(asyncStateNode(neverSettles, { loading: () => p('waiting') })),
        div(
          span(function* () {
            return String(yield* text());
          }),
        ).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideSsrNeverSettlesView()]));
    const config = {
      providers: [
        provideCraftRootComponent(app),
        provideCraftSsrPolicy({ mode: 'block', timeoutMs: 5 }),
      ] as const,
    };

    await expect(
      renderCraft({ config, timeoutMs: 1_000 }),
    ).rejects.toMatchObject({
      name: CraftSsrTimeoutError.name,
      timeoutMs: 5,
      sources: ['neverSettles'],
    });

    const controller = new AbortController();
    const reason = new Error('request disconnected');
    controller.abort(reason);
    await expect(
      renderCraft({ config, timeoutMs: 1_000, signal: controller.signal }),
    ).rejects.toBe(reason);
  });

  it('uses the route policy by default, lets a local block override it, and skips client queries', async () => {
    const { RoutePolicyDefaultView, provideRoutePolicyDefaultView } =
      craftService(
        { name: 'routePolicyDefaultView', providedIn: 'toProvide' },
        function* () {
          const value = yield* query('routeValue', {
            params: () => true as const,
            loader: async () => {
              routeLoads += 1;
              return 'route ready';
            },
          });
          yield* craftComputed('text', function* () {
            return yield* settled(value);
          });
        },
      );

    let routeLoads = 0;
    const routeDefault = craftComponent('RoutePolicyDefault', function* () {
      const { text, routeValue } = yield* RoutePolicyDefaultView();
      return div([
        slotted(
          asyncStateNode(routeValue, { loading: () => p('route shell') }),
        ),
        div(
          span(function* () {
            return String(yield* text());
          }),
        ).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideRoutePolicyDefaultView()]));
    const routeResult = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(routeDefault),
          provideCraftSsrPolicy({ mode: 'block' }),
        ] as const,
      },
    });
    expect(routeResult.rootHtml).toContain('route ready');
    expect(routeLoads).toBe(1);

    const { LocalClientPolicyView, provideLocalClientPolicyView } =
      craftService(
        { name: 'localClientPolicyView', providedIn: 'toProvide' },
        function* () {
          const value = yield* query('clientValue', {
            params: () => true as const,
            loader: async () => {
              clientLoads += 1;
              return 'must not render';
            },
          });
          yield* craftComputed('text', function* () {
            return yield* settled(value);
          });
        },
      );

    let clientLoads = 0;
    const localClient = craftComponent('LocalClientPolicy', function* () {
      const { text, clientValue } = yield* LocalClientPolicyView();
      return div([
        slotted(
          asyncStateNode(clientValue, { loading: () => p('client shell') }),
        ),
        div(
          span(function* () {
            return String(yield* text());
          }),
        ).pipe(pendingNode({ ssr: 'client' })),
      ]);
    }).pipe(withProviders(() => [provideLocalClientPolicyView()]));
    const clientResult = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(localClient),
          provideCraftSsrPolicy({ mode: 'block' }),
        ] as const,
      },
    });
    expect(clientResult.rootHtml).toContain('client shell');
    expect(clientLoads).toBe(0);
  });

  it('waits for the initial lazy route before serializing its HTML', async () => {
    let lazyLoads = 0;
    const { LazySsrPageView, provideLazySsrPageView } = craftService(
      { name: 'lazySsrPageView', providedIn: 'toProvide' },
      function* () {
        const value = yield* query('lazyRouteValue', {
          params: () => true as const,
          loader: async () => {
            queryLoads += 1;
            return 'lazy route ready';
          },
        });
        yield* craftComputed('text', function* () {
          return yield* settled(value);
        });
      },
    );

    let queryLoads = 0;
    const page = craftComponent('LazySsrPage', function* () {
      const { text, lazyRouteValue } = yield* LazySsrPageView();
      return div([
        slotted(
          asyncStateNode(lazyRouteValue, { loading: () => p('lazy pending') }),
        ),
        p({ class: 'lazy-page' }, function* () {
          return String(yield* text());
        }).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideLazySsrPageView()]));
    const { ssrRoutes } = craftRoutes('ssr', [
      {
        path: 'lazy',
        ...loadCraftComponent(async () => {
          lazyLoads += 1;
          await Promise.resolve();
          return page;
        }),
        ssr: { mode: 'block' },
      },
    ]);
    const config = {
      providers: [
        provideCraftRootComponent(CraftRouterOutlet),
        ...provideCraftRouter(ssrRoutes.toRoutes()),
      ] as const,
    };

    const rendered = await renderCraft({
      config,
      url: '/lazy',
      securityPolicy: { transfer: { mode: 'legacy' } },
    });

    expect(rendered.rootHtml).toContain('lazy route ready');
    expect(rendered.rootHtml).toContain('class="lazy-page"');
    expect(lazyLoads).toBe(1);
    expect(queryLoads).toBe(1);
    expect(Object.values(rendered.snapshot.queries)).toContainEqual(
      expect.objectContaining({
        status: 'resolved',
        value: 'lazy route ready',
      }),
    );
  });

  it('provides a route-scoped service to a lazy routed component through .withProviders', async () => {
    let lazyLoads = 0;
    const { LazyScopedView, provideLazyScopedView } = craftService(
      { name: 'lazyScopedView', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('text', 'from the route');
      },
    );
    const page = craftComponent('LazyScopedPage', () =>
      p({ class: 'scoped-page' }, LazyScopedView.text),
    );
    const { scopedRoutes } = craftRoutes('scoped', [
      craftRoute('lazy', {
        ...loadCraftComponent(async () => {
          lazyLoads += 1;
          await Promise.resolve();
          return page;
        }),
        ssr: { mode: 'block' },
      }).withProviders(() => [provideLazyScopedView()]),
    ]);

    const rendered = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(CraftRouterOutlet),
          ...provideCraftRouter(scopedRoutes.toRoutes()),
        ] as const,
      },
      url: '/lazy',
      securityPolicy: { transfer: { mode: 'legacy' } },
    });

    expect(rendered.rootHtml).toContain('from the route');
    expect(lazyLoads).toBe(1);
  });

  it('provides a service to a child collection route through .withProviders', async () => {
    const { ChildMarker, provideChildMarker } = craftService(
      { name: 'childMarker', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('text', 'child service');
      },
    );
    const child = craftComponent('NestedChildPage', () =>
      p({ class: 'nested-child' }, ChildMarker.text),
    );
    const parent = craftComponent('NestedParentPage', () =>
      div([p('parent'), CraftRouterOutlet()]),
    );
    const { nestedChildRoutes } = craftRoutes('nestedChild', [
      craftRoute('child', {
        ...loadCraftComponent(async () => child),
      }).withProviders(() => [provideChildMarker()]),
    ]);
    const { nestedRoutes } = craftRoutes('nested', [
      {
        path: 'parent',
        ...loadCraftComponent(async () => parent),
        children: nestedChildRoutes.toRoutes(),
      },
    ]);

    const rendered = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(CraftRouterOutlet),
          ...provideCraftRouter(nestedRoutes.toRoutes()),
        ] as const,
      },
      url: '/parent/child',
      securityPolicy: { transfer: { mode: 'legacy' } },
    });

    expect(rendered.rootHtml).toContain('child service');
  });

  it('keeps SSR DOM and hydration markers until an initial lazy route loads', async () => {
    const { HydratedLazyPageView, provideHydratedLazyPageView } = craftService(
      { name: 'hydratedLazyPageView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const page = craftComponent('HydratedLazyPage', function* () {
      yield* HydratedLazyPageView();
      return p({ class: 'hydrated-lazy-page' }, 'hydrated lazy route');
    }).pipe(withProviders(() => [provideHydratedLazyPageView()]));
    const { HydratedNextPageView, provideHydratedNextPageView } = craftService(
      { name: 'hydratedNextPageView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const nextPage = craftComponent('HydratedNextPage', function* () {
      yield* HydratedNextPageView();
      return p({ class: 'hydrated-next-page' }, 'next lazy route');
    }).pipe(withProviders(() => [provideHydratedNextPageView()]));
    const createConfig = () => {
      const { hydrationLazyRoutes } = craftRoutes('hydration-lazy', [
        {
          path: 'lazy',
          ...loadCraftComponent(async () => {
            await new Promise<void>((resolve) => setTimeout(resolve, 10));
            return page;
          }),
        },
        {
          path: 'next',
          ...loadCraftComponent(async () => {
            await new Promise<void>((resolve) => setTimeout(resolve, 10));
            return nextPage;
          }),
        },
      ]);
      return {
        providers: [
          provideCraftRootComponent(CraftRouterOutlet),
          ...provideCraftRouter(hydrationLazyRoutes.toRoutes()),
        ] as const,
      };
    };

    const rendered = await renderCraft({
      config: createConfig(),
      url: '/lazy',
    });
    window.history.replaceState({}, '', '/lazy');
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const serverPage = host.querySelector('.hydrated-lazy-page');

    const hydrated = hydrateCraft({ config: createConfig(), host });
    await new Promise<void>((resolve) => setTimeout(resolve, 30));

    expect(host.querySelector('.hydrated-lazy-page')).toBe(serverPage);
    expect(host.textContent).toContain('hydrated lazy route');
    expect(hydrated.mismatches).toEqual([]);

    const router = hydrated.injector.run(() => ɵinjectCraftRouterRuntime());
    if (!router) throw new Error('CraftRouter runtime was not provided');
    await router.navigateByUrl('/next');
    await new Promise<void>((resolve) => setTimeout(resolve, 30));

    expect(host.querySelector('.hydrated-next-page')).not.toBeNull();
    expect(host.textContent).toContain('next lazy route');
    hydrated.destroy();
  });

  it('names the active route when its async source has no SSR policy', async () => {
    const { UndeclaredRoutePageView, provideUndeclaredRoutePageView } =
      craftService(
        { name: 'undeclaredRoutePageView', providedIn: 'toProvide' },
        function* () {
          const value = yield* query('routeWithoutPolicy', {
            params: () => true as const,
            loader: () => new Promise<string>(() => undefined),
          });
          yield* craftComputed('text', function* () {
            return yield* settled(value);
          });
        },
      );

    const page = craftComponent('UndeclaredRoutePage', function* () {
      const { text, routeWithoutPolicy } = yield* UndeclaredRoutePageView();
      return div([
        slotted(
          asyncStateNode(routeWithoutPolicy, { loading: () => p('pending') }),
        ),
        p(function* () {
          return String(yield* text());
        }).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideUndeclaredRoutePageView()]));
    const { missingPolicyRoutes } = craftRoutes('missing-policy', [
      {
        path: 'missing-policy',
        ...loadCraftComponent(async () => page),
      },
    ]);

    await expect(
      renderCraft({
        url: '/missing-policy',
        config: {
          providers: [
            provideCraftRootComponent(CraftRouterOutlet),
            ...provideCraftRouter(missingPolicyRoutes.toRoutes()),
          ] as const,
        },
      }),
    ).rejects.toMatchObject({
      name: 'CraftUnhandledSsrResolutionError',
      source: 'routeWithoutPolicy',
      route: 'missing-policy',
    });
  });

  it('gives projected content keys of its own, so two slots of one declarer never share them', async () => {
    const Box = craftComponent(
      'ProjectionBox',
      (input: { readonly body: ContentSlot }) =>
        div({ class: 'box' }, renderContent('body', input.body)),
    );
    // One component declares the content of two boxes, and has a paragraph of its
    // own first: all three used to be numbered from the declarer, starting at 0.
    const page = craftComponent('ProjectionPage', () =>
      div([
        p({ class: 'own' }, 'own'),
        Box({ body: content(() => p({ class: 'first' }, 'first slot')) }),
        Box({ body: content(() => p({ class: 'second' }, 'second slot')) }),
      ]),
    );
    const config = configFor(page);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;

    const keys = [...host.querySelectorAll('[data-craft-hk]')].map((node) =>
      node.getAttribute('data-craft-hk'),
    );
    expect(new Set(keys).size).toBe(keys.length);

    const hydrated = hydrateCraft({ config, host });
    expect(hydrated.mismatches).toEqual([]);
    expect(host.textContent).toBe('ownfirst slotsecond slot');
    hydrated.destroy();
  });

  it('hydrates content projected through two components, one inside the other', async () => {
    const Box = craftComponent(
      'NestedBox',
      (input: { readonly body: ContentSlot }) =>
        div({ class: 'box' }, renderContent('body', input.body)),
    );
    // What a docs page is: a frame that projects the page, whose page projects the
    // body of each callout.
    const Inner = craftComponent('NestedInner', () =>
      div({ class: 'inner' }, [
        p('before'),
        Box({ body: content(() => p({ class: 'deep' }, 'deep slot')) }),
      ]),
    );
    const Frame = craftComponent(
      'NestedFrame',
      (input: { readonly body: ContentSlot }) =>
        div({ class: 'frame' }, [
          p('chrome'),
          div({ class: 'article' }, renderContent('body', input.body)),
        ]),
    );
    const root = craftComponent('NestedRoot', () =>
      Frame({ body: content(() => Inner({})) }),
    );
    const config = configFor(root);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const before = host.textContent;

    const hydrated = hydrateCraft({ config, host });
    expect(hydrated.mismatches).toEqual([]);
    expect(host.textContent).toBe(before);
    expect(host.textContent).toBe('chromebeforedeep slot');
    hydrated.destroy();
  });

  it('keeps projected content when the component that declares it renders again after hydration', async () => {
    const { RerenderView, provideRerenderView } = craftService(
      { name: 'rerenderView', providedIn: 'toProvide' },
      function* () {
        const ticks = yield* state('ticks', 0, function* ({ update }) {
          yield* craftMethod('tick', () => update((value) => value + 1));
        });
        yield* craftExpose('tick', ticks.tick);
      },
    );
    const Frame = craftComponent(
      'RerenderFrame',
      (input: { readonly body: ContentSlot }) =>
        div({ class: 'frame' }, renderContent('body', input.body)),
    );
    const root = craftComponent('RerenderRoot', function* () {
      const view = yield* RerenderView();
      // Reading the state here makes this template run again when it changes.
      const ticks = yield* view.ticks();
      return div([
        Frame({
          body: content(() => p({ class: 'projected' }, `projected ${ticks}`)),
        }),
        button({ class: 'tick', click: view.tick }, 'tick'),
      ]);
    }).pipe(withProviders(() => [provideRerenderView()]));
    const config = configFor(root);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;

    const hydrated = hydrateCraft({ config, host });
    expect(hydrated.mismatches).toEqual([]);
    expect(host.querySelector('.projected')?.textContent).toBe('projected 0');

    (host.querySelector('.tick') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(host.querySelector('.projected')?.textContent).toBe('projected 1');
    hydrated.destroy();
  });

  it('remounts only a mismatched subtree and keeps a sibling node', async () => {
    const { MismatchAppView, provideMismatchAppView } = craftService(
      { name: 'mismatchAppView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const app = craftComponent('MismatchApp', function* () {
      yield* MismatchAppView();
      return div([
        p({ class: 'replace-me' }, 'server value'),
        button({ class: 'keep-me' }, 'keep'),
      ]);
    }).pipe(withProviders(() => [provideMismatchAppView()]));
    const config = configFor(app);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const expected = host.querySelector('.replace-me')!;
    const replacement = document.createElement('em');
    for (const attribute of [...expected.attributes]) {
      replacement.setAttribute(attribute.name, attribute.value);
    }
    replacement.textContent = expected.textContent;
    expected.replaceWith(replacement);
    const sibling = host.querySelector('.keep-me');

    const hydrated = hydrateCraft({ config, host });

    expect(host.querySelector('.replace-me')?.tagName).toBe('P');
    expect(host.querySelector('.keep-me')).toBe(sibling);
    expect(hydrated.mismatches).toHaveLength(1);
    expect(hydrated.mismatches[0].reason).toBe('tag-mismatch');
    hydrated.destroy();
  });

  it('hydrates keyed each entries and recovers changed keys and conditional branches locally', async () => {
    const items = craftSignal<readonly number[]>([1, 2]);
    const { StructuralAppView, provideStructuralAppView } = craftService(
      { name: 'structuralAppView', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    const show = markYieldableValue(craftSignal(true), 'show');
    const app = craftComponent('StructuralApp', function* () {
      yield* StructuralAppView();
      return div([
        ul(
          forNode(items, { track: (item) => item }, (item) =>
            li(
              {
                'data-item': function* () {
                  return String(yield* item());
                },
              },
              function* () {
                return String(yield* item());
              },
            ),
          ),
        ),
        ifNode(
          show,
          () => div({ class: 'true-branch' }, 'yes'),
          () => span({ class: 'false-branch' }, 'no'),
        ),
        button({ class: 'structural-sibling' }, 'stable'),
      ]);
    }).pipe(withProviders(() => [provideStructuralAppView()]));
    const config = configFor(app);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const firstItem = host.querySelector('[data-item="1"]');
    const sibling = host.querySelector('.structural-sibling');

    items.set([1, 3]);
    show.set(false);
    const hydrated = hydrateCraft({ config, host });

    expect(host.querySelector('[data-item="1"]')).toBe(firstItem);
    expect(host.querySelector('[data-item="2"]')).toBeNull();
    expect(host.querySelector('[data-item="3"]')?.textContent).toBe('3');
    expect(host.querySelector('.true-branch')).toBeNull();
    expect(host.querySelector('.false-branch')?.textContent).toBe('no');
    expect(host.querySelector('.structural-sibling')).toBe(sibling);
    expect(hydrated.mismatches.length).toBeGreaterThan(0);
    hydrated.destroy();
  });

  it('keeps concurrent request state isolated', async () => {
    const { IsolatedAppView, provideIsolatedAppView } = craftService(
      { name: 'isolatedAppView', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly initial: CraftServiceInput<number> };
      }) {
        const { initial } = inputs.$provided;

        yield* state('value', yield* initial());
      },
    );

    const app = craftComponent(
      'IsolatedApp',
      function* (inputs: { readonly initial: Input<number> }) {
        const { value } = yield* IsolatedAppView();
        return p(function* () {
          return String(yield* value());
        });
      },
    ).pipe(
      withProviders(({ initial }) => [provideIsolatedAppView({ initial })]),
    );
    const config = configFor(app);

    const [one, two] = await Promise.all([
      renderCraft({
        config,
        props: { initial: 1 },
        securityPolicy: { transfer: { mode: 'legacy' } },
      }),
      renderCraft({
        config,
        props: { initial: 2 },
        securityPolicy: { transfer: { mode: 'legacy' } },
      }),
    ]);

    expect(one.rootHtml).toContain('>1<');
    expect(two.rootHtml).toContain('>2<');
    expect(Object.values(one.snapshot.values)).toContain(1);
    expect(Object.values(one.snapshot.values)).not.toContain(2);
    expect(Object.values(two.snapshot.values)).toContain(2);
    expect(Object.values(two.snapshot.values)).not.toContain(1);
  });
});

describe('reactive forNode indexes across SSR and hydration', () => {
  it('renders index readers on the server and moves hydrated rows in place', async () => {
    const items = craftSignal([1, 2, 3]);
    const app = craftComponent('SsrReactiveIndexApp', () =>
      ul(
        forNode(items, { track: (item) => item }, (item, index) =>
          li(
            {
              'data-key': function* () {
                return yield* item();
              },
            },
            function* () {
              return `${(yield* index()) + 1}:${yield* item()}`;
            },
          ),
        ),
      ),
    );
    const config = configFor(app);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const rows = [...host.querySelectorAll('li')];
    expect(rows.map((row) => row.textContent)).toEqual(['1:1', '2:2', '3:3']);
    const hydrated = hydrateCraft({ config, host });
    expect(hydrated.mismatches).toHaveLength(0);
    expect([...host.querySelectorAll('li')]).toEqual(rows);
    items.set([3, 2, 1]);
    expect([...host.querySelectorAll('li')]).toEqual([...rows].reverse());
    expect(
      [...host.querySelectorAll('li')].map((row) => row.textContent),
    ).toEqual(['1:3', '2:2', '3:1']);
    hydrated.destroy();
  });
});

// Ordinals count what was created before, so a list the browser renders with
// other items than the server's hands the same addresses to other rows.
describe('transferred values of repeated rows', () => {
  // Component names are unique in a page: each app of this suite gets its own.
  let apps = 0;
  beforeEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });
  afterEach(() => vi.restoreAllMocks());

  async function hydrateOtherList(
    app: (
      items: ReturnType<typeof craftSignal<string[]>>,
    ) => CraftComponent<any>,
    server: string[],
    client: string[],
  ) {
    const items = craftSignal(server);
    const config = configFor(app(items));
    const rendered = await renderCraft({
      config,
      securityPolicy: { transfer: { mode: 'legacy' } },
    });
    items.set(client);
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const hydrated = hydrateCraft({ config, host });
    for (let turn = 0; turn < 5; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const rows = [...host.querySelectorAll('li')].map((li) => li.textContent);
    const data = runInCraftContext(hydrated.injector, () =>
      ɵinjectCraftPrimitiveRegistry(),
    )
      .list()
      .map((entry) => entry.read());
    hydrated.destroy();
    return { rows, data };
  }

  function stateRows(items: ReturnType<typeof craftSignal<string[]>>) {
    const { RowView, provideRowView } = craftService(
      { name: 'rowView', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly label: CraftServiceInput<string> };
      }) {
        yield* state('label', yield* inputs.$provided.label());
      },
    );
    apps += 1;
    const row = craftComponent(
      `StateRow${apps}`,
      function* (_: { readonly label: Input<string> }) {
        const { label } = yield* RowView();
        return li(function* () {
          return yield* label();
        });
      },
    ).pipe(withProviders(({ label }) => [provideRowView({ label })]));
    return craftComponent(`StateList${apps}`, () =>
      ul(
        forNode(items, { track: (item) => item }, (item) =>
          row({ label: item }),
        ),
      ),
    );
  }

  function queryRows(items: ReturnType<typeof craftSignal<string[]>>) {
    const { RowData, provideRowData } = craftService(
      { name: 'rowData', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly label: CraftServiceInput<string> };
      }) {
        const label = yield* inputs.$provided.label();
        const details = yield* query('details', {
          params: () => label,
          loader: async () => `details of ${label}`,
        });
        yield* craftComputed('text', function* () {
          return yield* settled(details);
        });
      },
    );
    apps += 1;
    const row = craftComponent(
      `QueryRow${apps}`,
      function* (_: { readonly label: Input<string> }) {
        const { text, details } = yield* RowData();
        return li([
          slotted(
            asyncStateNode(details, {
              loading: () => p('loading'),
              reloading: () => p('loading'),
            }),
          ),
          span(function* () {
            return String(yield* text());
          }).pipe(pendingNode({ ssr: 'block' })),
        ]);
      },
    ).pipe(withProviders(({ label }) => [provideRowData({ label })]));
    return craftComponent(`QueryList${apps}`, () =>
      ul(
        forNode(items, { track: (item) => item }, (item) =>
          row({ label: item }),
        ),
      ),
    );
  }

  // Same number of rows: the client hands out the very addresses of the server.
  it.each([
    ['two rows', ['b', 'c'], ['x', 'y']],
    ['one row', ['b'], ['x']],
  ])(
    'never gives the state of %s to the rows that replaced them',
    async (_, server, client) => {
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const { rows, data } = await hydrateOtherList(stateRows, server, client);

      expect({ rows, data }).toEqual({ rows: client, data: client });
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('CRAFT_TRANSFER_PRIMING_UNMATCHED'),
      );
    },
  );

  it.each([
    ['two rows', ['b', 'c'], ['x', 'y']],
    ['one row', ['b'], ['x']],
  ])(
    'never gives the query result of %s to the rows that replaced them',
    async (_, server, client) => {
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const { data } = await hydrateOtherList(queryRows, server, client);

      expect(data).toEqual(client.map((label) => `details of ${label}`));
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('CRAFT_TRANSFER_PRIMING_UNMATCHED'),
      );
    },
  );

  it('sends no row value, and says so even for an identical list', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { rows } = await hydrateOtherList(stateRows, ['b', 'c'], ['b', 'c']);

    expect(rows).toEqual(['b', 'c']);
    expect(document.getElementById('__CRAFT_TRANSFER__')).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('CRAFT_TRANSFER_PRIMING_UNMATCHED'),
    );
  });

  // Declared by the page, mounted in a row: the row decides, not the declarer.
  it('takes nothing for content projected into a list row', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { CardView, provideCardView } = craftService(
      { name: 'cardView', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly label: CraftServiceInput<string> };
      }) {
        yield* state('label', yield* inputs.$provided.label());
      },
    );

    const { data } = await hydrateOtherList(
      (items) => {
        const card = craftComponent(
          'RowSlotCard',
          function* (_: { readonly label: Input<string> }) {
            const { label } = yield* CardView();
            return span(function* () {
              return yield* label();
            });
          },
        ).pipe(withProviders(({ label }) => [provideCardView({ label })]));
        const rowBox = craftComponent(
          'RowSlotBox',
          (input: { readonly body: ContentSlot }) =>
            ul(
              forNode(['only'], { track: (item) => item }, () =>
                li(renderContent('body', input.body)),
              ),
            ),
        );
        return craftComponent('RowSlotPage', () =>
          div(
            rowBox({
              body: content(() =>
                card({
                  label: function* () {
                    return items()[0];
                  },
                }),
              ),
            }),
          ),
        );
      },
      ['server'],
      ['client'],
    );

    expect(data).toEqual(['client']);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('CRAFT_TRANSFER_PRIMING_UNMATCHED'),
    );
  });

  // The common case: one declaration, outside any list.
  it('still hands a primitive declared once its server value', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { SoloView, provideSoloView } = craftService(
      { name: 'soloView', providedIn: 'toProvide' },
      function* (inputs: {
        readonly $provided: { readonly label: CraftServiceInput<string> };
      }) {
        yield* state('label', yield* inputs.$provided.label());
      },
    );

    const { rows, data } = await hydrateOtherList(
      (items) => {
        const solo = craftComponent(
          'SoloRow',
          function* (_: { readonly label: Input<string> }) {
            const { label } = yield* SoloView();
            return li(function* () {
              return yield* label();
            });
          },
        ).pipe(withProviders(({ label }) => [provideSoloView({ label })]));
        return craftComponent('SoloList', () =>
          ul(
            solo({
              label: function* () {
                return items()[0];
              },
            }),
          ),
        );
      },
      ['server'],
      ['client'],
    );

    expect({ rows, data }).toEqual({ rows: ['server'], data: ['server'] });
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('CRAFT_TRANSFER_PRIMING_UNMATCHED'),
    );
  });

  it('never shows a row the state of another one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { rows } = await hydrateOtherList(
      stateRows,
      ['b', 'c'],
      ['a', 'b', 'c'],
    );

    expect(rows).toEqual(['a', 'b', 'c']);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('CRAFT_TRANSFER_PRIMING_UNMATCHED'),
    );
  });

  it('never shows a row the query result of another one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { rows, data } = await hydrateOtherList(queryRows, ['b'], ['a', 'b']);

    // The data, not the second row: a row the server did not render is missing
    // from this list after hydration with or without any transfer.
    expect(rows[0]).toBe('details of a');
    expect(data).toEqual(['details of a', 'details of b']);
  });
});

describe('SSR with navigation focus', () => {
  afterEach(() => vi.restoreAllMocks());

  it('moves no focus on the server when a skeleton gives way to the page', async () => {
    const failures: unknown[] = [];
    const enqueue = globalThis.queueMicrotask;
    // An error thrown there reaches no promise: only the process sees it.
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((work) =>
      enqueue(() => {
        try {
          work();
        } catch (error) {
          failures.push(error);
        }
      }),
    );
    let skeletons = 0;
    const skeleton = craftComponent('FocusSkeleton', () => {
      skeletons += 1;
      return p('skeleton');
    });
    const page = craftComponent('FocusPage', () => p('the page'));
    const { focusRoutes } = craftRoutes('focus', [
      craftRoute('slow', {
        component: page,
        pendingComponent: craftRouteTarget(skeleton),
        canActivate: function* () {
          yield* craftSleep(60);
          return true;
        },
      }),
    ]);
    const { rootHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(CraftRouterOutlet),
          provideCraftRouter(
            focusRoutes.toRoutes(),
            withA11yNavigationFocus(),
            withTransitionTimings({ stayMs: 5, blankMs: 5, pendingMinMs: 5 }),
          ),
        ],
      },
      url: '/slow',
    });
    await new Promise((resolve) => setTimeout(resolve));

    expect(skeletons).toBe(1);
    expect(rootHtml).toContain('the page');
    expect(failures).toEqual([]);
  });
});

describe('a transferred state named by the history of a machine', () => {
  beforeEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  it('keeps what the browser wrote in it before the machine was created', async () => {
    const { FilterView, provideFilterView } = craftService(
      { name: 'filterView', providedIn: 'toProvide' },
      function* () {
        yield* state('filter', 'server', function* ({ set }) {
          yield* craftMethod('to', (value: string) => set(value));
        });
      },
    );
    const { PanelView, providePanelView } = craftService(
      { name: 'panelView', providedIn: 'toProvide' },
      function* () {
        const { filter } = yield* FilterView();
        yield* craftStateMachine(
          'panel',
          function* () {
            const edit$ = yield* source$('edit$');
            return { edit$ };
          },
          function* (context, transit) {
            return {
              reading: transitionStep(function* () {
                yield* initStateMachine(() => transit());
              }),
              editing: transitionStep(function* () {
                yield* on$(context.edit$, () => transit());
              }),
            };
          },
          function* () {
            return { reading: {}, editing: {} };
          },
          withStateMachineHistory({ include: [filter] }, withBackNavigation()),
        );
      },
    );
    const open = craftSignal(true);
    const Panel = craftComponent('HistoryPanel', function* () {
      yield* PanelView();
      return span('panel');
    }).pipe(withProviders(() => [providePanelView()]));
    const app = craftComponent('HistoryPanelApp', function* () {
      const { filter } = yield* FilterView();
      return div([
        p({ class: 'filter' }, filter),
        button(
          'type',
          {
            click: function* () {
              yield* filter.to('typed');
            },
          },
          'type',
        ),
        ifNode(
          'panel',
          function* () {
            return open();
          },
          () => Panel({}),
          () => span('closed'),
        ),
      ]);
    }).pipe(withProviders(() => [provideFilterView()]));
    const config = uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(app),
        provideStorageService(function* () {
          return yield* SessionStorageService();
        }),
      ],
    });

    // The server sends the page with the panel open, the browser starts with it
    // closed: there, its machine is created after the user has typed.
    const rendered = await renderCraft({
      config,
      securityPolicy: { transfer: { mode: 'legacy' } },
    });
    expect(Object.values(rendered.snapshot.values)).toContain('server');
    open.set(false);
    document.body.innerHTML = rendered.html;
    const host = document.querySelector<HTMLElement>('craft-root')!;
    const hydrated = hydrateCraft({ config, host });
    const filter = () => host.querySelector('.filter')?.textContent;
    await expect.poll(() => host.textContent).toContain('closed');

    host.querySelector('button')!.click();
    await expect.poll(filter).toBe('typed');
    open.set(true);
    await expect.poll(() => host.textContent).toContain('panel');

    expect(filter()).toBe('typed');
    hydrated.destroy();
  });
});
