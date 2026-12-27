import { expect, test } from '@playwright/test';
import './demo-route-http-registry';
// E2E type tests intentionally exercise the library source before packaging.
// oxlint-disable-next-line @nx/enforce-module-boundaries
import {
  matchMockHttpRequestForRoute,
  mockHttpRequestForRoute,
} from '../../../libs/core/src/lib/mock-http-request-for-route';

test('matchMockHttpRequestForRoute should expose ignore and unusedOrThrow decisions in Playwright', async ({
  page,
  baseURL,
}) => {
  const routeHttpMock = mockHttpRequestForRoute(
    'DemoApp',
    'craft/lazy-layout/:teamId/users/:userId',
    {
      'GET users': 'unusedOrThrow',
    },
  );

  const decisions: Array<
    ReturnType<typeof matchMockHttpRequestForRoute<typeof routeHttpMock>>
  > = [];

  await page.route('**/users', async (route) => {
    const decision = matchMockHttpRequestForRoute(
      routeHttpMock,
      {
        method: route.request().method(),
        url: route.request().url(),
      },
      {
        ignoreUnregisteredRequests: true,
      },
    );

    decisions.push(decision);

    if (decision.kind === 'ignore') {
      await route.continue();
      return;
    }

    if (decision.kind === 'unusedOrThrow') {
      await route.abort('failed');
      return;
    }

    throw new Error('No endpoint of this route is mocked in this test.');
  });

  await page.goto('/');

  await page.evaluate(async () => {
    // This test intentionally exercises the browser's raw request so the route
    // interceptor can prove that it matches the request.
    await fetch('/users').catch(() => undefined);
  });

  expect(decisions).toHaveLength(1);
  expect(decisions[0]).toEqual({
    kind: 'unusedOrThrow',
    message: `Route HTTP request "GET ${new URL('/users', baseURL)}" matched endpoint "GET users" for app "DemoApp" route "craft/lazy-layout/:teamId/users/:userId", but that endpoint is marked as unusedOrThrow.`,
  });
});
