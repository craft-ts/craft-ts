// @vitest-environment jsdom
import {
  craftException,
  craftRoutes,
  CraftRouterLink,
  craftUntilSettled,
  provideCraftRouter,
} from '@craft-ts/core';
import {
  ɵinjectCraftRouteActivationTracker,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { runInCraftContext } from './host-runtime';
import { a, div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

const sleep = () => new Promise((resolve) => setTimeout(resolve, 15));

const Home = craftComponent('AbandonedHome', () => p('HOME'));
const Page = craftComponent('AbandonedPage', () => p('PAGE'));
const Shell = craftComponent('AbandonedShell', () =>
  div([
    a({ class: 'link' }, 'go').pipe(CraftRouterLink({ to: 'p' } as never)),
    CraftRouterOutlet(),
  ]),
);

let count = 0;
function compile(...routes: object[]) {
  const name = `abandoned${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

const deadEnds: [string, string, object[]][] = [
  ["a redirectTo that answers ''", '/q', [{ path: 'q', redirectTo: () => '' }]],
  [
    'a redirectTo that throws',
    '/q',
    [
      {
        path: 'q',
        redirectTo: () => {
          throw new Error('redirect failed');
        },
      },
    ],
  ],
  [
    'a redirectTo that answers an exception',
    '/q',
    [{ path: 'q', redirectTo: () => craftException({ _tag: 'Denied' }) }],
  ],
  [
    'a redirection loop',
    '/q',
    [
      { path: 'q', redirectTo: () => '/r' },
      { path: 'r', redirectTo: () => '/q' },
    ],
  ],
  [
    'a redirection back to its own address',
    '/q',
    [{ path: 'q', redirectTo: () => '/q' }],
  ],
  [
    'a loadChildren that fails',
    '/q/child',
    [
      {
        path: 'q',
        loadChildren: async () => {
          throw new Error('chunk missing');
        },
      },
    ],
  ],
];

describe('a page left before it appears, for an address that ends nowhere', () => {
  it.each(deadEnds)('by %s: nothing stays waiting', async (_, url, routes) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.history.replaceState(null, '', '/home');
    const rendered = await renderCraftComponent(Shell as never, {
      providers: provideCraftRouter([
        ...compile(
          { path: 'home', component: Home },
          {
            path: 'p',
            component: Page,
            canActivate: function* () {
              yield* craftUntilSettled(
                (function* () {
                  return new Promise(() => undefined);
                })(),
              );
              return true;
            },
          },
          ...routes,
        ),
      ] as never) as never,
    });
    destroy = () => rendered.destroy();
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    const tracker = runInCraftContext(rendered.injector, () =>
      ɵinjectCraftRouteActivationTracker(),
    );
    const waits: boolean[] = [];
    tracker.subscribeWaiting((waiting) => waits.push(waiting));
    const settle = async () => {
      for (let turn = 0; turn < 3; turn++) {
        await sleep();
        await rendered.flush();
      }
    };
    const status = () =>
      rendered.element.querySelector('.link')!.getAttribute('data-status');
    await settle();

    await router.navigateByUrl('/p');
    await settle();
    expect(status()).toBe('pending');
    waits.length = 0;

    await router.navigateByUrl(url);
    await settle();

    // Nothing looks over as the page is left, and the wait ends. A redirection
    // chain lets go between two of its addresses, pending page or not.
    expect({
      left: waits[0],
      ended: waits[waits.length - 1],
      link: status(),
      navigation: router.getCurrentNavigation(),
      url: router.url,
      view: rendered.element.textContent,
    }).toEqual({
      left: true,
      ended: false,
      link: null,
      navigation: null,
      url: expect.stringMatching(/^\/[qr]/),
      view: 'goHOME',
    });
  });
});
