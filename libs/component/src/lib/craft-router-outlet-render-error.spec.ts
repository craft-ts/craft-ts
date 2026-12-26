// @vitest-environment jsdom
import {
  craftAwait,
  craftRoute,
  craftRoutes,
  provideCraftRouter,
  withErrorComponent,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

/** A page that throws while it renders gives way to the error component. */
let released: string[] = [];
let destroy: (() => void) | undefined;

afterEach(() => {
  destroy?.();
  destroy = undefined;
  released = [];
  vi.restoreAllMocks();
});

const Home = craftComponent('RenderErrorHome', () => p('home'));
const Screen = craftComponent('RenderErrorScreen', () => p('error screen'));
const RouteScreen = craftComponent('RenderErrorRouteScreen', () =>
  p('route error screen'),
);
const Failing = craftComponent('RenderErrorFailing', () => {
  throw new Error('boom');
});
const Sibling = craftComponent('RenderErrorSibling', () => {
  inject(DestroyRef).onDestroy(() => released.push('Sibling'));
  return p('header');
});
const Holder = craftComponent('RenderErrorHolder', () =>
  div([Sibling({}), Failing({}), p('footer')]),
);
const Layout = craftComponent('RenderErrorLayout', () =>
  div([p('layout'), CraftRouterOutlet({})]),
);

const Index = craftComponent('RenderErrorIndex', () => p('index'));

const route = (path: string, definition: object, ...rest: unknown[]) =>
  (craftRoute as any)(path, definition, ...rest);

let collections = 0;
function compile(definitions: unknown[]): unknown[] {
  const name = `renderError${collections++}`;
  const exports = craftRoutes(name, definitions as never) as unknown as Record<
    string,
    { toRoutes(): unknown[] }
  >;
  return exports[`${name}Routes`]!.toRoutes();
}

const pages = () => [
  route('', { component: Home }),
  route('direct', { component: Failing }),
  route('child', { component: Holder }),
  route('own', {
    component: Failing,
    errorComponent: { component: RouteScreen },
  }),
  route('later', { component: Holder }, function* () {
    yield* craftAwait(Promise.resolve());
    return true;
  }),
  route('layout', {
    component: Layout,
    children: compile([
      route('', { component: Index }),
      route('page', { component: Holder }),
    ]),
  }),
];

async function mount(screen?: unknown, url = '/') {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(
      compile(pages()) as never,
      ...((screen
        ? [withErrorComponent({ component: screen } as never)]
        : []) as never[]),
    ) as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as { navigateByUrl(url: string): Promise<boolean> };
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      await view.flush();
    }
  };
  const text = () => (view.element.textContent ?? '').trim();
  const go = async (to: string) => {
    let failure: unknown;
    try {
      await router.navigateByUrl(to);
    } catch (error) {
      failure = error;
    }
    await settle();
    return { text: text(), failure: failure && String(failure) };
  };
  await settle();
  return { go, text };
}

describe('a page that throws while it renders', () => {
  it.each(['/direct', '/child', '/later'])(
    'shows the global error component for %s, then navigates on',
    async (url) => {
      const { go } = await mount(Screen);
      expect(await go(url)).toEqual({
        text: 'error screen',
        failure: 'Error: boom',
      });
      expect(await go('/')).toEqual({ text: 'home', failure: undefined });
      // And again: the failed page left nothing that would keep it away.
      expect(await go(url)).toEqual({
        text: 'error screen',
        failure: 'Error: boom',
      });
    },
  );

  it('releases what the failed page had built', async () => {
    const { go } = await mount(Screen);
    await go('/child');
    expect(released).toEqual(['Sibling']);
  });

  it('prefers the error component of the route', async () => {
    const { go } = await mount(Screen);
    expect((await go('/own')).text).toBe('route error screen');
  });

  it('replaces the page of a nested outlet only', async () => {
    const { go } = await mount(Screen);
    expect((await go('/layout')).text).toBe('layoutindex');
    expect(await go('/layout/page')).toEqual({
      text: 'layouterror screen',
      failure: 'Error: boom',
    });
    expect(await go('/')).toEqual({ text: 'home', failure: undefined });
  });

  // Its layout mounts the page with itself: they fail together.
  it('fails a layout and the page it mounts together', async () => {
    const { go } = await mount(Screen);
    expect((await go('/layout/page')).text).toBe('error screen');
    expect((await go('/layout')).text).toBe('layoutindex');
  });

  // No navigation is there to reject: the application fails to mount.
  it('still fails the mount when the first page throws', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    window.history.replaceState(null, '', '/child');
    const mounting = renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(
        compile(pages()) as never,
        withErrorComponent({ component: Screen } as never) as never,
      ) as never,
    });
    await expect(mounting).rejects.toThrow('boom');
    expect(document.body.textContent?.trim()).toBe('');
    host.remove();
  });

  it.each(['/direct', '/child', '/later'])(
    'leaves nothing on screen for %s without an error component',
    async (url) => {
      const { go } = await mount();
      expect(await go(url)).toEqual({ text: '', failure: 'Error: boom' });
      expect(await go('/')).toEqual({ text: 'home', failure: undefined });
    },
  );

  it('does not loop when the error component throws too', async () => {
    let renders = 0;
    const BrokenScreen = craftComponent('RenderErrorBrokenScreen', () => {
      renders++;
      throw new Error('broken screen');
    });
    const reported = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const { go } = await mount(BrokenScreen);
    expect(await go('/child')).toEqual({ text: '', failure: 'Error: boom' });
    expect(renders).toBe(1);
    expect(reported.mock.calls.flat().map(String)).toContain(
      'Error: broken screen',
    );
    expect(await go('/')).toEqual({ text: 'home', failure: undefined });
  });
});

const SsrApp = craftComponent('RenderErrorSsrApp', () =>
  div([CraftRouterOutlet()]),
);

describe('a page that throws while the server renders it', () => {
  it.each(['/direct', '/child'])(
    'still fails the request of %s',
    async (url) => {
      const rendered = renderCraft({
        config: {
          providers: [
            provideCraftRootComponent(SsrApp),
            provideCraftRouter(
              compile(pages()) as never,
              withErrorComponent({ component: Screen } as never) as never,
            ),
          ],
        },
        url,
      });
      await expect(rendered).rejects.toThrow('boom');
    },
  );
});
