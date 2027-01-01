// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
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

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => (open = resolve));
  function* wait() {
    yield* craftUntilSettled(
      (function* () {
        return promise;
      })(),
    );
  }
  return { open: () => open(), wait };
}

let count = 0;
function compile(...routes: object[]) {
  const name = `stale${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

const Other = craftComponent('StaleOther', () => p('OTHER'));
const Page = craftComponent('StalePage', () => p('PAGE'));
const Child = craftComponent('StaleChild', () => p('CHILD'));
const Parent = craftComponent('StaleParent', () =>
  div([p('PARENT '), CraftRouterOutlet({})]),
);
const Middle = craftComponent('StaleMiddle', () =>
  div([p('MIDDLE '), CraftRouterOutlet({})]),
);

const refusals = {
  'a guard answering false': (
    wait: () => Generator<unknown, void, unknown>,
  ) => ({
    canActivate: function* () {
      yield* wait();
      return false;
    },
  }),
  'a guard that redirects': (
    wait: () => Generator<unknown, void, unknown>,
  ) => ({
    canActivate: function* () {
      yield* wait();
      return craftException({ _tag: 'Denied' as const });
    },
    handleExceptions: {
      Denied: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/other');
      }),
    },
  }),
};

describe.each(Object.entries(refusals))(
  'a late refusal of %s in an outlet whose page is left',
  (_, refusal) => {
    it.each([1, 2])('changes nothing, %i outlet(s) down', async (depth) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const child = gate();
      const next = gate();
      const leaf = compile({
        path: 'child',
        component: Child,
        ...refusal(child.wait),
      });
      const children =
        depth === 1
          ? leaf
          : compile({ path: 'm', component: Middle, children: leaf });
      window.history.replaceState(null, '', '/other');
      const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
        providers: [
          provideCraftRouter(
            compile(
              { path: 'other', component: Other },
              { path: 'n', component: Parent, children },
              {
                path: 'p',
                component: Page,
                canActivate: function* () {
                  yield* next.wait();
                  return true;
                },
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
        for (let turn = 0; turn < 3; turn++) {
          await sleep();
          await rendered.flush();
        }
      };
      await settle();
      void router.navigateByUrl(depth === 1 ? '/n/child' : '/n/m/child');
      await settle();

      let answer: boolean | undefined;
      void router.navigateByUrl('/p').then((value) => (answer = value));
      await settle();
      child.open();
      await settle();

      expect([router.url, answer]).toEqual(['/p', undefined]);

      next.open();
      await settle();

      expect([router.url, answer, rendered.element.textContent]).toEqual([
        '/p',
        true,
        'PAGE',
      ]);
    });
  },
);
