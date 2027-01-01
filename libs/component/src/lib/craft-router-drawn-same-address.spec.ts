// @vitest-environment jsdom
import {
  CraftRouter,
  craftRoutes,
  craftUntilSettled,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const sleep = () => new Promise((resolve) => setTimeout(resolve, 15));

let count = 0;
function compile(...routes: object[]) {
  const name = `same${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}

const withKey = (url: string, key: string) => {
  const parsed = new URL(url, 'http://craft');
  parsed.searchParams.set(key, '1');
  return `${parsed.pathname}${parsed.search}`;
};

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

const Other = craftComponent('SameOther', () => p('OTHER'));

describe.each([
  ['at a navigation', false, false],
  ['at the first load', true, false],
  ['at a navigation, behind a guard', false, true],
  ['at the first load, behind a guard', true, true],
])(
  'components that write their query key at every drawing, %s',
  (_, load, guard) => {
    /** `/w`, whose `size` components write `address` at every drawing. */
    async function visit(
      size: number,
      address: (url: string, index: number) => string,
    ) {
      const errors = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      let drawn = 0;
      const kids = Array.from({ length: size }, (_, index) =>
        craftComponent(`SameKid${count++}`, function* () {
          const router = yield* CraftRouter();
          drawn++;
          const { url } = router;
          void router.navigateByUrl(address(url, index));
          return p('k');
        }),
      );
      const W = craftComponent(`SamePage${count++}`, () =>
        div(kids.map((kid) => kid({}))),
      );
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
      if (!load) void router.navigateByUrl('/w');
      for (let turn = 0; turn < 6; turn++) {
        await sleep();
        await rendered.flush();
      }

      return {
        url: () => router.url,
        view: () => rendered.element.textContent,
        errors: () => errors.mock.calls.map((call) => String(call)),
        drawn: () => drawn,
        kids: kids.length,
      };
    }

    it.each([2, 5, 25])('%i of them end at one address', async (size) => {
      const app = await visit(size, (url, index) => withKey(url, `k${index}`));

      const query = new URL(app.url(), 'http://craft').searchParams;
      expect([...query.keys()].sort()).toEqual(
        Array.from({ length: size }, (_, index) => `k${index}`).sort(),
      );
      expect(app.view()).toBe('k'.repeat(size));
      // Far under the 100 runs of an effect the kernel calls a cycle.
      expect(app.drawn()).toBeLessThan(size * 20);
      expect(app.errors()).toEqual([]);
    });

    it.each([2, 5])(
      '%i of them that contradict each other are stopped by the bound',
      async (size) => {
        const app = await visit(size, (_, index) => `/w?s=${index}`);

        // At the first load nothing draws them again, so nothing loops.
        const loops = !(load && !guard);
        expect(app.errors()).toHaveLength(loops ? 1 : 0);
        if (loops) expect(app.errors()[0]).toContain('while being drawn');
        expect(app.url()).toMatch(/^\/w\?s=\d$/);
        expect(app.view()).toBe('k'.repeat(size));
      },
    );
  },
);
