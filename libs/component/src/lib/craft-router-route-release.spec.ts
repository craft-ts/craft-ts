// @vitest-environment jsdom
import {
  craftAwait,
  craftEffect,
  craftException,
  craftExceptionHandler,
  craftExpose,
  craftRoute,
  craftRoutes,
  craftRouteTarget,
  craftService,
  craftSignal,
  mutation,
  provideCraftRouter,
  provideCraftStartViewTransition,
  provideCraftViewTransitionsEnabled,
  query,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { DestroyRef, inject, runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * What a route provides lives as long as its page is on screen: not less while
 * the next route is still deciding, not more once the page has been replaced.
 */
let log: string[] = [];
let live: Set<string>;
const onRelease = (name: string) => () => {
  live.delete(name);
  log.push(`-${name}`);
};
/** Every service built, in order: `x1` then `x2` when `x` is built twice. */
let built: Record<string, number> = {};
const build = (name: string) => {
  built[name] = (built[name] ?? 0) + 1;
  const instance = `${name}${built[name]}`;
  live.add(instance);
  inject(DestroyRef).onDestroy(onRelease(instance));
  return instance;
};

const scoped = (name: string) =>
  craftService({ name, providedIn: 'toProvide' } as never, function* () {
    yield* craftExpose('id' as never, build(name) as never);
  }) as unknown as Record<string, any>;
const { ReleaseA, provideReleaseA } = scoped('ReleaseA');
const { ReleaseB, provideReleaseB } = scoped('ReleaseB');
const { ReleaseChild, provideReleaseChild } = scoped('ReleaseChild');

/** A page that reads a service of its route, and logs its own end. */
const pageOf = (name: string, service: () => Generator<any, any, any>) =>
  craftComponent(`Release${name}`, function* () {
    const { id } = yield* service();
    inject(DestroyRef).onDestroy(() => {
      // The page still has the services of its route while it is removed.
      log.push(`-${name}(${live.has(id) ? 'with' : 'without'} ${id})`);
    });
    return p(`${name}:${id}`);
  } as never);
const PageA = pageOf('PageA', ReleaseA!);
const PageB = pageOf('PageB', ReleaseB!);
const WaitingB = pageOf('WaitingB', ReleaseB!);
const RefusedB = pageOf('RefusedB', ReleaseB!);
const PageChild = pageOf('PageChild', ReleaseChild!);
const PageC = craftComponent('ReleasePageC', () => p('PageC'));
const ReleaseLayout = craftComponent('ReleaseLayout', function* () {
  const { id } = yield* ReleaseA!();
  inject(DestroyRef).onDestroy(() => log.push('-Layout'));
  return div([p(`Layout:${id} `), CraftRouterOutlet({})]);
} as never);

/** A step that waits until the test lets it go. */
let open: () => void;
let gate: Promise<void>;
let answer: unknown;
const heldGuard = function* () {
  yield* craftAwait(gate);
  return answer;
};

let collections = 0;
function compile(...definitions: unknown[]): unknown[] {
  const name = `release${collections++}`;
  const exports = craftRoutes(name, definitions as never) as unknown as Record<
    string,
    { toRoutes(): unknown[] }
  >;
  return exports[`${name}Routes`]!.toRoutes();
}
const route = (path: string, definition: object, ...rest: unknown[]) =>
  (craftRoute as any)(path, definition, ...rest);
const routeA = (extra: object = {}) =>
  route('a', { component: PageA, ...extra }).withProviders(() => [
    provideReleaseA!(),
  ]);
const routeB = (extra: object = {}, ...rest: unknown[]) =>
  route('b', { component: PageB, ...extra }, ...rest).withProviders(() => [
    provideReleaseB!(),
  ]);
const routeC = () => route('c', { component: PageC });

let destroy: (() => void) | undefined;
let rejections: unknown[] = [];
const onRejection = (error: unknown) => rejections.push(error);
beforeEach(() => {
  log = [];
  live = new Set();
  built = {};
  answer = true;
  rejections = [];
  gate = new Promise((resolve) => (open = resolve));
  process.on('unhandledRejection', onRejection);
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
  process.off('unhandledRejection', onRejection);
  vi.restoreAllMocks();
});

async function mount(
  routes: unknown[],
  url: string,
  providers: unknown[] = [],
) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      ...(provideCraftRouter(routes as never) as unknown[]),
      ...providers,
    ] as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as {
    url: string;
    navigateByUrl(url: string): Promise<boolean>;
    preload(url: string): Promise<void>;
  };
  const text = () => (view.element.textContent ?? '').trim();
  const settle = async (ms = 0) => {
    if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
    for (let turn = 0; turn < 6; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      await view.flush();
    }
    return text();
  };
  const go = async (to: string, ms = 0) => {
    // The answer comes with the page, which some of these tests hold back.
    void router.navigateByUrl(to);
    return settle(ms);
  };
  await settle();
  return { router, text, settle, go };
}
const alive = () => [...live].sort();

describe('the services of a route', () => {
  it('are released once the page has been replaced, visit after visit', async () => {
    const { go } = await mount(compile(routeA(), routeC()), '/a');
    expect(alive()).toEqual(['ReleaseA1']);

    expect(await go('/c')).toBe('PageC');
    // The page first, then what it was using.
    expect(log).toEqual(['-PageA(with ReleaseA1)', '-ReleaseA1']);

    expect(await go('/a')).toBe('PageA:ReleaseA2');
    expect(alive()).toEqual(['ReleaseA2']);
    await go('/c');
    await go('/a');
    expect(alive()).toEqual(['ReleaseA3']);
  });

  it('stop their effects and their requests', async () => {
    const tick = craftSignal(0);
    const seen: number[] = [];
    let aborted = false;
    const { ReleaseBusy, provideReleaseBusy } = craftService(
      { name: 'ReleaseBusy', providedIn: 'toProvide' },
      function* () {
        yield* craftEffect('watch', function* () {
          return () => void seen.push(tick());
        });
        yield* query('slow', {
          params: () => true as const,
          loader: ({ abortSignal }) =>
            new Promise<string>(() => {
              abortSignal.addEventListener('abort', () => (aborted = true));
            }),
        });
      },
    ) as unknown as Record<string, any>;
    const Busy = craftComponent('ReleaseBusyPage', function* () {
      yield* ReleaseBusy!();
      return p('busy');
    } as never);
    const { go } = await mount(
      compile(
        route('busy', { component: Busy }).withProviders(() => [
          provideReleaseBusy!(),
        ]),
        routeC(),
      ),
      '/busy',
    );
    tick.set(1);
    expect(seen).toEqual([0, 1]);

    await go('/c');
    tick.set(2);
    expect(seen).toEqual([0, 1]);
    expect(aborted).toBe(true);
  });

  it('stop a mutation still under way', async () => {
    let aborted = false;
    let save!: () => unknown;
    const { ReleaseSave, provideReleaseSave } = craftService(
      { name: 'ReleaseSave', providedIn: 'toProvide' },
      function* () {
        const saving = yield* mutation('saving', {
          method: (id: number) => id,
          loader: ({ abortSignal }) =>
            new Promise<number>(() => {
              abortSignal.addEventListener('abort', () => (aborted = true));
            }),
        });
        save = () => saving.mutate(1);
      },
    ) as unknown as Record<string, any>;
    const Saving = craftComponent('ReleaseSavingPage', function* () {
      yield* ReleaseSave!();
      return p('saving');
    } as never);
    const { go, settle } = await mount(
      compile(
        route('save', { component: Saving }).withProviders(() => [
          provideReleaseSave!(),
        ]),
        routeC(),
      ),
      '/save',
    );
    save();
    await settle();
    expect(aborted).toBe(false);
    await go('/c');
    expect(aborted).toBe(true);
  });

  it('stay for a change of the address the page is kept for', async () => {
    const { go } = await mount(compile(routeA(), routeC()), '/a');
    expect(await go('/a?tab=2')).toBe('PageA:ReleaseA1');
    expect(alive()).toEqual(['ReleaseA1']);
    expect(log).toEqual([]);
  });

  it('are released when no route matches any more', async () => {
    const { go } = await mount(compile(routeA()), '/a');
    expect(await go('/nowhere')).toBe('');
    expect(alive()).toEqual([]);
  });

  it('are released with the application', async () => {
    await mount(compile(routeA()), '/a');
    destroy!();
    destroy = undefined;
    expect(log).toEqual(['-PageA(with ReleaseA1)', '-ReleaseA1']);
  });

  it('do not stop the navigation when their cleanup fails', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {
      /* read below */
    });
    const { ReleaseBroken, provideReleaseBroken } = craftService(
      { name: 'ReleaseBroken', providedIn: 'toProvide' },
      function* () {
        inject(DestroyRef).onDestroy(() => {
          throw new Error('broken cleanup');
        });
        yield* craftExpose('id', 'broken');
      },
    ) as unknown as Record<string, any>;
    const Broken = craftComponent('ReleaseBrokenPage', function* () {
      yield* ReleaseBroken!();
      return p('broken');
    } as never);
    const { go } = await mount(
      compile(
        route('broken', { component: Broken }).withProviders(() => [
          provideReleaseBroken!(),
        ]),
        routeC(),
      ),
      '/broken',
    );
    expect(await go('/c')).toBe('PageC');
    expect(reported.mock.calls.flat().map(String)).toEqual([
      'Error: broken cleanup',
    ]);
    expect(rejections).toEqual([]);
  });

  it('are released when the next page fails to render', async () => {
    const Failing = craftComponent('ReleaseFailingPage', () => {
      throw new Error('no render');
    });
    const { go } = await mount(
      compile(routeA(), route('fails', { component: Failing }), routeC()),
      '/a',
    );
    await expect(go('/fails')).rejects.toThrow('no render');
    // The page being left is removed before the next one is built.
    expect(log).toEqual(['-PageA(with ReleaseA1)', '-ReleaseA1']);
    expect(await go('/c')).toBe('PageC');
    expect(alive()).toEqual([]);
  });

  it('are released at the end of each request of a server', async () => {
    const App = craftComponent('ReleaseSsrApp', () =>
      div([CraftRouterOutlet()]),
    );
    const request = () =>
      renderCraft({
        config: {
          providers: [
            provideCraftRootComponent(App),
            provideCraftRouter(compile(routeA()) as never),
          ],
        },
        url: '/a',
      });
    const results = await Promise.all([request(), request()]);
    expect(results.map(({ rootHtml }) => rootHtml)).toEqual([
      expect.stringContaining('PageA:ReleaseA1'),
      expect.stringContaining('PageA:ReleaseA2'),
    ]);
    expect(alive()).toEqual([]);
  });
});

describe('the services of the route being left', () => {
  it('stay while its page is on screen, until the next one replaces it', async () => {
    const { go, settle } = await mount(
      compile(routeA(), routeB({ canActivate: heldGuard, stayMs: 5000 })),
      '/a',
    );
    expect(await go('/b')).toBe('PageA:ReleaseA1');
    expect(alive()).toEqual(['ReleaseA1']);
    open();
    expect(await settle()).toBe('PageB:ReleaseB1');
    expect(log).toEqual(['-PageA(with ReleaseA1)', '-ReleaseA1']);
  });

  it('go when the screen is blanked, before the next page is there', async () => {
    const { go, settle } = await mount(
      compile(
        routeA(),
        routeB({ canActivate: heldGuard, stayMs: 5, blankMs: 5000 }),
      ),
      '/a',
    );
    expect(await go('/b', 20)).toBe('');
    expect(alive()).toEqual([]);
    open();
    expect(await settle()).toBe('PageB:ReleaseB1');
  });

  it('stay until a View Transition swaps the page', async () => {
    const swaps: (() => void)[] = [];
    const { go, text, settle } = await mount(
      compile(routeA(), routeB(), routeC()),
      '/a',
      [
        provideCraftViewTransitionsEnabled(true),
        provideCraftStartViewTransition((swap) => void swaps.push(swap)),
      ],
    );
    // The first page is not a swap: nothing was on screen before it.
    expect(swaps).toEqual([]);
    await settle();
    expect(text()).toBe('PageA:ReleaseA1');

    // Two navigations before the browser swaps anything.
    await go('/b');
    await go('/c');
    expect(text()).toBe('PageA:ReleaseA1');
    expect(alive()).toEqual(['ReleaseA1']);

    // The swap of the page that was skipped does nothing.
    swaps.shift()!();
    expect(alive()).toEqual(['ReleaseA1']);
    swaps.shift()!();
    // Done inside the callback: the browser captures the new page alone.
    expect(text()).toBe('PageC');
    await settle();
    expect(alive()).toEqual([]);
    expect(log).toEqual(['-PageA(with ReleaseA1)', '-ReleaseA1']);
  });
});

describe('the services of a route that is not displayed in the end', () => {
  const usesB = function* () {
    yield* ReleaseB!();
    return yield* heldGuard();
  };

  it('are released as soon as another navigation replaces it', async () => {
    const { go } = await mount(
      compile(routeA(), routeB({ canActivate: usesB, stayMs: 5000 }), routeC()),
      '/a',
    );
    expect(await go('/b')).toBe('PageA:ReleaseA1');
    expect(alive()).toEqual(['ReleaseA1', 'ReleaseB1']);
    expect(await go('/c')).toBe('PageC');
    expect(alive()).toEqual([]);
    // The guard that answers now answers for nobody.
    open();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(rejections).toEqual([]);
  });

  it('do not have their guard run again once the page is left', async () => {
    let runs = 0;
    // Started ahead by the layout, then adopted by the nested outlet.
    const { go } = await mount(
      compile(
        routeC(),
        route('layout', {
          component: ReleaseLayout,
          holdUntil: function* () {
            return [];
          },
          children: compile(
            route('child', {
              component: PageC,
              stayMs: 5000,
              canActivate: function* () {
                runs++;
                yield* craftAwait(gate);
                yield* ReleaseA!();
                return true;
              },
            }),
          ),
        }).withProviders(() => [provideReleaseA!()]),
      ),
      '/c',
    );
    await go('/layout/child');
    await go('/c');
    open();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(runs).toBe(1);
    expect(rejections).toEqual([]);
  });

  it('stay with the pending component shown from it', async () => {
    let openC!: () => void;
    const gateC = new Promise<void>((resolve) => (openC = resolve));
    const { go, settle } = await mount(
      compile(
        routeA(),
        routeB({
          canActivate: usesB,
          stayMs: 0,
          blankMs: 0,
          pendingComponent: craftRouteTarget(WaitingB as never),
        }),
        route('c', {
          component: PageC,
          stayMs: 5000,
          canActivate: function* () {
            yield* craftAwait(gateC);
            return true;
          },
        }),
      ),
      '/a',
    );
    expect(await go('/b', 10)).toBe('WaitingB:ReleaseB1');
    expect(alive()).toEqual(['ReleaseB1']);

    expect(await go('/c')).toBe('WaitingB:ReleaseB1');
    expect(alive()).toEqual(['ReleaseB1']);
    openC();
    expect(await settle()).toBe('PageC');
    expect(log.slice(-2)).toEqual(['-WaitingB(with ReleaseB1)', '-ReleaseB1']);
  });

  it('are released when its guard refuses and the previous page comes back', async () => {
    answer = false;
    const { go, router, settle } = await mount(
      compile(routeA(), routeB({ canActivate: usesB, stayMs: 5000 })),
      '/a',
    );
    await go('/b');
    open();
    expect(await settle()).toBe('PageA:ReleaseA2');
    expect(router.url).toBe('/a');
    expect(alive()).toEqual(['ReleaseA2']);
  });

  const refusing = (outcome: (api: any) => unknown) =>
    routeB(
      {
        canActivate: function* () {
          yield* ReleaseB!();
          return craftException({ _tag: 'RELEASE_REFUSED' });
        },
      },
      {
        RELEASE_REFUSED: craftExceptionHandler(function* (api: any) {
          return outcome(api);
        } as never),
      },
    );

  it('are released when its guard redirects', async () => {
    const { go } = await mount(
      compile(
        routeA(),
        refusing(({ redirectUrl }) => redirectUrl('/c')),
        routeC(),
      ),
      '/a',
    );
    expect(await go('/b')).toBe('PageC');
    expect(alive()).toEqual([]);
  });

  it('stay with the component its refusal renders, until the next page', async () => {
    const { go } = await mount(
      compile(
        routeA(),
        refusing(({ renderComponent }) =>
          renderComponent({ component: RefusedB }),
        ),
        routeC(),
      ),
      '/a',
    );
    expect(await go('/b')).toBe('RefusedB:ReleaseB1');
    expect(alive()).toEqual(['ReleaseB1']);
    expect(await go('/c')).toBe('PageC');
    expect(alive()).toEqual([]);
    expect(log.slice(-2)).toEqual(['-RefusedB(with ReleaseB1)', '-ReleaseB1']);
  });
});

describe('nested routes', () => {
  const nested = (parent: object = {}, child: object = {}) => [
    route('layout', {
      component: ReleaseLayout,
      children: compile(
        route('child', { component: PageChild, ...child }).withProviders(() => [
          provideReleaseChild!(),
        ]),
        route('other', { component: PageC }),
      ),
      ...parent,
    }).withProviders(() => [provideReleaseA!()]),
    route('c', { component: PageC }),
  ];

  it('release the child alone while the layout stays', async () => {
    const { go } = await mount(compile(...nested()), '/layout/child');
    expect(await go('/layout/other')).toBe('Layout:ReleaseA1 PageC');
    expect(alive()).toEqual(['ReleaseA1']);
  });

  it('release the child before the layout it is displayed in', async () => {
    const { go } = await mount(compile(...nested()), '/layout/child');
    expect(await go('/c')).toBe('PageC');
    expect(log).toEqual([
      '-PageChild(with ReleaseChild1)',
      '-ReleaseChild1',
      '-Layout',
      '-ReleaseA1',
    ]);
  });

  it('let a child prepared ahead end quietly once its layout is left', async () => {
    let openChild!: () => void;
    const childGate = new Promise<void>((resolve) => (openChild = resolve));
    const { go } = await mount(
      compile(
        routeC(),
        route('layout', {
          component: ReleaseLayout,
          stayMs: 5000,
          // The child is started while the layout holds.
          holdUntil: function* () {
            yield* craftAwait(gate);
            return [];
          },
          children: compile(
            route('child', {
              component: PageChild,
              canActivate: function* () {
                yield* craftAwait(childGate);
                return true;
              },
              children: compile(route('leaf', { component: PageC })),
            }),
          ),
        }).withProviders(() => [provideReleaseA!()]),
        route('d', { component: PageC }),
      ),
      '/c',
    );
    await go('/layout/child/leaf');
    await go('/d');
    openChild();
    open();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(rejections).toEqual([]);
    expect(alive()).toEqual([]);
  });
});

describe('a route prepared by router.preload', () => {
  it('has one instance of its services, released when its page is left', async () => {
    const { go, router } = await mount(
      compile(
        routeC(),
        routeB({
          canActivate: function* () {
            yield* ReleaseB!();
            return true;
          },
        }),
      ),
      '/c',
    );
    await router.preload('/b');
    expect(alive()).toEqual(['ReleaseB1']);
    expect(await go('/b')).toBe('PageB:ReleaseB1');
    expect(await go('/c')).toBe('PageC');
    expect(log).toEqual(['-PageB(with ReleaseB1)', '-ReleaseB1']);
  });
});
