// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  provideCraftRouter,
  provideCraftViewTransitionsEnabled,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { runInCraftContext, signal } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * A row of refusals ends once the router rests, or when the browser or the
 * application navigates: a refusal on its own goes back to the page before.
 * Pages that send to each other never come to rest, whatever the layouts
 * admitted on the way.
 */

const sleep = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
let count = 0;
function compile(...routes: object[]) {
  const name = `ro${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}
const page = (text: string) =>
  craftComponent(`Ro${count++}`, function* () {
    return p(text);
  });

const BOUND = 200;

interface Options {
  initial?: string;
  closed?: ('g' | 'h')[];
  stay?: boolean;
  vt?: boolean;
  chain?: { readonly top: number; readonly child: number };
}

async function mount(options: Options = {}) {
  let runs = 0;
  let loop = false;
  const open = { g: signal(true), h: signal(true) };
  for (const key of options.closed ?? []) open[key].set(false);
  const over = () => {
    if (++runs <= BOUND) return false;
    loop = true;
    return true;
  };
  const gate = (path: string, key: 'g' | 'h') => ({
    path,
    component: page(path.toUpperCase()),
    canActivate: function* () {
      if (over() || open[key]()) return true;
      return options.stay ? craftException({ _tag: 'Denied' as const }) : false;
    },
    ...(options.stay
      ? {
          handleExceptions: {
            Denied: craftExceptionHandler(function* ({ stay }) {
              return stay();
            }),
          },
        }
      : {}),
  });
  // Always sends on.
  const hop = (path: string, to: string) => ({
    path,
    component: page('HOP'),
    canActivate: function* () {
      if (over()) return true;
      return craftException({ _tag: 'Denied' as const });
    },
    handleExceptions: {
      Denied: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl(to);
      }),
    },
  });
  const chain = (prefix: string, base: string, size: number, end: string) =>
    Array.from({ length: size }, (_, index) =>
      hop(
        `${prefix}${index}`,
        index === size - 1 ? end : `${base}/${prefix}${index + 1}`,
      ),
    );
  const kids = (base: string) => [
    { path: 'a', component: page('A') },
    { path: 'b', component: page('B') },
    gate('gate', 'g'),
    gate('gate2', 'h'),
    hop('x', base === '/s' ? '/o/x' : base === '/o' ? '/x' : '/s/x'),
    ...chain('k', base, options.chain?.child ?? 0, `${base}/a`),
  ];
  const Layout = (name: string) =>
    craftComponent(`RoLayout${count++}`, function* () {
      return div([p(`${name} `), CraftRouterOutlet({})]);
    });
  window.history.replaceState(null, '', options.initial ?? '/start');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const swaps: (() => void)[] = [];
  if (options.vt) {
    Object.assign(document, {
      startViewTransition: (swap: () => void) => void swaps.push(swap),
    });
  }
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'start', component: page('START') },
          ...kids(''),
          ...chain('r', '', options.chain?.top ?? 0, '/s/k0'),
          {
            path: 's',
            component: Layout('S'),
            children: compile(...kids('/s')),
          },
          {
            path: 'o',
            component: Layout('O'),
            children: compile(...kids('/o')),
          },
        ) as never,
      ),
      ...(options.vt ? [provideCraftViewTransitionsEnabled(true)] : []),
    ] as never,
  });
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  let starts = 0;
  router.events?.subscribe((event) => {
    if (event.type === 'NavigationStart') starts++;
  });
  const settle = async () => {
    // Until nothing starts any more, within a bound.
    for (let turn = 0, quiet = 0; turn < 300 && quiet < 6; turn++) {
      const before = starts;
      await sleep();
      swaps.splice(0).forEach((swap) => swap());
      await rendered.flush();
      quiet = starts === before && !swaps.length ? quiet + 1 : 0;
    }
  };
  await settle();
  end = () => {
    Reflect.deleteProperty(document, 'startViewTransition');
    rendered.destroy();
    vi.restoreAllMocks();
  };
  return {
    open,
    errors: error,
    looped: () => loop,
    screen: () => [router.url, rendered.element.textContent],
    async go(...paths: string[]) {
      for (const path of paths) {
        void router.navigateByUrl(path);
        await settle();
      }
    },
    async back() {
      window.history.back();
      await settle();
    },
    /** An address the browser goes to by itself. */
    async typed(path: string) {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await settle();
    },
  };
}

let end: (() => void) | undefined;
afterEach(() => {
  end?.();
  end = undefined;
});

const levels = [
  ['at the top', '', ''],
  ['in a child outlet', '/s', 'S '],
] as const;
const answers = [
  ['false', {}],
  ['stay()', { stay: true }],
  ['false, with view transitions', { vt: true }],
] as const;

describe.each(levels)('going back in the history %s', (_, base, layout) => {
  it.each(answers)(
    'goes to the page before at each refusal (%s)',
    async (_answer, options) => {
      const app = await mount(options);
      await app.go(`${base}/a`, `${base}/gate`, `${base}/gate2`, `${base}/b`);
      app.open.g.set(false);
      app.open.h.set(false);

      await app.back();
      expect(app.screen()).toEqual([`${base}/b`, `${layout}B`]);
      await app.back();
      expect(app.screen()).toEqual([`${base}/b`, `${layout}B`]);
    },
  );

  it.each(answers)(
    'goes to the page before after a first address loaded is refused (%s)',
    async (_answer, options) => {
      const app = await mount({
        ...options,
        initial: `${base}/gate`,
        closed: ['g'],
      });
      app.open.g.set(true);
      await app.go(`${base}/gate2`, `${base}/b`);
      app.open.g.set(false);
      app.open.h.set(false);

      await app.back();
      await app.back();

      expect(app.screen()).toEqual([`${base}/b`, `${layout}B`]);
    },
  );

  it('does the same for thirty addresses typed in the browser', async () => {
    const app = await mount();
    await app.go(`${base}/a`, `${base}/b`);
    app.open.g.set(false);

    for (let time = 0; time < 30; time++) {
      await app.typed(`${base}/gate`);
      expect(app.screen()).toEqual([`${base}/b`, `${layout}B`]);
    }
  }, 20000);
});

describe.each([
  ['', false],
  [', with view transitions', true],
] as const)('three pages of two branches sending to each other%s', (_, vt) => {
  it.each(['/x', '/s/x', '/o/x'])('ends, asked at %s', async (url) => {
    const app = await mount({ vt });
    await app.go('/a');

    await app.go(url);

    expect(app.looped()).toBe(false);
    expect(app.errors).toHaveBeenCalledTimes(1);
  });

  it('ends when it is the first address loaded', async () => {
    const app = await mount({ vt, initial: '/x' });

    expect(app.looped()).toBe(false);
    expect(app.errors).toHaveBeenCalledTimes(1);
  });
});

it.each([
  [12, 12],
  [19, 19],
] as const)(
  'follows %i redirections to a layout, then %i under it, each time asked',
  async (top, child) => {
    const app = await mount({ chain: { top, child } });

    await app.go('/r0');
    expect(app.screen()).toEqual(['/s/a', 'S A']);
    await app.go('/b', '/r0');
    expect(app.screen()).toEqual(['/s/a', 'S A']);
    expect(app.errors).not.toHaveBeenCalled();
  },
);
