// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  pathParams,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runInCraftContext, signal } from './host-runtime';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { p } from './hyperscript';
import { renderCraftComponent } from './testing';

const Home = craftComponent('GuardAnswersHome', () => p('HOME'));
const Login = craftComponent('GuardAnswersLogin', () => p('LOGIN'));
const Secret = craftComponent('GuardAnswersSecret', () => p('SECRET'));

const toLogin = craftExceptionHandler(function* ({ redirectUrl }) {
  return redirectUrl('/login');
});
const loginTree = { __craftUrlTree: true, toString: () => '/login' };

let collections = 0;
/** The guards here answer what the types refuse: the routes are untyped on purpose. */
function compile(...routes: unknown[]) {
  const name = `guardAnswers${collections++}`;
  const app = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): unknown[] }
  >;
  return app[`${name}Routes`]!.toRoutes();
}

let destroy: (() => void) | undefined;
async function open(secret: unknown, url = '/secret') {
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(
      compile(
        { path: 'home', component: Home },
        { path: 'login', component: Login },
        secret,
      ) as never,
    ) as never,
  });
  destroy = () => rendered.destroy();
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await rendered.flush();
  };
  await settle();
  await router.navigateByUrl(url);
  await settle();
  return { text: () => rendered.element.textContent, router, settle };
}

beforeEach(() => window.history.replaceState(null, '', '/home'));
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

const denied = () => craftException({ _tag: 'Denied' as const });
const child = (step?: object) =>
  compile({ path: 'child', component: Secret, ...step });

describe('a guard that does not allow', () => {
  it.each<[string, unknown, string, string?]>([
    [
      'canActivate returns a redirect tree',
      { canActivate: () => loginTree },
      'LOGIN',
    ],
    [
      'canMatch returns a redirect tree',
      { canMatch: () => loginTree },
      'LOGIN',
    ],
    [
      'canActivate resolves to undefined',
      { canActivate: async () => undefined },
      '',
    ],
    ['canActivate returns null', { canActivate: () => null }, ''],
    [
      'a canMatch generator beside pathParams',
      {
        path: 'secret/:id',
        pathParams: { id: pathParams('id') },
        canMatch: function* () {
          return denied();
        },
        handleExceptions: { Denied: toLogin },
      },
      'LOGIN',
      '/secret/1',
    ],
    [
      'the canMatch of a route without component',
      {
        component: undefined,
        canMatch: function* () {
          return denied();
        },
        handleExceptions: { Denied: toLogin },
        children: child(),
      },
      'LOGIN',
      '/secret/child',
    ],
    [
      'the canActivate of a route without component, above a guard that allows',
      {
        component: undefined,
        canActivate: function* () {
          return denied();
        },
        handleExceptions: { Denied: toLogin },
        children: child({ canActivate: () => true }),
      },
      'LOGIN',
      '/secret/child',
    ],
  ])('%s', async (_name, route, shown, url) => {
    const page = await open(
      { path: 'secret', component: Secret, ...(route as object) },
      url,
    );
    expect(page.text()).toBe(shown);
  });

  it('opens the same routes once it allows', async () => {
    const page = await open(
      {
        path: 'secret',
        canMatch: () => true,
        canActivate: () => ({ user: 'ada' }),
        children: child({ canActivate: () => true }),
      },
      '/secret/child',
    );
    expect(page.text()).toBe('SECRET');
  });
});

describe('a live guard that no longer allows', () => {
  const allowed = signal(true);
  beforeEach(() => allowed.set(true));

  it.each<[string, () => unknown, string]>([
    ['returns false', () => false, 'HOME'],
    ['returns a redirect tree', () => loginTree, 'LOGIN'],
    [
      'throws',
      () => {
        throw new Error('session lost');
      },
      '',
    ],
  ])('%s', async (_name, refuse, shown) => {
    const page = await open({
      path: 'secret',
      component: Secret,
      canActivate: () => (allowed() ? true : refuse()),
    });
    expect(page.text()).toBe('SECRET');

    allowed.set(false);
    await page.settle();
    await page.settle();
    expect(page.text()).toBe(shown);
  });

  it('empties the outlet when there is no page to go back to', async () => {
    window.history.replaceState(null, '', '/secret');
    const page = await open({
      path: 'secret',
      component: Secret,
      canActivate: () => allowed(),
    });
    expect(page.text()).toBe('SECRET');

    allowed.set(false);
    await page.settle();
    expect(page.text()).toBe('');
  });

  it('is asked once when its handler answers noop()', async () => {
    let handled = 0;
    const page = await open({
      path: 'secret',
      component: Secret,
      canActivate: () => (allowed() ? true : denied()),
      handleExceptions: {
        Denied: craftExceptionHandler(function* ({ noop }) {
          handled += 1;
          return noop();
        }),
      },
    });
    allowed.set(false);
    await page.settle();
    await page.settle();
    expect(page.text()).toBe('SECRET');
    expect(handled).toBe(1);
  });
});
