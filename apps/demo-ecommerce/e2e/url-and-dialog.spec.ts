import { test, craftSession, expect } from './fixtures';

test(
  'les filtres et la page du catalogue vivent dans l’URL',
  {
    annotation: craftSession({ id: 'shop.catalogue-url', capture: 'none' }),
  },
  async ({ page }) => {
    await page.goto('/catalogue');
    const search = page.getByRole('searchbox', {
      name: 'Rechercher un produit',
    });
    const pager = page.getByRole('navigation', {
      name: 'Pagination du catalogue',
    });
    await pager.getByRole('button', { name: 'Suivante' }).click();
    await expect(page).toHaveURL(/[?&]page=2/);

    await search.fill('croissant');
    await expect(page).toHaveURL(/q=croissant/);
    await expect(page).not.toHaveURL(/page=2/);

    await page.reload();
    await expect(search).toHaveValue('croissant');
  },
);

test(
  'l’éditeur de produit est modal, rend le focus et garde la saisie',
  {
    annotation: craftSession({ id: 'admin.product-dialog', capture: 'none' }),
  },
  async ({ page }) => {
    await page.goto('/admin');
    await page
      .getByRole('button', { name: /Se connecter en tant que Camille/ })
      .click();
    const create = page.getByRole('button', { name: 'Nouveau produit' });
    const editor = page.getByRole('dialog', { name: 'Éditeur de produit' });

    // Sans saisie, Échap abandonne et le focus revient au déclencheur.
    await create.click();
    await expect(editor).toBeVisible();
    expect(await editor.evaluate((node) => node.matches(':modal'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(create).toBeFocused();
    await expect(page.getByRole('button', { name: 'Reprendre' })).toHaveCount(
      0,
    );

    // Avec une saisie, Échap puis le voile la mettent de côté.
    await create.click();
    const name = editor.getByRole('textbox', { name: 'Nom' });
    await name.fill('Kouign-amann');
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(create).toBeFocused();
    await page.getByRole('button', { name: 'Reprendre' }).click();
    await expect(name).toHaveValue('Kouign-amann');
    await page.mouse.click(5, 5);
    await expect(editor).toHaveCount(0);
    await create.click();
    await expect(name).toHaveValue('Kouign-amann');

    // « Annuler » est une décision : la saisie est abandonnée.
    await editor.getByRole('button', { name: 'Annuler' }).click();
    await expect(editor).toHaveCount(0);
    await expect(create).toBeFocused();
    await create.click();
    await expect(name).toHaveValue('');
  },
);
