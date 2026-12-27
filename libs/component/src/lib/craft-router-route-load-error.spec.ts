// @vitest-environment jsdom
import {
  CraftRouteLoadError,
  CraftRouteLoadRecovery,
  craftComputed,
  craftMethod,
  craftRoutes,
  craftService,
  provideCraftRouter,
  provideRouteLoadErrorComponent,
  provideRouteLoadRetry,
  withProviders,
  withRouteLoadError,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import {
  button,
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  provideCraftRouteLoadErrorComponent,
  renderCraft,
} from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const { ScreenView, provideScreenView } = craftService(
  { name: 'screenView', providedIn: 'toProvide' },
  function* () {
    const error = yield* CraftRouteLoadError();
    const recovery = yield* CraftRouteLoadRecovery();
    yield* craftComputed('message', () => {
      const current = error();
      return current
        ? `failed ${current.payload.phase} ${current.payload.routePath}`
        : 'failed';
    });
    yield* craftMethod('retry', function* () {
      void recovery.retry();
    });
  },
);

const Screen = craftComponent('RouteLoadScreen', () =>
  div([
    p(ScreenView.message),
    button('retry', { type: 'button', click: ScreenView.retry }, 'Retry'),
  ]),
).pipe(withProviders(() => [provideScreenView()]));

const Home = craftComponent('RouteLoadHome', () => p('home'));
const Lazy = craftComponent('RouteLoadLazy', () => p('lazy page'));

/** Whether the chunks can be loaded. */
let online = false;
const chunk = <T>(value: T) => {
  if (!online) throw new Error('chunk');
  return value;
};

const { childRoutes } = craftRoutes('child', [{ path: '', component: Lazy }]);

function routes() {
  const { loadRoutes } = craftRoutes('load', [
    { path: '', component: Home },
    { path: 'component', loadComponent: async () => chunk(Lazy) },
    { path: 'children', loadChildren: async () => chunk(childRoutes) },
  ]);
  return loadRoutes.toRoutes();
}

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  online = false;
});

async function open(url: string, providers: unknown[]) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: providers as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as { navigateByUrl(url: string): Promise<unknown> };
  const settle = async () => {
    for (let turn = 0; turn < 10; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      await view.flush();
    }
    return (view.element.textContent ?? '').trim();
  };
  return {
    settle,
    element: view.element,
    go: async (to: string) => {
      await router.navigateByUrl(to);
      return settle();
    },
  };
}

const retry = provideRouteLoadRetry({ attempts: 1, delayMs: 0 });
const declarations: [string, () => unknown[]][] = [
  [
    'withRouteLoadError',
    () => [
      provideCraftRouter(
        routes(),
        withRouteLoadError({
          component: Screen,
          retry: { attempts: 1, delayMs: 0 },
        }),
      ),
    ],
  ],
  [
    'provideRouteLoadErrorComponent',
    () => [
      retry,
      provideRouteLoadErrorComponent({ component: Screen }),
      provideCraftRouter(routes()),
    ],
  ],
  [
    'provideCraftRouteLoadErrorComponent',
    () => [
      retry,
      provideCraftRouteLoadErrorComponent(Screen),
      provideCraftRouter(routes()),
    ],
  ],
];

describe.each(declarations)('the component given to %s', (_, providers) => {
  describe.each(['component', 'children'])(
    'when the %s fail to load',
    (kind) => {
      const failure = `failed ${kind} ${kind}`;

      it('is displayed, also on the first page', async () => {
        const app = await open(`/${kind}`, providers());
        expect(await app.settle()).toContain(failure);
      });

      it('gives way to the next navigation', async () => {
        const app = await open('/', providers());
        expect(await app.settle()).toBe('home');
        expect(await app.go(`/${kind}`)).toContain(failure);
        expect(await app.go('/')).toBe('home');
        expect(await app.go(`/${kind}`)).toContain(failure);
        online = true;
        expect(await app.go('/')).toBe('home');
        expect(await app.go(`/${kind}`)).toBe('lazy page');
      });

      it('lets the same address be loaded again', async () => {
        const app = await open('/', providers());
        await app.settle();
        await app.go(`/${kind}`);
        const click = () => app.element.querySelector('button')!.click();
        click();
        expect(await app.settle()).toContain(failure);
        online = true;
        click();
        expect(await app.settle()).toBe('lazy page');
      });
    },
  );
});

it('keeps the page left when children fail and no component is named', async () => {
  const app = await open('/', [retry, provideCraftRouter(routes())]);
  await app.settle();
  expect(await app.go('/children')).toBe('home');
});

it('renders the component on the server when a page fails to load', async () => {
  const App = craftComponent('RouteLoadApp', () => div([CraftRouterOutlet()]));
  const { rootHtml } = await renderCraft({
    config: {
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(
          routes(),
          withRouteLoadError({
            component: Screen,
            retry: { attempts: 1, delayMs: 0 },
          }),
        ),
      ],
    },
    url: '/component',
  });
  expect(rootHtml).toContain('failed component component');
});

it('still fails the server request when children fail to load', async () => {
  const App = craftComponent('RouteLoadFailingApp', () =>
    div([CraftRouterOutlet()]),
  );
  await expect(
    renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(
            routes(),
            withRouteLoadError({
              component: Screen,
              retry: { attempts: 1, delayMs: 0 },
            }),
          ),
        ],
      },
      url: '/children',
    }),
  ).rejects.toMatchObject({
    _tag: 'CRAFT_ROUTE_LOAD_ERROR',
    payload: { phase: 'children' },
  });
});
