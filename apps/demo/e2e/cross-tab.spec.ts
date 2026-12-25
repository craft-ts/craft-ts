import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/** One server for every tab of the context; it records who read the list. */
async function serveAnimals(context: BrowserContext) {
  const animals = ['Heron'];
  const reads: { page: Page; user: string }[] = [];
  await context.route('**/cross-tab-api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'POST') {
      const name = url.searchParams.get('name') ?? '';
      animals.push(name);
      return route.fulfill({ json: { name } });
    }
    reads.push({
      page: request.frame().page(),
      user: url.searchParams.get('user') ?? '',
    });
    return route.fulfill({ json: animals });
  });
  return { readsOf: (tab: Page) => reads.filter(({ page }) => page === tab) };
}

async function openTab(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto('/e2e/cross-tab/index.html');
  return page;
}

// The page is served by the development server only.
// oxlint-disable-next-line playwright/no-skipped-test
test.skip(process.env['E2E_PRODUCTION'] === 'true', 'no scenario page');

test('a tab reads the list again when another tab writes', async ({
  context,
}) => {
  const server = await serveAnimals(context);
  const first = await openTab(context);
  const second = await openTab(context);
  for (const tab of [first, second]) {
    await tab.getByRole('button', { name: 'Sign in' }).click();
    await expect(tab.getByTestId('animals')).toHaveText('Heron');
  }

  await first.getByRole('button', { name: 'Add an otter' }).click();

  await expect(first.getByTestId('animals')).toHaveText('Heron, Otter');
  await expect(second.getByTestId('animals')).toHaveText('Heron, Otter');
  expect(server.readsOf(second)).toHaveLength(2);
});

test('a signed-out tab shows nothing of the other tab', async ({ context }) => {
  const server = await serveAnimals(context);
  const writer = await openTab(context);
  const signedOut = await openTab(context);
  const neverSignedIn = await openTab(context);
  // A signed-in tab: once it shows the write, the signal has been handled.
  const witness = await openTab(context);
  await witness.getByRole('button', { name: 'Sign in' }).click();
  await writer.getByRole('button', { name: 'Sign in' }).click();
  await signedOut.getByRole('button', { name: 'Sign in' }).click();
  await expect(signedOut.getByTestId('animals')).toHaveText('Heron');
  await signedOut.getByRole('button', { name: 'Sign out' }).click();
  await expect(signedOut.getByTestId('animals')).toHaveText('');

  await writer.getByRole('button', { name: 'Add an otter' }).click();
  await expect(writer.getByTestId('animals')).toHaveText('Heron, Otter');
  await expect(witness.getByTestId('animals')).toHaveText('Heron, Otter');

  for (const tab of [signedOut, neverSignedIn])
    await expect(tab.getByTestId('animals')).toHaveText('');
  expect(server.readsOf(signedOut)).toHaveLength(1);
  expect(server.readsOf(neverSignedIn)).toHaveLength(0);
});
