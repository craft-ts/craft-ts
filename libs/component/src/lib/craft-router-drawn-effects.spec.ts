// @vitest-environment jsdom
import {
  CraftRouter,
  craftRoutes,
  craftUntilSettled,
  provideCraftA11yNavigationFocus,
  provideCraftRouter,
  withCraftViewTransitions,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  hydrateCraft,
  main,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';
import { DestroyRef, inject, runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const sleep = () => new Promise((resolve) => setTimeout(resolve, 15));
const vtDocument = document as unknown as { startViewTransition?: unknown };

let count = 0;
function compile(...routes: object[]) {
  const name = `effects${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}

let destroyed = 0;
/** A page that sends to `address` as soon as it is drawn. */
function leavingPage(address: string) {
  return craftComponent(`EffectsLeaving${count++}`, function* () {
    const router = yield* CraftRouter();
    inject(DestroyRef).onDestroy(() => destroyed++);
    void router.navigateByUrl(address);
    return p('SOURCE');
  });
}

const Other = craftComponent('EffectsOther', () => p('OTHER'));
const Target = craftComponent('EffectsTarget', () => p('TARGET'));
const Shell = craftComponent('EffectsShell', () =>
  main({ id: 'main' }, [CraftRouterOutlet()]),
);
const waits = function* () {
  yield* craftUntilSettled(
    (function* () {
      return Promise.resolve();
    })(),
  );
  return true;
};

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  destroyed = 0;
  delete vtDocument.startViewTransition;
  vi.restoreAllMocks();
});

async function start(
  routes: object[],
  { address = '/other', viewTransitions = false } = {},
) {
  if (viewTransitions) {
    // A transition that runs its callback later, as a browser does.
    vtDocument.startViewTransition = (swap: () => void) =>
      void setTimeout(swap);
  }
  window.history.replaceState(null, '', address);
  const rendered = await renderCraftComponent(Shell as never, {
    providers: [
      provideCraftRouter(
        [...compile({ path: 'other', component: Other }), ...routes] as never,
        ...((viewTransitions ? [withCraftViewTransitions()] : []) as never[]),
      ),
      provideCraftA11yNavigationFocus(true),
    ] as never,
  });
  document.body.appendChild(rendered.element);
  destroy = () => {
    rendered.destroy();
    rendered.element.remove();
  };
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    for (let turn = 0; turn < 4; turn++) {
      await sleep();
      await rendered.flush();
    }
  };
  await settle();
  const view = () => rendered.element.textContent ?? '';
  return { router, settle, view, element: rendered.element };
}

const sources: [string, object][] = [
  ['a simple page', {}],
  ['a page behind a guard that waits', { canActivate: waits }],
];

describe.each(sources)('%s replaced while drawn', (_, options) => {
  const routes = () => [
    ...compile({ path: 's', component: leavingPage('/t'), ...options }),
    ...compile({ path: 't', component: Target }),
  ];

  it.each([
    ['at a navigation', false, false],
    ['at the first load', true, false],
    ['with View Transitions', false, true],
  ])(
    '%s: it is destroyed once and the focus reaches the target',
    async (_, firstLoad, viewTransitions) => {
      const app = await start(routes(), {
        address: firstLoad ? '/s' : '/other',
        viewTransitions,
      });
      if (!firstLoad) {
        await app.router.navigateByUrl('/s');
        await app.settle();
      }

      expect([app.router.url, app.view()]).toEqual(['/t', 'TARGET']);
      expect(destroyed).toBe(1);
      // The first page an application shows does not take the focus.
      if (!firstLoad) {
        expect(document.activeElement).toBe(
          app.element.querySelector('#main') ?? app.element,
        );
      }
    },
  );
});

it('an outlet inside a page runs again without drawing its parent again', async () => {
  let parents = 0;
  const Parent = craftComponent('EffectsParent', () => {
    parents++;
    return div([p('PARENT '), CraftRouterOutlet({})]);
  });
  const app = await start(
    compile({
      path: 'n',
      component: Parent,
      children: compile(
        { path: 's', component: leavingPage('/n/t'), canActivate: waits },
        { path: 't', component: Target },
        { path: 'home', component: Other },
      ),
    }),
    { address: '/n/home' },
  );
  await app.router.navigateByUrl('/n/s');
  await app.settle();
  expect([app.router.url, app.view(), parents]).toEqual([
    '/n/t',
    'PARENT TARGET',
    1,
  ]);
});

it('a bounded ping-pong with View Transitions', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let sent = 0;
  const sending = (text: string, address: string) =>
    craftComponent(`EffectsSending${count++}`, function* () {
      const router = yield* CraftRouter();
      if (sent < 100) {
        sent++;
        void router.navigateByUrl(address);
      }
      return p(text);
    });
  const app = await start(
    [
      ...compile({ path: 'p', component: sending('P', '/q') }),
      ...compile({ path: 'q', component: sending('Q', '/p') }),
    ],
    { viewTransitions: true },
  );
  await app.router.navigateByUrl('/p');
  for (let turn = 0; turn < 12; turn++) await app.settle();
  expect([sent, app.router.url, app.view()]).toEqual([21, '/p', 'P']);
  expect(String(errors.mock.calls)).toContain('while being drawn');
});

it('hydrates a page whose server rendered the target of a drawing', async () => {
  const App = craftComponent('EffectsSsrApp', () => div([CraftRouterOutlet()]));
  const config = uncheckedAppConfig({
    providers: [
      provideCraftRootComponent(App),
      provideCraftRouter([
        ...compile({ path: 's', component: leavingPage('/t') }),
        ...compile({ path: 't', component: Target }),
      ] as never),
    ],
  });
  window.history.replaceState(null, '', '/s');
  const { html } = await renderCraft({ config, url: '/s' });
  document.body.innerHTML = html;
  const host = document.querySelector('craft-root')!;
  expect(host.textContent).toBe('TARGET');

  const hydrated = hydrateCraft({ config, host });
  destroy = () => {
    hydrated.destroy();
    document.body.innerHTML = '';
  };
  for (let turn = 0; turn < 4; turn++) await sleep();
  expect([
    window.location.pathname,
    host.textContent,
    host.querySelectorAll('p').length,
  ]).toEqual(['/t', 'TARGET', 1]);
  // The client has to draw `/s` to learn that it leaves: that page does not
  // match the server HTML, which is reported, then repaired by the next one.
  expect(hydrated.mismatches).not.toEqual([]);
});
