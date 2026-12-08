import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VISUAL_APP_VIEWPORTS,
  defineHappyPathHttpMocks,
  defineVisualAppConfig,
  matchHappyPathHttpRequest,
  visualAppHappyPaths,
} from './visual-app.ts';

describe('visual application happy paths', () => {
  const mocks = defineHappyPathHttpMocks('home.happy-path.ts', {
    'GET /api/users': { response: [{ id: '42' }] },
  });

  it('creates the four default captures', () => {
    const config = defineVisualAppConfig({
      pages: [
        {
          id: 'home',
          route: '',
          url: '/',
          component: 'component:src/app/home-page.ts:HomePage',
          scenarios: [
            {
              id: 'happy-path',
              label: 'Happy path',
              category: 'happy-path',
              mocks,
              steps: [
                {
                  action: 'capture',
                  id: 'page',
                  expect: [{ kind: 'url', url: '/' }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(config.viewports).toEqual(DEFAULT_VISUAL_APP_VIEWPORTS);
    expect(visualAppHappyPaths(config).map((scenario) => scenario.id)).toEqual([
      'app--home--happy%2Dpath--page--mobile',
      'app--home--happy%2Dpath--page--tablet',
      'app--home--happy%2Dpath--page--desktop',
      'app--home--happy%2Dpath--page--wide',
    ]);
  });

  it('normalizes and matches successful HTTP datasets', () => {
    expect(
      matchHappyPathHttpRequest(mocks, {
        method: 'get',
        url: 'https://example.test/api/users',
      }),
    ).toMatchObject({
      endpoint: 'GET /api/users',
      mode: 'mock',
      response: { kind: 'success', body: [{ id: '42' }] },
    });

    const dynamicMocks = defineHappyPathHttpMocks('user.happy-path.ts', {
      'GET /api/users/*': { response: { id: '42' } },
    });
    expect(
      matchHappyPathHttpRequest(dynamicMocks, {
        method: 'GET',
        url: '/api/users/42',
      })?.endpoint,
    ).toBe('GET /api/users/*');
  });
});
