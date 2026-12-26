// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

type Collection = Record<string, unknown> & { toRoutes(): unknown[] };

const Login = craftComponent('RedirectLogin', () => p('LOGIN'));
const Home = craftComponent('RedirectHome', () => p('HOME'));

let collections = 0;
function collect(...definitions: object[]): {
  name: string;
  exports: Record<string, unknown>;
  routes: unknown[];
} {
  const name = `redirectLoop${collections++}`;
  const exports = craftRoutes(name, definitions as never) as unknown as Record<
    string,
    unknown
  >;
  return {
    name,
    exports,
    routes: (exports[`${name}Routes`] as Collection).toRoutes(),
  };
}

let destroy: (() => void) | undefined;
beforeEach(() => window.history.replaceState(null, '', '/home'));
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

const denied = () => craftException({ _tag: 'Denied' as const }, {});
const redirecting = (target: string) => ({
  handleExceptions: {
    Denied: craftExceptionHandler(function* ({ redirectUrl }) {
      return redirectUrl(target);
    }),
  },
});

async function mount(routes: unknown[]) {
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter([
      ...collect(
        { path: 'home', component: Home },
        { path: 'login', component: Login },
      ).routes,
      ...routes,
    ] as never) as never,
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
  const text = () => view.element.textContent;
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      await view.flush();
    }
    return text();
  };
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    return settle();
  };
  return {
    router,
    text,
    settle,
    go,
    injector: view.injector,
    element: view.element,
  };
}

describe('a redirection that never arrives', () => {
  const guarded = (path: string, target: string, asked: () => boolean) =>
    collect({
      path,
      component: Login,
      *canActivate() {
        return asked() ? denied() : true;
      },
      ...redirecting(target),
    }).routes;

  it('stops two guards that send to each other, and says why', async () => {
    const reported = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    let calls = 0;
    // The hard stop keeps a failing run from looping for ever.
    const asked = () => ++calls < 200;
    const { go, settle } = await mount([
      ...guarded('a', '/b', asked),
      ...guarded('b', '/a', asked),
    ]);

    await go('/a');
    for (let turn = 0; turn < 20; turn++) await settle();

    expect(calls).toBeLessThan(30);
    expect(reported).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('20 redirections in a row'),
      }),
    );
    reported.mockRestore();
  });

  it('leaves a long chain that arrives alone', async () => {
    const chain = Array.from({ length: 10 }, (_, step) =>
      guarded(`s${step}`, step === 9 ? '/home' : `/s${step + 1}`, () => true),
    ).flat();
    const { go, settle, router } = await mount(chain);

    await go('/s0');
    for (let turn = 0; turn < 10; turn++) await settle();
    expect(router.url).toBe('/home');
    // The count starts again with each navigation.
    await go('/s0');
    for (let turn = 0; turn < 10; turn++) await settle();
    await go('/s0');
    for (let turn = 0; turn < 10; turn++) await settle();
    expect(router.url).toBe('/home');
  });
});
