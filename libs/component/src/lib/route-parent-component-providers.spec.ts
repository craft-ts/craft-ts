// @vitest-environment jsdom
import {
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
  withProviders,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { runInCraftContext } from './host-runtime';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

const { Panel, providePanel } = craftService(
  { name: 'Panel', providedIn: 'toProvide' },
  function* () {
    yield* state('open', 'yes');
  },
);

const Parent = craftComponent('PcpParent', () =>
  div([CraftRouterOutlet()]),
).pipe(withProviders(() => [providePanel()]));
const Kid = craftComponent('PcpKid', () => p(Panel.open));
const Bare = craftComponent('PcpBare', () => div([CraftRouterOutlet()]));
// Panel is provided below a component that does not hold the outlet.
const Holder = craftComponent('PcpHolder', () => p(Panel.open)).pipe(
  withProviders(() => [providePanel()]),
);
const Sibling = craftComponent('PcpSibling', () =>
  div([Holder(), CraftRouterOutlet()]),
);
const Plain = craftComponent('PcpPlain', () => p('plain'));
const App = craftComponent('PcpApp', () => div([CraftRouterOutlet()]));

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

const { pcpKidRoutes } = craftRoutes('pcpKid', [
  craftRoute('kid', { component: Kid }, {}),
]);
const { pcpParentRoutes } = craftRoutes('pcpParent', [
  craftRoute(
    'one',
    { component: Parent, children: pcpKidRoutes.toRoutes() },
    {},
  ),
]);

const { pcpGuardedKidRoutes } = craftRoutes('pcpGuardedKid', [
  craftRoute(
    'kid',
    {
      ...loadCraftComponent(async () => Kid),
      canActivate: function* () {
        return true;
      },
    },
    {},
  ),
]);
const { pcpLazyParentRoutes } = craftRoutes('pcpLazyParent', [
  craftRoute(
    'two',
    {
      ...loadCraftComponent(async () => Parent),
      children: pcpGuardedKidRoutes.toRoutes(),
    },
    {},
  ),
]);

describe('a service the component of a route provides', () => {
  let destroy: (() => void) | undefined;
  afterEach(() => destroy?.());

  it('is read by the pages of its child routes', async () => {
    window.history.replaceState(null, '', '/');
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter([
        { path: '', component: Plain as never },
        ...(pcpParentRoutes.toRoutes() as never[]),
        ...(pcpLazyParentRoutes.toRoutes() as never[]),
      ]) as never,
    });
    destroy = rendered.destroy;
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    // Both ways in: the whole branch at once, and from a parent already shown.
    for (const url of ['/one/kid', '/', '/two/kid', '/one', '/one/kid']) {
      await router.navigateByUrl(url);
      // A lazy page behind a guard is not there at the next flush.
      await vi.waitFor(async () => {
        await rendered.flush();
        expect([url, rendered.element.textContent]).toEqual([
          url,
          url.endsWith('kid') ? 'yes' : url === '/' ? 'plain' : '',
        ]);
      });
    }
  });

  it('is counted for them by the start check', () => {
    const eager = app(pcpParentRoutes.toRoutes());
    const lazy = app(pcpLazyParentRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof eager>>().toBeNever();
    expectTypeOf<CraftAppMissing<typeof lazy>>().toBeNever();
  });

  it('is counted further down, and for the screens of a child route', () => {
    const { pcpDeepRoutes } = craftRoutes('pcpDeep', [
      craftRoute('deep', {
        ...loadCraftComponent(async () => Plain),
        pendingComponent: { component: Kid },
      }),
    ]);
    const { pcpMiddleRoutes } = craftRoutes('pcpMiddle', [
      craftRoute('middle', {
        ...loadCraftComponent(async () => Bare),
        children: pcpDeepRoutes.toRoutes(),
      }),
    ]);
    const { pcpTopRoutes } = craftRoutes('pcpTop', [
      craftRoute('top', {
        ...loadCraftComponent(async () => Parent),
        children: pcpMiddleRoutes.toRoutes(),
      }),
    ]);
    const config = app(pcpTopRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
  });

  it('is not counted for what a child route runs outside of its page', () => {
    const { pcpGuardRoutes } = craftRoutes('pcpGuard', [
      craftRoute('kid', {
        ...loadCraftComponent(async () => Plain),
        canActivate: function* () {
          return (yield* Panel.open()) === 'yes';
        },
      }),
    ]);
    const { pcpOverGuardRoutes } = craftRoutes('pcpOverGuard', [
      craftRoute('one', {
        ...loadCraftComponent(async () => Parent),
        children: pcpGuardRoutes.toRoutes(),
      }),
    ]);
    const config = app(pcpOverGuardRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
  });

  it('is not counted beside the component that provides it', () => {
    const { pcpSiblingRoutes } = craftRoutes('pcpSibling', [
      craftRoute('one', {
        ...loadCraftComponent(async () => Sibling),
        children: pcpKidRoutes.toRoutes(),
      }),
    ]);
    const { pcpBareRoutes } = craftRoutes('pcpBare', [
      craftRoute('two', {
        ...loadCraftComponent(async () => Bare),
        children: pcpKidRoutes.toRoutes(),
      }),
    ]);
    const sibling = app(pcpSiblingRoutes.toRoutes());
    const bare = app(pcpBareRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof sibling>>().not.toBeNever();
    expectTypeOf<CraftAppMissing<typeof bare>>().not.toBeNever();
  });
});
