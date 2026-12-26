import { expect, test, type Page } from '@playwright/test';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const PHOTO = 'Photo (PNG ou JPEG, 200 Ko au plus)';

async function fill(page: Page, name: string, photo?: Buffer) {
  await page.getByLabel('Nom').fill(name);
  if (photo) {
    await page.getByLabel(PHOTO).setInputFiles({
      name: 'chat.png',
      mimeType: 'image/png',
      buffer: photo,
    });
  }
  await page.getByRole('button', { name: 'Ajouter' }).click();
}

const posts = (page: Page) => {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(request.url());
  });
  return sent;
};

test.describe('sans JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('envoie la photo, suit le 303 et ne renvoie rien au rechargement', async ({
    page,
  }) => {
    const sent = posts(page);
    const loaded = await page.goto('/form-without-js');
    expect(loaded?.headers()['cache-control']).toBe('private, no-store');
    const [cookie] = await page.context().cookies();
    expect(cookie).toMatchObject({
      name: '__Host-craft-form',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    });

    const answered = page.waitForResponse(
      (response) => response.request().method() === 'POST',
    );
    await fill(page, 'Minette', PNG);

    expect((await answered).status()).toBe(303);
    await expect(page).toHaveURL('/form-without-js?envoye=1');
    await expect(page.getByTestId('animal-result')).toHaveText(
      'Votre animal est ajouté.',
    );
    await page.reload();
    expect(sent).toHaveLength(1);
  });

  test('répond 422 en gardant le texte saisi, puis accepte la correction', async ({
    page,
  }) => {
    await page.goto('/form-without-js');
    const answered = page.waitForResponse(
      (response) => response.request().method() === 'POST',
    );
    await fill(page, '"<b>', Buffer.from('<script>'));

    const response = await answered;
    expect(response.status()).toBe(422);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    await expect(page.getByLabel('Nom')).toHaveValue('"<b>');
    await expect(page.getByLabel(PHOTO)).toHaveValue('');
    await expect(page.getByTestId('animal-error')).toContainText(
      'Ce fichier n’est pas une image.',
    );

    // The page rendered again holds a token of its own.
    await fill(page, 'Minette', PNG);
    await expect(page).toHaveURL('/form-without-js?envoye=1');
  });

  test('refuse un nom trop court et une photo absente', async ({ page }) => {
    await page.goto('/form-without-js');
    await fill(page, 'M', PNG);
    await expect(page.getByTestId('animal-error')).toContainText(
      'Le nom doit faire de 2 à 60 caractères.',
    );
    await fill(page, 'Minette');
    await expect(page.getByTestId('animal-error')).toContainText(
      'Choisissez une image',
    );
    await expect(page.getByLabel('Nom')).toHaveValue('Minette');
  });
});

test.describe('avec JavaScript', () => {
  test('envoie par la fonction serveur, sans quitter la page', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/form-without-js');
    await page.waitForLoadState('networkidle');
    const sent = posts(page);

    await fill(page, 'Minette', PNG);

    await expect(page.getByTestId('animal-result')).toHaveText(
      'Minette est ajouté.',
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('/__server-functions');
    await expect(page).toHaveURL('/form-without-js');
    expect(errors).toEqual([]);
  });

  test('hydrate une réponse 422 à l’adresse de la page', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // The post leaves before the application started: scripts held back.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/src/main.ts*', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/form-without-js', { waitUntil: 'commit' });
    await fill(page, 'M', PNG);
    release();
    await page.waitForLoadState('networkidle');

    // The address put back is the page's, not the one a success goes to.
    await expect(page).toHaveURL('/form-without-js');
    await expect(page.getByTestId('animal-error')).toContainText(
      'Le nom doit faire de 2 à 60 caractères.',
    );
    await expect(page.getByText('Votre animal est ajouté.')).toHaveCount(0);
    await expect(page.getByLabel('Nom')).toHaveValue('M');
    expect(errors).toEqual([]);

    await fill(page, 'Minette', PNG);
    await expect(page.getByTestId('animal-result')).toHaveText(
      'Minette est ajouté.',
    );
  });
});
