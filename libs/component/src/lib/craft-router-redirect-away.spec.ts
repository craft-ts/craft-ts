// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  provideCraftRouter,
} from '@craft-ts/core';
import {
  ɵCraftErrorHandler,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { craftComponent, CraftRouterOutlet, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const Home = craftComponent('AwayHome', () => p('home'));
const Next = craftComponent('AwayNext', () => p('next'));
const Never = craftComponent('AwayNever', () => p('never'));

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
  process.off('unhandledRejection', keep);
});

let collections = 0;
async function mount(target: string) {
  const name = `awayFrom${collections++}`;
  const collection = craftRoutes(name, [
    { path: 'home', component: Home },
    { path: 'next', component: Next },
    {
      path: 'refused',
      component: Never,
      canActivate: () => craftException({ _tag: 'Denied' as const }, {}),
      handleExceptions: {
        Denied: craftExceptionHandler(function* ({
          redirectUrl,
        }: {
          redirectUrl(url: string): unknown;
        }) {
          return redirectUrl(target) as never;
        } as never),
      },
    },
  ] as never) as unknown as Record<string, { toRoutes(): unknown[] }>;
  const reports: unknown[] = [];
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      ...(provideCraftRouter(
        collection[`${name}Routes`]!.toRoutes() as never,
      ) as never as unknown[]),
      {
        provide: ɵCraftErrorHandler,
        useValue: {
          handleError: (error: unknown) => void reports.push(error),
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

const says = (target: string, why: string) =>
  expect.objectContaining({
    message: expect.stringContaining(`"/refused" to "${target}" ${why}`),
  });

it.each([
  ['https://other.example/x', 'goes to another host'],
  ['//other.example/x', 'goes to another host'],
  ['http://', 'is not an address the router can read'],
  ['//', 'is not an address the router can read'],
  ['https://[', 'is not an address the router can read'],
])(
  'hands CraftErrorHandler, once, a guard redirecting to "%s"',
  async (target, why) => {
    const { router, settle, reports } = await mount(target);
    await expect(router.navigateByUrl('/refused')).resolves.toBe(false);
    expect(await settle()).toBe('');
    expect(window.location.pathname).toBe('/refused');
    expect(reports).toEqual([says(target, why)]);
    expect(unhandled).toEqual([]);
    await router.navigateByUrl('/next');
    expect(await settle()).toBe('next');
  },
);

it('does so on the first page too', async () => {
  window.history.replaceState(null, '', '/refused');
  const { settle, reports } = await mount('https://other.example/x');
  expect(await settle()).toBe('');
  expect(reports).toEqual([
    says('https://other.example/x', 'goes to another host'),
  ]);
  expect(unhandled).toEqual([]);
});

it('follows an absolute address of the document as before', async () => {
  const { router, settle, reports } = await mount(
    `${window.location.origin}/next?a=1#b`,
  );
  await expect(router.navigateByUrl('/refused')).resolves.toBe(true);
  expect(await settle()).toBe('next');
  expect(window.location.href).toBe(`${window.location.origin}/next?a=1#b`);
  expect(reports).toEqual([]);
});
