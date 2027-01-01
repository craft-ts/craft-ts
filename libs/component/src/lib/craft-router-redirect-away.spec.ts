// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  createBrowserPlatform,
  provideCraftPlatform,
  provideCraftRouter,
  withCraftViewTransitions,
  withHashLocation,
} from '@craft-ts/core';
import {
  ɵCraftErrorHandler,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const Home = craftComponent('AwayHome', () => p('home'));
const Next = craftComponent('AwayNext', () => p('next'));
const Never = craftComponent('AwayNever', () => p('never'));
const Any = craftComponent('AwayAny', () => p('wildcard'));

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
  Reflect.deleteProperty(document, 'startViewTransition');
  process.off('unhandledRejection', keep);
});

let collections = 0;
const answers = (target: string) => ({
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
});

async function mount(
  target: string,
  {
    hash = false,
    viewTransitions = false,
    handlerGoes = undefined as string | undefined,
  } = {},
) {
  const name = `awayFrom${collections++}`;
  const collection = craftRoutes(name, [
    { path: 'home', component: Home },
    { path: 'next', component: Next },
    { path: 'refused', component: Never, ...answers(target) },
    { path: 'back', component: Never, ...answers('/refused') },
    { path: 'user:42', component: Next },
    { path: '**', component: Any },
  ] as never) as unknown as Record<string, { toRoutes(): unknown[] }>;
  const reports: unknown[] = [];
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      ...(hash ? [provideCraftPlatform(createBrowserPlatform(window))] : []),
      ...(provideCraftRouter(
        collection[`${name}Routes`]!.toRoutes() as never,
        ...((hash ? [withHashLocation()] : []) as never[]),
        ...((viewTransitions ? [withCraftViewTransitions()] : []) as never[]),
      ) as never as unknown[]),
      {
        provide: ɵCraftErrorHandler,
        useValue: {
          handleError: (error: unknown) => {
            reports.push(error);
            if (handlerGoes) void router.navigateByUrl(handlerGoes);
          },
        },
      },
    ] as never,
  });
  destroy = () => view.destroy();
  const router: {
    navigateByUrl(url: string): Promise<boolean>;
    events?: {
      subscribe(next: (event: { type: string; url: string }) => void): unknown;
    };
  } = runInCraftContext(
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

const says = (target: string) =>
  expect.objectContaining({
    message: expect.stringContaining(
      `"/refused" to "${target}" was refused by the browser's history`,
    ),
    cause: expect.objectContaining({ name: 'SecurityError' }),
  });

const { host } = window.location;

it.each([
  'https://other.example/x',
  '//other.example/x',
  'http://',
  '//',
  'https://[',
  `http://user@${host}/next`,
  `http://u:p@${host}/next`,
  '/\t/other.example/x',
  'ht\ntp://other.example/x',
  '\u0001https://other.example/x',
])(
  'hands CraftErrorHandler, once, a guard redirecting to %j',
  async (target) => {
    const { router, settle, reports } = await mount(target);
    await expect(router.navigateByUrl('/refused')).resolves.toBe(false);
    expect(await settle()).toBe('');
    expect(window.location.pathname).toBe('/refused');
    expect(reports).toEqual([says(target)]);
    expect(unhandled).toEqual([]);
    await router.navigateByUrl('/next');
    expect(await settle()).toBe('next');
  },
);

it('does so on the first page too', async () => {
  window.history.replaceState(null, '', '/refused');
  const { settle, reports } = await mount('https://other.example/x');
  expect(await settle()).toBe('');
  expect(reports).toEqual([says('https://other.example/x')]);
  expect(unhandled).toEqual([]);
});

it.each(
  [false, true].flatMap((viewTransitions) => [
    ['another host', 'https://other.example/x', viewTransitions] as const,
    ['a loop', '/back', viewTransitions] as const,
  ]),
)(
  'shows the page CraftErrorHandler opens: %s, view transitions %s',
  async (_, target, viewTransitions) => {
    if (viewTransitions) {
      Object.assign(document, {
        startViewTransition: (swap: () => void) => void setTimeout(swap, 5),
      });
    }
    const { router, settle, reports } = await mount(target, {
      viewTransitions,
      handlerGoes: '/next',
    });
    await router.navigateByUrl('/refused');
    expect(await settle()).toBe('next');
    expect(window.location.pathname).toBe('/next');
    expect(reports).toHaveLength(1);
    expect(unhandled).toEqual([]);
  },
);

it.each(['//next', 'user:42', '/next'])(
  'writes behind the hash, and follows, a redirection to %j',
  async (target) => {
    window.history.replaceState(null, '', '/#/home');
    const { router, settle, reports } = await mount(target, { hash: true });
    await expect(router.navigateByUrl('/refused')).resolves.toBe(true);
    expect(await settle()).toBe('next');
    expect(reports).toEqual([]);
    expect(unhandled).toEqual([]);
  },
);

it('follows an absolute address of the document as before', async () => {
  const { router, settle, reports } = await mount(
    `${window.location.origin}/next?a=1#b`,
  );
  await expect(router.navigateByUrl('/refused')).resolves.toBe(true);
  expect(await settle()).toBe('next');
  expect(window.location.href).toBe(`${window.location.origin}/next?a=1#b`);
  expect(reports).toEqual([]);
});

it('only warns of a guard redirecting to its own address', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { router, settle, reports } = await mount('/refused');
  await expect(router.navigateByUrl('/refused')).resolves.toBe(false);
  expect(await settle()).toBe('');
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('did not leave'));
  expect(reports).toEqual([]);
  warn.mockRestore();
});

// Only what the history refused to write is taken: the rest goes on its way.
it.each([
  ['another error', 'NavigationStart', new Error('listener broke')],
  [
    'a SecurityError once the address has moved',
    'NavigationEnd',
    new DOMException('storage blocked', 'SecurityError'),
  ],
])('lets through %s', async (_, type, thrown) => {
  const { router, settle, reports } = await mount('/next');
  router.events?.subscribe((event) => {
    if (event.type === type && event.url === '/next') throw thrown;
  });
  await router.navigateByUrl('/refused');
  await settle();
  expect(unhandled).toEqual([thrown]);
  expect(reports).toEqual([]);
});
