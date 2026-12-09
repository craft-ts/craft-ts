import { expect, test, type Page } from '@playwright/test';

// Every upstream effect waits a random 0–1.5 s; a send waits twice.
test.use({ actionTimeout: 10_000 });
expect.configure({ timeout: 10_000 });

const messageInput = (page: Page) =>
  page.getByRole('textbox', { name: 'Message' });
const sendButton = (page: Page) =>
  page.getByRole('button', { name: /^(Envoyer|Envoi…)$/ });
const messages = (page: Page) => page.locator('[data-message]');
const loginButton = (page: Page) =>
  page.getByRole('button', {
    name: 'Se connecter avec un utilisateur au hasard',
  });

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function waitForHistory(page: Page) {
  await expect(page.getByText('Chargement de l’historique…')).toHaveCount(0);
}

test('sends, persists and restores the session and the history', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Chat', level: 1 }),
  ).toBeVisible();
  await waitForHistory(page);
  await expect(page.getByTestId('message-count')).toHaveText('0 message');

  await loginButton(page).click();
  const userName = page.getByTestId('user-name');
  await expect(userName).not.toBeEmpty();
  const name = await userName.innerText();

  // Enter submits, like upstream `messageEnterPressed`.
  await messageInput(page).fill('Bonjour');
  await messageInput(page).press('Enter');
  await expect(sendButton(page)).toBeDisabled();
  await expect(sendButton(page)).toHaveText('Envoi…');
  await expect(messageInput(page)).toHaveAttribute('readonly', '');
  await expect(messages(page)).toHaveCount(1);
  await expect(messageInput(page)).toHaveValue('');
  await expect(sendButton(page)).toHaveText('Envoyer');

  // The button submits too (`messageSendClicked`).
  await messageInput(page).fill('Deuxième message');
  await sendButton(page).click();
  await expect(messages(page)).toHaveCount(2);
  await expect(messages(page).nth(1)).toContainText('Deuxième message');
  await expect(messages(page).first()).toContainText(`De : ${name}`);
  await expect(
    messages(page).first().locator('[data-messageMine="mine"]'),
  ).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath('two-messages.jpg'),
    type: 'jpeg',
    quality: 70,
    fullPage: true,
  });

  // Both live in localStorage: a reload loads them back after the latency.
  await page.reload();
  await waitForHistory(page);
  await expect(messages(page)).toHaveCount(2);
  await expect(page.getByTestId('user-name')).toHaveText(name);
  expect(errors).toEqual([]);
});

test('keeps the text when the storage refuses the write', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  await page.goto('/#/chat');
  await waitForHistory(page);
  await loginButton(page).click();
  await messageInput(page).fill('Premier');
  await messageInput(page).press('Enter');
  await expect(messages(page)).toHaveCount(1);

  await page
    .getByRole('checkbox', { name: /Simuler un stockage plein/ })
    .check();
  await messageInput(page).fill('Perdu ?');
  await messageInput(page).press('Enter');
  await expect(sendButton(page)).toHaveText('Envoi…');
  const alerts = page.getByRole('alert');
  await expect(
    alerts.filter({ hasText: 'Message non enregistré' }),
  ).toBeVisible();
  await expect(messageInput(page)).toHaveValue('Perdu ?');
  await expect(messages(page)).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath('storage-full.jpg'),
    type: 'jpeg',
    quality: 70,
    fullPage: true,
  });

  // Delete is refused too, after its latency.
  await page
    .getByRole('button', { name: 'Supprimer le message « Premier »' })
    .click();
  await expect(alerts.filter({ hasText: 'Suppression refusée' })).toBeVisible();
  await expect(messages(page)).toHaveCount(1);

  // Same text, storage back: it goes through and the field clears.
  await page
    .getByRole('checkbox', { name: /Simuler un stockage plein/ })
    .uncheck();
  await messageInput(page).press('Enter');
  await expect(messages(page)).toHaveCount(2);
  await expect(messageInput(page)).toHaveValue('');
  // A successful send clears its own failure; the refused delete stays
  // reported until the next delete.
  await expect(
    alerts.filter({ hasText: 'Message non enregistré' }),
  ).toHaveCount(0);
  await expect(alerts.filter({ hasText: 'Suppression refusée' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('deletes with every delete button locked, then logs out', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/#/chat');
  await waitForHistory(page);
  await loginButton(page).click();
  for (const text of ['Un', 'Deux']) {
    await messageInput(page).fill(text);
    await messageInput(page).press('Enter');
    await expect(messages(page).last()).toContainText(text);
  }

  await page
    .getByRole('button', { name: 'Supprimer le message « Un »' })
    .click();
  // `disabled={messageDeleting}` on every row while one delete runs.
  const deleteDeux = page.getByRole('button', {
    name: 'Supprimer le message « Deux »',
  });
  await expect(deleteDeux).toBeDisabled();
  await expect(deleteDeux).toHaveText('Suppression…');
  await expect(messages(page)).toHaveCount(1);
  await expect(deleteDeux).toBeEnabled();

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(loginButton(page)).toBeVisible();
  // Logged out, messages stay and can still be deleted, as upstream.
  await expect(messages(page)).toHaveCount(1);
  await page.reload();
  await waitForHistory(page);
  await expect(messages(page)).toHaveCount(1);
  await expect(loginButton(page)).toBeVisible();
  expect(errors).toEqual([]);
});
