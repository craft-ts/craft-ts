import { expect, test, type Page, type Route } from '@playwright/test';

const API = 'https://api.github.com/**';
const AVATARS = 'https://avatars.githubusercontent.com/**';
const PAGE_SIZE = 10;

/** A 1×1 PNG: avatars never leave the test. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const avatar = (login: string) =>
  `https://avatars.githubusercontent.com/${login}`;
const stub = (login: string) => ({ login, avatar_url: avatar(login) });
const profile = (login: string, name: string) => ({ ...stub(login), name });
const repo = (owner: string, name: string, description: string) => ({
  full_name: `${owner}/${name}`,
  name,
  description,
  owner: stub(owner),
});
const library = (count: number, offset = 0) =>
  Array.from({ length: count }, (_, index) =>
    repo('org', `lib-${offset + index}`, `Library ${offset + index}`),
  );

/** What the fake GitHub knows; anything else is a 404. */
const SERVER: Readonly<Record<string, unknown>> = {
  'users/gaearon': profile('gaearon', 'Dan Abramov'),
  'users/gaearon/starred?page=1': [
    repo('facebook', 'react', 'The library for web and native user interfaces'),
    ...library(PAGE_SIZE - 1),
  ],
  'users/gaearon/starred?page=2': library(4, PAGE_SIZE),
  'repos/facebook/react/contributors?page=1': [
    stub('acdlite'),
    stub('sebmarkbage'),
    ...Array.from({ length: PAGE_SIZE - 2 }, (_, index) =>
      stub(`dev-${index}`),
    ),
  ],
  'users/acdlite': profile('acdlite', 'Andrew Clark'),
  'users/acdlite/starred?page=1': [
    repo('acdlite', 'recompose', 'A React utility belt'),
  ],
};

async function fakeGithub(page: Page, seen: string[]) {
  await page.route(AVATARS, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }),
  );
  await page.route(API, (route: Route) => {
    const url = new URL(route.request().url());
    const path = `${url.pathname.slice(1)}${url.search ? `?page=${url.searchParams.get('page')}` : ''}`;
    seen.push(path);
    const body = SERVER[path];
    return route.fulfill({
      status: body === undefined ? 404 : 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(body ?? { message: 'Not Found' }),
    });
  });
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

const field = (page: Page) => page.getByLabel('User or repo');
const rows = (page: Page) => page.getByTestId('row');
const journal = (page: Page) => page.getByTestId('journal').locator('li');

async function go(page: Page, target: string) {
  await field(page).fill(target);
  await page.getByRole('button', { name: 'Go!' }).click();
}

test('a user page fetches the profile and the first page of starred repos, side by side', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  const seen: string[] = [];
  await fakeGithub(page, seen);
  await page.goto('/#/');
  await expect(page.getByTestId('headline')).toHaveText(
    'Type a username or repo full name above.',
  );

  await go(page, 'gaearon');
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await expect(page.getByTestId('profile')).toContainText('(Dan Abramov)');
  expect([...seen].sort()).toEqual([
    'users/gaearon',
    'users/gaearon/starred?page=1',
  ]);
  await expect(page).toHaveURL(/target=gaearon/);
  await expect(page.getByTestId('cache-tally')).toHaveText(
    '2 request(s) · 3 user(s) and 10 repo(s) cached',
  );
  await page.screenshot({
    path: testInfo.outputPath('user-page.png'),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test('the cache decides: a listed repo and a complete user cost nothing, a stub costs a profile', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  const seen: string[] = [];
  await fakeGithub(page, seen);
  await page.goto('/#/');
  await go(page, 'gaearon');
  await expect(rows(page)).toHaveCount(PAGE_SIZE);

  // The repo came with the starred list: only its contributors are fetched.
  seen.length = 0;
  await page.getByRole('button', { name: 'react', exact: true }).click();
  await expect(page.getByTestId('profile')).toContainText(
    'The library for web and native user interfaces',
  );
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  expect(seen).toEqual(['repos/facebook/react/contributors?page=1']);

  // A contributor is a stub (login, avatar): its profile is fetched.
  seen.length = 0;
  await page.getByRole('button', { name: 'acdlite', exact: true }).click();
  await expect(page.getByTestId('profile')).toContainText('(Andrew Clark)');
  await expect(rows(page)).toHaveCount(1);
  expect([...seen].sort()).toEqual([
    'users/acdlite',
    'users/acdlite/starred?page=1',
  ]);

  // Back to a complete user: nothing is fetched.
  seen.length = 0;
  await go(page, 'gaearon');
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await expect(page.getByTestId('cache-note')).toHaveText(
    'The page and its list are in the cache: nothing to fetch.',
  );
  expect(seen).toEqual([]);
  await expect(journal(page)).toHaveCount(5);
  await page.screenshot({
    path: testInfo.outputPath('cache-hit.png'),
    fullPage: true,
  });
  expect(errors.filter((error) => !error.includes('404'))).toEqual([]);
});

test('Load More adds the next page; a refusal shows the banner until it is dismissed', async ({
  page,
}, testInfo) => {
  const seen: string[] = [];
  await fakeGithub(page, seen);
  await page.goto('/#/');
  await go(page, 'gaearon');
  await expect(rows(page)).toHaveCount(PAGE_SIZE);

  await page.getByRole('button', { name: 'Load More' }).click();
  await expect(rows(page)).toHaveCount(PAGE_SIZE + 4);
  expect(seen.at(-1)).toBe('users/gaearon/starred?page=2');
  await expect(page.getByRole('button', { name: 'Load More' })).toHaveCount(0);

  await go(page, 'ghost');
  await expect(page.getByTestId('error')).toContainText('Not Found');
  await expect(page.getByTestId('headline')).toHaveText(
    'Couldn’t load ghost’s profile: Not Found',
  );
  await expect(page.getByTestId('list')).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('refusal.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByTestId('error')).toHaveCount(0);
});
