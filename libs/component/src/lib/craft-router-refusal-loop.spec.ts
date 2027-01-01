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
 * A refusal that sends to an address refused in turn ends: the outlets share what
 * was refused, and how many redirections followed one another.
 */

const sleep = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
let count = 0;
function compile(...routes: object[]) {
  const name = `bo${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}
const page = (text: string) =>
  craftComponent(`Bo${count++}`, function* () {
    return p(text);
  });

const BOUND = 40;

async function mount(
  depth: 0 | 1 | 2,
  target: string,
  mode: 'live' | 'asked' | 'initial' | 'none',
  vt: boolean,
) {
  let runs = 0;
  let loop = false;
  const open: Record<string, ReturnType<typeof signal<boolean>>> = {
    n: signal(true),
    m: signal(false),
    t: signal(false),
  };
  const guarded = (
    path: string,
    text: string,
    key: string,
    answer: 'false' | 'stay' | 'noop' | string,
  ) => ({
    path,
    component: page(text),
    canActivate: function* () {
      if (++runs > BOUND) {
        loop = true;
        return true;
      }
      if (open[key]!()) return true;
      return answer === 'false'
        ? false
        : craftException({ _tag: 'Denied' as const });
    },
    ...(answer === 'false'
      ? {}
      : {
          handleExceptions: {
            Denied: craftExceptionHandler(function* ({
              redirectUrl,
              stay,
              noop,
            }) {
              return answer === 'stay'
                ? stay()
                : answer === 'noop'
                  ? noop()
                  : redirectUrl(answer);
            }),
          },
        }),
  });
  const base = ['', '/s', '/s/s'][depth]!;
  const pair = target === 'pair' || target === 'pair-top';
  const to =
    target === 'pair'
      ? `${base}/m`
      : target === 'pair-top'
        ? '/m'
        : target === 'sibling'
          ? `${base}/closed`
          : `/${target}`;
  const leaves = () => [
    guarded('n', 'SECRET', 'n', to),
    ...(target === 'pair'
      ? [guarded('m', 'OTHERSECRET', 'm', `${base}/n`)]
      : []),
    ...(target === 'sibling'
      ? [guarded('closed', 'CLOSED', 't', 'false')]
      : []),
    { path: 'p', component: page('PLAIN') },
  ];
  const Layout = craftComponent(`BoLayout${count++}`, function* () {
    return div([p('L '), CraftRouterOutlet({})]);
  });
  const under = (level: number): object[] =>
    level === 0
      ? leaves()
      : [
          {
            path: 's',
            component: Layout,
            children: compile(...under(level - 1)),
          },
        ];
  window.history.replaceState(
    null,
    '',
    mode === 'initial' ? `${base}/n` : '/start',
  );
  if (mode === 'initial') open['n']!.set(false);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const swaps: (() => void)[] = [];
  if (vt) {
    Object.assign(document, {
      startViewTransition: (swap: () => void) => void swaps.push(swap),
    });
  }
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'start', component: page('START') },
          { path: 'login', component: page('LOGIN') },
          guarded('closed', 'CLOSED', 't', 'false'),
          guarded('closed-stay', 'CLOSED', 't', 'stay'),
          guarded('closed-noop', 'CLOSED', 't', 'noop'),
          ...(target === 'pair-top'
            ? [guarded('m', 'OTHERSECRET', 'm', `${base}/n`)]
            : []),
          ...under(depth),
        ) as never,
      ),
      ...(vt ? [provideCraftViewTransitionsEnabled(true)] : []),
    ] as never,
  });
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    // Until nothing starts any more, within a bound.
    for (let turn = 0, quiet = 0; turn < 200 && quiet < 6; turn++) {
      const before = starts.length;
      await sleep();
      swaps.splice(0).forEach((swap) => swap());
      await rendered.flush();
      quiet = starts.length === before && !swaps.length ? quiet + 1 : 0;
    }
  };
  const starts: string[] = [];
  router.events?.subscribe((event) => {
    if (event.type === 'NavigationStart') starts.push(event.url);
  });
  const answers: string[] = [];
  const go = async (path: string) => {
    const index = answers.push(`${path}=NEVER`) - 1;
    void router.navigateByUrl(path).then(
      (value) => {
        answers[index] = answers[index]!.endsWith('NEVER')
          ? `${path}=${value}`
          : `${answers[index]} TWICE`;
      },
      () => (answers[index] = `${path}=rejected`),
    );
    await settle();
  };
  const shot = (label: string) => {
    const text = rendered.element.textContent;
    return `${label}[${router.url} "${text}"]`;
  };
  await settle();
  if (mode === 'live') {
    await go(`${base}/n`);
    open['n']!.set(false);
    await settle();
  } else if (mode === 'asked') {
    open['n']!.set(false);
    await go(`${base}/n`);
  }
  end = () => {
    Reflect.deleteProperty(document, 'startViewTransition');
    rendered.destroy();
    vi.restoreAllMocks();
  };
  return {
    open,
    go,
    answers,
    errors: error,
    looped: () => loop,
    screen: () => [router.url, rendered.element.textContent],
  };
}

let end: (() => void) | undefined;
afterEach(() => {
  end?.();
  end = undefined;
});

const levels = [
  ['a child outlet', 1, 'L '],
  ['a grandchild outlet', 2, 'L L '],
] as const;
const transitions = [
  ['', false],
  [', with view transitions', true],
] as const;

describe.each(transitions)('a redirection refused in turn%s', (_, vt) => {
  describe.each(levels)('from %s', (_level, depth, layouts) => {
    const base = depth === 1 ? '/s' : '/s/s';

    it.each(['closed', 'closed-stay', 'sibling'] as const)(
      'goes back to the page admitted before (%s)',
      async (target) => {
        const to = target === 'sibling' ? `${base}/closed` : `/${target}`;
        for (const mode of ['live', 'asked'] as const) {
          const app = await mount(depth, target, mode, vt);

          expect(app.looped()).toBe(false);
          expect(app.screen()).toEqual(['/start', 'START']);
          if (mode === 'asked') {
            expect(app.answers).toEqual([`${base}/n=false`]);
          }
          app.open['t']!.set(true);
          await app.go(to);
          expect(app.screen()).toEqual([
            to,
            target === 'sibling' ? `${layouts}CLOSED` : 'CLOSED',
          ]);
          end!();
        }
      },
    );

    it('goes back to the sibling admitted before', async () => {
      const app = await mount(depth, 'closed', 'none', vt);
      await app.go(`${base}/p`);
      app.open['n']!.set(false);

      await app.go(`${base}/n`);

      expect(app.looped()).toBe(false);
      expect(app.screen()).toEqual([`${base}/p`, `${layouts}PLAIN`]);
    });

    it('stops two pages of different outlets sending to each other', async () => {
      const app = await mount(depth, 'pair-top', 'asked', vt);

      expect(app.looped()).toBe(false);
      expect(app.screen()[1]).not.toContain('SECRET');
      expect(app.errors).toHaveBeenCalledTimes(1);
      expect(app.answers).toEqual([`${base}/n=false`]);
    });
  });

  it.each([
    ['at the top', 0],
    ['in a child outlet', 1],
    ['in a grandchild outlet', 2],
  ] as const)(
    'empties the outlet when the first address loaded is the refused one, %s',
    async (_level, depth) => {
      for (const target of ['closed', 'closed-stay'] as const) {
        const app = await mount(depth, target, 'initial', vt);

        expect(app.looped()).toBe(false);
        expect(app.screen()).toEqual([`/${target}`, '']);
        app.open['t']!.set(true);
        await app.go(`/${target}`);
        expect(app.screen()).toEqual([`/${target}`, 'CLOSED']);
        end!();
      }
    },
  );
});
