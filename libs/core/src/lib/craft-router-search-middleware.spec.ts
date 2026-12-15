// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { craftRoute, craftRoutes } from './craft-routes';
import { applyCraftSearchMiddleware } from './craft-route-meta';

class Page {}

describe('applyCraftSearchMiddleware', () => {
  const current = { theme: 'dark', debug: '1', page: '1' };

  it('retains the named params the link does not set', () => {
    expect(
      applyCraftSearchMiddleware([{ retain: ['theme'] }], current, { q: 'a' }),
    ).toEqual({ q: 'a', theme: 'dark' });
  });

  it('never overrides a param the link sets, and retains all with `true`', () => {
    expect(
      applyCraftSearchMiddleware([{ retain: true }], current, { theme: 'light' }),
    ).toEqual({ theme: 'light', debug: '1', page: '1' });
  });

  it('strips by name, or by default value', () => {
    expect(
      applyCraftSearchMiddleware([{ strip: ['debug'] }], {}, { debug: '1', q: 'a' }),
    ).toEqual({ q: 'a' });
    expect(
      applyCraftSearchMiddleware([{ strip: { page: 1 } }], {}, { page: '1', q: 'a' }),
    ).toEqual({ q: 'a' });
    expect(
      applyCraftSearchMiddleware([{ strip: { page: 1 } }], {}, { page: '2' }),
    ).toEqual({ page: '2' });
  });
});

describe('route search middleware (F-24)', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/list?theme=dark&debug=1');
  });

  const { searchMwRoutes } = craftRoutes('searchMw', [
    craftRoute('list', { component: Page } as never),
    craftRoute('items', {
      component: Page,
      retainSearchParams: ['theme'],
      stripSearchParams: { page: 1 },
    } as never),
  ]);

  const url = (input: Record<string, unknown>) => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(searchMwRoutes.toRoutes())],
    });
    return CraftTestBed.runInCraftContext(() => {
      const router = craftUse(CraftRouter());
      return router.serializeUrl(router.createUrlTree(input as never));
    });
  };

  it('leaves a route without middleware untouched', () => {
    expect(url({ to: 'list', queryParams: { q: 'a' } })).toBe('/list?q=a');
  });

  it('retains theme from the current URL and strips the default page', () => {
    expect(url({ to: 'items', queryParams: { page: '1', q: 'a' } })).toBe(
      '/items?q=a&theme=dark',
    );
  });

  it('keeps a non-default page and an explicit theme', () => {
    expect(
      url({ to: 'items', queryParams: { page: '2', theme: 'light' } }),
    ).toBe('/items?page=2&theme=light');
  });
});
