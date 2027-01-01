// @vitest-environment jsdom
import {
  craftExpose,
  craftRoutes,
  craftUntilSettled,
  provideCraftRouter,
  queryParams,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, p } from '../index';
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
