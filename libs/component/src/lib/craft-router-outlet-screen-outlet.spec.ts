// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftRouteTarget,
  craftSleep,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCraftComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { runInCraftContext } from './host-runtime';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

// The waiting and error screens of a route stand in for its page: an outlet they
// hold has no child route to show, since the route itself is not admitted.
const Shell = craftComponent('ScreenOutletShell', () =>
  div([p('parent|'), CraftRouterOutlet({})]),
);
const Screen = craftComponent('ScreenOutletScreen', () =>
  div([p('screen|'), CraftRouterOutlet({})]),
);
const Leaf = craftComponent('ScreenOutletLeaf', () => p('child'));
const Home = craftComponent('ScreenOutletHome', () => p('home'));

describe('an outlet inside the waiting or error screen of a route', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/home');
  });
  afterEach(() => vi.useRealTimers());

  async function enter(denied: boolean) {
    const childGuard = vi.fn();
    const { screenOutletKidRoutes } = craftRoutes('screenOutletKid', [
      craftRoute('child', {
        ...loadCraftComponent(async () => Leaf),
        canActivate: function* () {
          childGuard();
          return true;
        },
      }),
    ]);
    const { screenOutletRoutes } = craftRoutes('screenOutlet', [
      craftRoute(
        'parent',
        {
          ...loadCraftComponent(async () => Shell),
          canActivate: function* () {
            yield* craftSleep(5000);
            return denied ? craftException({ _tag: 'DENIED' }) : true;
          },
          pendingComponent: craftRouteTarget(Screen),
          children: screenOutletKidRoutes.toRoutes(),
        } as never,
        (denied
          ? {
              DENIED: craftExceptionHandler(function* ({ renderComponent }) {
                return renderComponent(craftRouteTarget(Screen));
              }),
            }
          : {}) as never,
      ),
    ]);
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter([
        { path: 'home', component: Home as never },
        ...(screenOutletRoutes.toRoutes() as never[]),
      ]) as never,
    });
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    await rendered.flush();
    const navigation = router.navigateByUrl('/parent/child');
    const at = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await rendered.flush();
      return rendered.element.textContent;
    };
    return { rendered, navigation, childGuard, at };
  }

  it('waits for the parent before showing and guarding the child', async () => {
    const { rendered, navigation, childGuard, at } = await enter(false);

    expect(await at(2000)).toBe('screen|');
    expect(childGuard).not.toHaveBeenCalled();
    expect(await at(4000)).toBe('parent|child');
    expect(childGuard).toHaveBeenCalled();

    await navigation;
    rendered.destroy();
  });

  it('shows no child of a parent that refused', async () => {
    const { rendered, navigation, childGuard, at } = await enter(true);

    expect(await at(2000)).toBe('screen|');
    expect(await at(5000)).toBe('screen|');
    expect(childGuard).not.toHaveBeenCalled();

    await navigation;
    rendered.destroy();
  });
});
