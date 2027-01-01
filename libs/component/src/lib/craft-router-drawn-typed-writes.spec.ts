// @vitest-environment jsdom
import {
  craftExpose,
  CraftRouter,
  craftRoutes,
  craftUntilSettled,
  provideCraftRouter,
  queryParams,
  type QueryParamsNavigationOptions,
} from '@craft-ts/core';
import { ɵcraftDraw, ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const sleep = () => new Promise((resolve) => setTimeout(resolve, 15));

let count = 0;
function compile(...routes: object[]) {
  const name = `typed${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}

const filters = () =>
  queryParams(
    `typedWrites${count++}`,
    {
      state: {
        t: {
          fallbackValue: '',
          codec: {
            decode: (value: string | string[]) => String(value),
            encode: (value: unknown) => String(value),
          },
        },
      },
    },
    function* ({ patch }) {
      yield* craftExpose('patch', patch);
    },
  );

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

const Other = craftComponent('TypedOther', () => p('OTHER'));

/** `/w`, whose page reads its typed state and writes `next(value)` at each drawing. */
async function visit(
  next: (value: string) => string,
  { load, guard }: { load: boolean; guard: boolean },
) {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  // Stops the test instead of freezing it if nothing bounds the writes.
  const limit = 300;
  let calls = 0;
  const W = craftComponent(`TypedPage${count++}`, function* () {
    const params = yield* filters();
    const value = (yield* params()).t;
    if (calls < limit) {
      calls++;
      yield* params.patch({ t: next(value) });
    }
    return p('W');
  });
  window.history.replaceState(null, '', load ? '/w' : '/other');
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'other', component: Other },
          {
            path: 'w',
            component: W,
            ...(guard
              ? {
                  canActivate: function* () {
                    yield* craftUntilSettled(
                      (function* () {
                        return Promise.resolve();
                      })(),
                    );
                    return true;
                  },
                }
              : {}),
          },
        ) as never,
      ),
    ] as never,
  });
  destroy = () => rendered.destroy();
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) {
      await sleep();
      await rendered.flush();
    }
  };
  if (!load) void router.navigateByUrl('/w');
  await settle();
  return {
    calls: () => calls,
    errors: () => errors.mock.calls.map((call) => String(call)),
    url: () => router.url,
    view: () => rendered.element.textContent,
  };
}

describe.each([
  ['at a navigation', false, false],
  ['at the first load', true, false],
  ['at a navigation, behind a guard', false, true],
  ['at the first load, behind a guard', true, true],
])('typed query params written by a drawing, %s', (_, load, guard) => {
  it('stop by themselves when the value stays the same', async () => {
    const app = await visit(() => 'on', { load, guard });

    expect(app.calls()).toBeLessThan(10);
    expect([app.url(), app.view()]).toEqual(['/w?t=on', 'W']);
    expect(app.errors()).toEqual([]);
  });

  it('are stopped and reported once when the value never settles', async () => {
    let turn = 0;
    const app = await visit(() => `v${++turn}`, { load, guard });

    expect(app.calls()).toBeLessThan(50);
    expect(app.errors()).toHaveLength(1);
    expect(app.errors()[0]).toContain('while being drawn');
    expect(app.url()).toMatch(/^\/w\?t=v\d+$/);
    expect(app.view()).toBe('W');
  });
});

const word = {
  decode: (value: string | string[]) => String(value),
  encode: (value: unknown) => String(value),
};

const keyed = (key: string, extra: object = {}) => {
  const name = `typedKey${count++}`;
  return () =>
    queryParams(
      name,
      { state: { [key]: { fallbackValue: '', codec: word } }, ...extra },
      function* ({ patch }) {
        yield* craftExpose('patch', patch);
      },
    );
};

const debounce = (timeMs: number) => ({
  limitUrlUpdates: { method: 'debounce' as const, timeMs },
});

async function open(page: unknown) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  window.history.replaceState(null, '', '/other');
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'other', component: Other },
          { path: 'w', component: page },
        ) as never,
      ),
    ] as never,
  });
  destroy = () => rendered.destroy();
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const answers: Record<string, boolean> = {};
  const go = (url: string) =>
    void router.navigateByUrl(url).then(
      (value) => (answers[url] = value),
      () => (answers[url] = false),
    );
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) {
      await sleep();
      await rendered.flush();
    }
  };
  await settle();
  return { rendered, router, answers, go, settle };
}

describe('the wait of a typed write made by a drawing', () => {
  const uncaught = process.listeners('uncaughtException');
  beforeEach(() => {
    // The failures these pages raise are the point: they are not the test's.
    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', () => undefined);
  });
  afterEach(() => {
    process.removeAllListeners('uncaughtException');
    for (const listener of uncaught) process.on('uncaughtException', listener);
  });

  /** Whatever was raised, the next navigation is still answered. */
  async function leaves(page: unknown) {
    const app = await open(page);
    app.go('/w');
    await app.settle();
    app.go('/other');
    await app.settle();
    return [app.answers['/w'], app.answers['/other']];
  }

  it.each([
    ['at once', {}],
    ['after a debounce', debounce(20)],
  ])('is given back when the history refuses it, %s', async (_, extra) => {
    const params = keyed('t', extra);
    const W = craftComponent(`TypedRefused${count++}`, function* () {
      const ref = yield* params();
      yield* ref.patch({ t: 'on' });
      return p('W');
    });
    const original = window.history.replaceState.bind(window.history);
    vi.spyOn(window.history, 'replaceState').mockImplementation(
      (data, unused, url) => {
        if (String(url).includes('t=on')) throw new Error('history quota');
        original(data, unused, url);
      },
    );

    expect(await leaves(W)).toEqual([true, true]);
  });

  it.each([
    ['at once', {}],
    ['after a debounce', debounce(20)],
  ])(
    'is given back when the page throws as it is drawn again, %s',
    async (_, extra) => {
      const params = keyed('t', extra);
      const W = craftComponent(`TypedThrows${count++}`, function* () {
        const ref = yield* params();
        if ((yield* ref()).t === 'on') throw new Error('drawn again');
        yield* ref.patch({ t: 'on' });
        return p('W');
      });

      expect(await leaves(W)).toEqual([true, true]);
    },
  );

  it('is given back when another reader of the address throws', async () => {
    const params = keyed('t');
    const Reader = craftComponent(`TypedReader${count++}`, function* () {
      const router = yield* CraftRouter();
      if (router.url.includes('t=on')) throw new Error('reader');
      return p('reader');
    });
    const Writer = craftComponent(`TypedWriter${count++}`, function* () {
      const ref = yield* params();
      yield* ref.patch({ t: 'on' });
      return p('writer');
    });
    const W = craftComponent(`TypedBoth${count++}`, () =>
      div([Writer({}), Reader({})]),
    );

    expect(await leaves(W)).toEqual([true, true]);
  });

  it('is given back when setting the state throws', async () => {
    const params = keyed('t');
    let write: (() => unknown) | undefined;
    const W = craftComponent(`TypedSet${count++}`, function* () {
      const ref = yield* params();
      write = () => ref.patch({ t: 'boom' }).next();
      return p(function* () {
        if ((yield* ref()).t === 'boom') throw new Error('state refused');
        return 'W';
      });
    });
    const app = await open(W);
    app.go('/w');
    await app.settle();

    expect(() => ɵcraftDraw(() => write!())).toThrow('state refused');
    app.go('/other');
    await app.settle();

    expect(app.answers['/other']).toBe(true);
  });

  it('does not last as long as a debounce', async () => {
    const params = keyed('t', debounce(2000));
    const W = craftComponent(`TypedSlow${count++}`, function* () {
      const ref = yield* params();
      yield* ref.patch({ t: 'on' });
      return p('W');
    });
    const app = await open(W);

    app.go('/w');
    await app.settle();

    expect(app.answers['/w']).toBe(true);
  });

  it('takes one write for each of 25 components with a key of its own', async () => {
    const kids = Array.from({ length: 25 }, (_, index) => {
      const params = keyed(`k${index}`);
      return craftComponent(`TypedOwn${count++}`, function* () {
        const ref = yield* params();
        yield* ref.patch({ [`k${index}`]: '1' });
        return p('k');
      });
    });
    const W = craftComponent(`TypedMany${count++}`, () =>
      div(kids.map((kid) => kid({}))),
    );
    const app = await open(W);

    app.go('/w');
    await app.settle();

    expect(
      [...new URL(app.router.url, 'http://craft').searchParams.keys()].length,
    ).toBe(25);
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe('two drawings that write the same value in their own way', () => {
  const ways: Record<string, QueryParamsNavigationOptions> = {
    plain: {},
    skip: { skipLocationChange: true },
    preserve: { queryParamsHandling: 'preserve' },
    whole: { queryParamsHandling: '' },
  };

  /** What the address bar shows once both have drawn. */
  async function bar(first: string, second: string, every: boolean) {
    const params = keyed('t');
    const kids = [first, second].map((way) =>
      craftComponent(`TypedWay${count++}`, function* () {
        const ref = yield* params();
        const value = (yield* ref())['t'];
        if (every || value === '') {
          yield* ref.patch({ t: 'x' }, ways[way]);
        }
        return p('k');
      }),
    );
    const W = craftComponent(`TypedWays${count++}`, () =>
      div(kids.map((kid) => kid({}))),
    );
    const app = await open(W);

    app.go('/w?o=1');
    await app.settle();

    expect(app.answers['/w?o=1']).toBe(true);
    return window.location.pathname + window.location.search;
  }

  describe.each([
    ['once', false],
    ['at every drawing', true],
  ])('%s', (_, every) => {
    it.each([
      ['skip', 'plain', '/w?o=1&t=x'],
      ['plain', 'skip', '/w?o=1&t=x'],
      ['preserve', 'plain', '/w?o=1&t=x'],
      ['plain', 'preserve', '/w?o=1&t=x'],
      ['whole', 'plain', '/w?t=x'],
      ['plain', 'whole', '/w?t=x'],
    ])('writes both, %s then %s', async (first, second, address) => {
      expect(await bar(first, second, every)).toBe(address);
      expect(console.error).not.toHaveBeenCalled();
    });
  });

  it('is stopped when the way changes at each drawing', async () => {
    const params = keyed('t');
    // Stops the test instead of freezing it if nothing bounds the writes.
    let calls = 0;
    const W = craftComponent(`TypedTurns${count++}`, function* () {
      const ref = yield* params();
      yield* ref();
      if (calls < 300) {
        calls++;
        yield* ref.patch(
          { t: 'x' },
          {
            queryParamsHandling: 'preserve',
            preserveFragment: calls % 2 === 0,
          },
        );
      }
      return p('W');
    });
    const app = await open(W);

    app.go('/w');
    await app.settle();

    expect(calls).toBeLessThan(50);
    expect(app.answers['/w']).toBe(true);
    expect(console.error).toHaveBeenCalledOnce();
    expect(String(vi.mocked(console.error).mock.calls[0])).toContain(
      'while being drawn',
    );
  });

  it('takes one write for each of 25 keys written in their own ways', async () => {
    const kids = Array.from({ length: 25 }, (_, index) => {
      const params = keyed(`k${index}`);
      return craftComponent(`TypedMixed${count++}`, function* () {
        const ref = yield* params();
        yield* ref.patch(
          { [`k${index}`]: '1' },
          index % 2 ? { history: 'push' } : {},
        );
        return p('k');
      });
    });
    const W = craftComponent(`TypedMixedMany${count++}`, () =>
      div(kids.map((kid) => kid({}))),
    );
    const app = await open(W);

    app.go('/w');
    await app.settle();

    expect(
      [...new URL(app.router.url, 'http://craft').searchParams.keys()].length,
    ).toBe(25);
    expect(console.error).not.toHaveBeenCalled();
  });
});
