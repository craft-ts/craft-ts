// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  provideCraftRouter,
  withCraftViewTransitions,
  withErrorComponent,
} from '@craft-ts/core';
import {
  ɵCraftErrorHandler,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const broken = new Error('broken');
const drawn = new Error('screen broke');
const handlerBroke = new Error('handler broke');

const Home = craftComponent('ThrowsHome', () => p('home'));
const Next = craftComponent('ThrowsNext', () => p('next'));
const Never = craftComponent('ThrowsNever', () => p('never'));
const BadScreen = craftComponent('ThrowsBadScreen', () => {
  throw drawn;
});

const vtDocument = document as unknown as { startViewTransition?: unknown };
let destroy: (() => void) | undefined;
let unhandled: unknown[] = [];
const keep = (reason: unknown) => void unhandled.push(reason);

beforeEach(() => {
  unhandled = [];
  process.on('unhandledRejection', keep);
  window.history.replaceState(null, '', '/home');
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
  delete vtDocument.startViewTransition;
  process.off('unhandledRejection', keep);
  vi.unstubAllGlobals();
});

const denied = () => craftException({ _tag: 'Denied' as const }, {});
const refusedBy = (answer: (helpers: any) => unknown) => ({
  canActivate: () => denied(),
  handleExceptions: {
    Denied: craftExceptionHandler(function* (helpers) {
      return answer(helpers) as never;
    }),
  },
});
const throws = () => {
  throw broken;
};

let collections = 0;
async function mount(
  refused: object,
  features: unknown[] = [],
  handlerThrows = false,
) {
  const name = `throwsScreen${collections++}`;
  const collection = craftRoutes(name, [
    { path: 'home', component: Home },
    { path: 'next', component: Next },
    { path: 'refused', component: Never, ...refused },
  ] as never) as unknown as Record<string, { toRoutes(): unknown[] }>;
  const reports: unknown[] = [];
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      ...(provideCraftRouter(
        collection[`${name}Routes`]!.toRoutes() as never,
        ...(features as never[]),
      ) as never as unknown[]),
      {
        provide: ɵCraftErrorHandler,
        useValue: {
          handleError: (error: unknown) => {
            reports.push(error);
            if (handlerThrows) throw handlerBroke;
          },
        },
      },
    ] as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as { navigateByUrl(url: string): Promise<boolean> };
  const settle = async () => {
    for (let turn = 0; turn < 8; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      await view.flush();
    }
    return (view.element.textContent ?? '').trim();
  };
  await settle();
  return { router, settle, reports };
}

const SCREENS: [string, object, unknown[]][] = [
  [
    'errorComponent',
    { canActivate: throws, errorComponent: { component: BadScreen } },
    [],
  ],
  [
    'withErrorComponent()',
    { canActivate: throws },
    [withErrorComponent({ component: BadScreen as never })],
  ],
  [
    'globalError()',
    refusedBy(({ globalError }) => globalError()),
    [withErrorComponent({ component: BadScreen as never })],
  ],
  [
    'renderComponent()',
    refusedBy(({ renderComponent }) =>
      renderComponent({ component: BadScreen }),
    ),
    [],
  ],
  [
    'lazy errorComponent',
    {
      canActivate: throws,
      errorComponent: { loadComponent: async () => BadScreen },
    },
    [],
  ],
];

const drawnReports = (reports: unknown[]) =>
  reports.filter((error) => error === drawn);

it.each(SCREENS)(
  'hands CraftErrorHandler what %s throws while drawing',
  async (_, refused, features) => {
    const { router, settle, reports } = await mount(refused, features);
    await expect(router.navigateByUrl('/refused')).resolves.toBe(false);
    expect(await settle()).toBe('');
    expect(drawnReports(reports)).toHaveLength(1);
    expect(unhandled).toEqual([]);
    await router.navigateByUrl('/next');
    expect(await settle()).toBe('next');
  },
);

it.each(SCREENS)(
  'does so when %s is drawn in a view transition',
  async (_, refused, features) => {
    const uncaught: unknown[] = [];
    vi.stubGlobal('reportError', (error: unknown) => uncaught.push(error));
    // A transition that runs its callback later, as a browser does.
    vtDocument.startViewTransition = (swap: () => void) =>
      void setTimeout(swap);
    const { router, settle, reports } = await mount(refused, [
      ...features,
      withCraftViewTransitions(),
    ]);
    await router.navigateByUrl('/refused');
    expect(await settle()).toBe('');
    expect(drawnReports(reports)).toHaveLength(1);
    expect(uncaught).toEqual([]);
    expect(unhandled).toEqual([]);
    await router.navigateByUrl('/next');
    expect(await settle()).toBe('next');
  },
);

const unloaded = new Error('screen chunk');
const loadComponent = async (): Promise<never> => {
  throw unloaded;
};

it.each<[string, object, unknown[]]>([
  [
    'errorComponent',
    { canActivate: throws, errorComponent: { loadComponent } },
    [],
  ],
  [
    'withErrorComponent()',
    { canActivate: throws },
    [withErrorComponent({ loadComponent } as never)],
  ],
  [
    'globalError()',
    refusedBy(({ globalError }) => globalError()),
    [withErrorComponent({ loadComponent } as never)],
  ],
  [
    'renderComponent()',
    refusedBy(({ renderComponent }) => renderComponent({ loadComponent })),
    [],
  ],
])(
  'hands CraftErrorHandler why %s did not load',
  async (_, refused, features) => {
    const { router, settle, reports } = await mount(refused, features);
    await expect(router.navigateByUrl('/refused')).resolves.toBe(false);
    // Nothing was drawn in its place: the page left stays.
    expect(await settle()).toBe('home');
    expect(reports.filter((error) => error === unloaded)).toHaveLength(1);
    expect(unhandled).toEqual([]);
    await router.navigateByUrl('/next');
    expect(await settle()).toBe('next');
  },
);

it('reports what a handler throws, the screen having thrown first', async () => {
  const uncaught: unknown[] = [];
  vi.stubGlobal('reportError', (error: unknown) => uncaught.push(error));
  const { router, settle, reports } = await mount(SCREENS[0]![1], [], true);
  await router.navigateByUrl('/refused');
  await settle();
  expect(drawnReports(reports)).toHaveLength(1);
  expect(uncaught).toContain(handlerBroke);
  expect(unhandled).toEqual([]);
});
