// @vitest-environment jsdom
import { CraftRouter, craftRoutes, provideCraftRouter } from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, ifNode, p } from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const sleep = () => new Promise((resolve) => setTimeout(resolve, 15));

let count = 0;
function compile(...routes: object[]) {
  const name = `follow${count++}`;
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

const Other = craftComponent('FollowOther', () => p('OTHER'));

async function visit(page: unknown, address: string, load: boolean) {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  window.history.replaceState(null, '', load ? address : '/other');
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
  if (!load) void router.navigateByUrl(address);
  for (let turn = 0; turn < 6; turn++) {
    await sleep();
    await rendered.flush();
  }
  return {
    url: () => router.url,
    view: () => rendered.element.textContent,
    errors: () => errors.mock.calls.map((call) => String(call)),
  };
}

describe.each([
  ['at a navigation', false],
  ['at the first load', true],
])('a page that moves its own query while drawn, %s', (_, load) => {
  it('shows what the address says', async () => {
    const Kid = craftComponent(`FollowKid${count++}`, function* () {
      const router = yield* CraftRouter();
      const { url } = router;
      if (!url.includes('n=')) void router.navigateByUrl('/w?n=1');
      return p(url.includes('n=1') ? 'n1' : 'n0');
    });
    const W = craftComponent(`FollowPage${count++}`, () => div([Kid({})]));
    const app = await visit(W, '/w', load);

    expect([app.url(), app.view()]).toEqual(['/w?n=1', 'n1']);
    expect(app.errors()).toEqual([]);
  });

  it('hides the block the address no longer asks for', async () => {
    let sent = 0;
    const A = craftComponent(`FollowA${count++}`, function* () {
      const router = yield* CraftRouter();
      // Stops the test instead of looping if nothing stops the page.
      if (sent++ < 300) void router.navigateByUrl('/w?s=2');
      return p('A');
    });
    const B = craftComponent(`FollowB${count++}`, () => p('B'));
    const W = craftComponent(`FollowBlocks${count++}`, function* () {
      const router = yield* CraftRouter();
      return div([
        ifNode(
          'one',
          function* () {
            return router.url.includes('s=1');
          },
          () => A({}),
        ),
        ifNode(
          'two',
          function* () {
            return router.url.includes('s=2');
          },
          () => B({}),
        ),
      ]);
    });
    const app = await visit(W, '/w?s=1', load);

    expect([app.url(), app.view()]).toEqual(['/w?s=2', 'B']);
    expect(sent).toBeLessThan(5);
    expect(app.errors()).toEqual([]);
  });
});
