import { expect, test } from '@playwright/test';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

test.beforeEach(async ({ page }) => {
  await page.goto('/upload');
  // Attendre l'hydratation : avant elle, le formulaire ne fait rien.
  await page.waitForLoadState('networkidle');
});

test('envoie une image en multipart et affiche le nom choisi par le serveur', async ({
  page,
}) => {
  await page.getByLabel('Légende').fill('Mon chat');
  await page.getByLabel('Image (PNG ou JPEG, 200 Ko au plus)').setInputFiles({
    name: '../../etc/passwd.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  const sent = page.waitForRequest('**/__server-functions*');
  await page.getByRole('button', { name: 'Envoyer' }).click();

  expect((await sent).headers()['content-type']).toContain(
    'multipart/form-data; boundary=',
  );
  const result = page.getByTestId('upload-result');
  await expect(result).toContainText('10 octets reçus pour « Mon chat »');
  await expect(result).toContainText(/Enregistré sous [0-9a-f-]{36}\.png/);
  await expect(result).not.toContainText('passwd');
});

test('refuse un fichier dont les premiers octets ne sont pas ceux d’une image', async ({
  page,
}) => {
  await page.getByLabel('Image (PNG ou JPEG, 200 Ko au plus)').setInputFiles({
    name: 'faux.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<script>'),
  });
  await page.getByRole('button', { name: 'Envoyer' }).click();

  await expect(page.getByTestId('upload-error')).toContainText(
    'Ce fichier n’est pas une image',
  );
});

test('refuse un fichier trop gros', async ({ page }) => {
  await page.getByLabel('Image (PNG ou JPEG, 200 Ko au plus)').setInputFiles({
    name: 'gros.png',
    mimeType: 'image/png',
    buffer: Buffer.concat([PNG, Buffer.alloc(300_000)]),
  });
  await page.getByRole('button', { name: 'Envoyer' }).click();

  await expect(page.getByTestId('upload-error')).toContainText(
    'L’envoi a été refusé',
  );
});
