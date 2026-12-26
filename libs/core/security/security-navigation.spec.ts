// @vitest-environment jsdom
/**
 * Attacks through an address, taken from the public test suites of other
 * routers. Each title names its source.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  createBrowserHistory,
  matchCraftRoutes,
  parseSearchParams,
  parseUrl,
} from '../src/lib/host/craft-router-runtime';

afterEach(() => window.history.replaceState(null, '', '/'));

describe('an address anyone can write', () => {
  it.each([
    ['?x=%', { x: '%' }],
    ['?%E0%A4%A=1&ok=2', { '%E0%A4%A': '1', ok: '2' }],
    ['?x=%zz&y=%20', { x: '%zz', y: ' ' }],
  ])(
    'a malformed %% leaves the page working: %s — vue-router encoding.spec, react-router « malformed URI »',
    (search, expected) => {
      expect(parseSearchParams(search)).toEqual(expected);
      expect(
        matchCraftRoutes([{ path: 'page' }], parseUrl(`/page${search}`))?.route
          .path,
      ).toBe('page');
    },
  );

  it('a `__proto__` parameter stays a parameter — tanstack-router qss, qs', () => {
    const params = parseSearchParams('?__proto__=a&__proto__=b&constructor=c');

    expect(Object.getPrototypeOf(params)).toBe(Object.prototype);
    expect(Object.keys(params)).toEqual(['__proto__', 'constructor']);
    expect(({} as Record<string, unknown>)['a']).toBeUndefined();
  });

  it.each(['//admin', '/admin/', '///admin//'])(
    '%s reaches the guarded route, not an unguarded one — next.js middleware bypass',
    (path) => {
      const routes = [{ path: 'admin' }, { path: '**' }];
      expect(matchCraftRoutes(routes, parseUrl(path))?.route.path).toBe(
        'admin',
      );
    },
  );

  it.each([
    '//evil.test/x',
    '/\\evil.test/x',
    '/\t/evil.test/x',
    'https://evil.test',
  ])(
    'a navigation to %j never leaves the site — react-router « open redirect »',
    (target) => {
      const history = createBrowserHistory(window);

      expect(() => history.push(target, null)).toThrow();
      expect(() => history.replace(target, null)).toThrow();
      expect(window.location.origin).toBe('http://localhost:3000');
      expect(window.location.pathname).toBe('/');
      history.dispose();
    },
  );
});
