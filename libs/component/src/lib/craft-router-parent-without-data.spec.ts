// @vitest-environment jsdom
import {
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * A layout that declares no `data` and no step of its own: the steps of its
 * child belong to the nested outlet, the only one that has the child's providers.
 */
const { LayoutlessRight, provideLayoutlessRight } = craftService(
  { name: 'LayoutlessRight', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('allowed', true);
  },
) as unknown as Record<string, any>;

const Layout = craftComponent('LayoutlessLayout', () =>
  div([p('Layout '), CraftRouterOutlet({})]),
);
const Page = craftComponent('LayoutlessPage', () => p('Page'));
const Home = craftComponent('LayoutlessHome', () => p('Home'));

let runs = 0;
let accepts = true;
const childRoutes = (
  craftRoutes('layoutlessChild', [
    (craftRoute as any)('page', {
      component: Page,
      canActivate: function* () {
        runs++;
        const { allowed } = yield* LayoutlessRight!();
        return allowed && accepts;
      },
    }).withProviders(() => [provideLayoutlessRight!()]),
  ] as never) as unknown as Record<string, { toRoutes(): unknown[] }>
)['layoutlessChildRoutes']!.toRoutes();
const routesUnder = (parent: object) => [
  { path: '', component: Home },
  { path: 'layout', component: Layout, ...parent, children: childRoutes },
];

let destroy: (() => void) | undefined;
beforeEach(() => {
  runs = 0;
  accepts = true;
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

async function open(parent: object) {
  window.history.replaceState(null, '', '/');
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routesUnder(parent) as never) as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as { url: string; navigateByUrl(url: string): Promise<unknown> };
  await router.navigateByUrl('/layout/page');
  for (let turn = 0; turn < 8; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    await view.flush();
  }
  return { url: router.url, text: (view.element.textContent ?? '').trim() };
}

describe.each([
  // Written by hand: `craftRoute` always compiles a `data`.
  ['without data', {}],
  ['with data', { data: {} }],
])('a child with a guard under a layout %s', (_, parent) => {
  it('has its guard run with its own providers', async () => {
    expect(await open(parent)).toEqual({
      url: '/layout/page',
      text: 'Layout Page',
    });
    // The step, then the reactive guard that follows it: one outlet runs them.
    expect(runs).toBe(2);
  });

  it('can still refuse', async () => {
    accepts = false;
    expect((await open(parent)).text).not.toContain('Page');
    expect(runs).toBe(1);
  });
});
