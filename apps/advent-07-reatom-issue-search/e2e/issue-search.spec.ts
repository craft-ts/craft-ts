import { expect, test, type Page, type Route } from '@playwright/test';

const SEARCH = 'https://api.github.com/search/issues**';

const issue = (number: number, title: string) => ({
  id: number * 10,
  number,
  title,
  body: `Body of ${title}`,
  state: 'open',
  html_url: `https://github.com/reatom/reatom/issues/${number}`,
  user: { login: 'alice', id: 1, avatar_url: '', html_url: '' },
  labels: [{ id: 1, name: 'bug', color: 'd73a4a' }],
  comments: 3,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T10:00:00Z',
  repository_url: 'https://api.github.com/repos/reatom/reatom',
});

function answer(route: Route, query: string, total = 2) {
  return route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({
      total_count: total,
      incomplete_results: false,
      items: [issue(1, `${query} — first`), issue(2, `${query} — second`)],
    }),
  });
}

const qOf = (route: Route) =>
  new URL(route.request().url()).searchParams.get('q') ?? '';

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

const searchBox = (page: Page) => page.getByLabel('Search', { exact: true });
const cards = (page: Page) => page.getByTestId('issue-card');
const journal = (page: Page) => page.getByTestId('journal').locator('li');

test('typing fast sends one request: the earlier runs die in the pause', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  const sent: string[] = [];
  await page.route(SEARCH, (route) => {
    sent.push(qOf(route));
    return answer(route, qOf(route).split(' ')[0] ?? '');
  });
  await page.goto('/#/search');
  await expect(
    page.getByRole('heading', { name: 'GitHub Issues Search', level: 1 }),
  ).toBeVisible();
  await expect(page.getByTestId('empty-query')).toBeVisible();

  await searchBox(page).pressSequentially('reatom', { delay: 40 });
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByTestId('found')).toHaveText(
    'Found 2 issues for "reatom"',
  );
  expect(sent).toEqual(['reatom state:open']);
  await expect(journal(page).first()).toHaveAttribute(
    'data-outcome',
    'resolved',
  );
  await expect(
    page.locator('[data-testid="journal"] [data-outcome="cancelledInPause"]'),
  ).toHaveCount(5);
  // The filters are in the URL.
  await expect(page).toHaveURL(/query=reatom/);
  await page.screenshot({
    path: testInfo.outputPath('debounced.png'),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test('a filter change aborts the request in flight; its answer never shows', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  const failed: string[] = [];
  page.on('requestfailed', (request) => {
    if (request.url().startsWith('https://api.github.com/')) {
      failed.push(new URL(request.url()).searchParams.get('q') ?? '');
    }
  });
  let releaseSlow: () => void = () => undefined;
  const slowSeen = new Promise<void>((seen) => {
    void page.route(SEARCH, async (route) => {
      if (qOf(route) === 'react state:open') {
        // The slow server: holds the first search until the test lets go.
        seen();
        await new Promise<void>((release) => (releaseSlow = release));
        await answer(route, 'react (stale)').catch(() => undefined);
        return;
      }
      await answer(route, qOf(route).split(' ')[0] ?? '');
    });
  });
  await page.goto('/#/search');
  await searchBox(page).fill('react');
  await slowSeen;
  await expect(journal(page).first()).toHaveAttribute(
    'data-outcome',
    'running',
  );
  await expect(page.getByTestId('loading')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('in-flight.png'),
    fullPage: true,
  });

  await page.getByLabel('Closed').check();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).first()).toContainText('react — first');
  expect(failed).toEqual(['react state:open']);
  releaseSlow();
  await expect(journal(page).nth(1)).toHaveAttribute(
    'data-outcome',
    'abortedInFlight',
  );
  await expect(page.getByTestId('journal-tally')).toContainText(
    '1 annulée(s) en vol',
  );
  await expect(page.getByText('react (stale)')).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('aborted.png'),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test('errors, the issue page and Back keep the search', async ({ page }) => {
  const sent: string[] = [];
  await page.route(SEARCH, (route) => {
    sent.push(qOf(route));
    if (qOf(route).startsWith('limit ')) {
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ message: 'API rate limit exceeded' }),
      });
    }
    return answer(route, qOf(route).split(' ')[0] ?? '', 25);
  });
  await page.goto('/#/search');
  await searchBox(page).fill('limit');
  await expect(page.getByTestId('error')).toHaveText(
    'Error: API rate limit exceeded',
  );

  await searchBox(page).fill('leak');
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByTestId('range')).toHaveText(
    'Showing 1-10 of 25 results',
  );
  await page.getByRole('button', { name: 'leak — second' }).click();
  await expect(page.getByTestId('issue-detail')).toContainText(
    'Issue #2 · reatom/reatom',
  );
  await expect(page).toHaveURL(/issue=2/);
  await page.getByRole('button', { name: '‹ Back to Search' }).click();
  await expect(cards(page)).toHaveCount(2);
  expect(sent).toEqual(['limit state:open', 'leak state:open']);
});
