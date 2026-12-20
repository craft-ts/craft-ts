import { expect, test, type Page } from '@playwright/test';
import { expectStableLayout } from '@craft-ts/dev-tools/layout-proof';

test('CSS animates the quote without rewriting its DOM on each frame', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/loading-lab');
  const panel = page.getByTestId('quote-lab');
  await panel.getByRole('button', { name: '1 800 ms' }).click();
  await expect(panel.getByTestId('quote-bar')).toBeVisible();
  const measurement = await panel.evaluate(async (root) => {
    const effects = root
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === 'quoteSweep',
      );
    const started = effects.map((effect) => effect.currentTime);
    let writes = 0;
    const observer = new MutationObserver((changes) => {
      writes += changes.length;
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    // Sample a stable part of the request, after the indicator is mounted.
    await new Promise((resolve) => setTimeout(resolve, 500));
    observer.disconnect();
    return {
      moving: effects.filter(
        (effect, index) => effect.currentTime !== started[index],
      ).length,
      writes,
    };
  });
  expect(measurement).toEqual({ moving: 2, writes: 0 });
  await expect(panel.getByTestId('quote-bar')).toHaveCount(0);
  await expect(panel.getByText('5,60 €', { exact: true })).toHaveCount(3);
  await expect
    .poll(() =>
      panel.evaluate((root) => root.getAnimations({ subtree: true }).length),
    )
    .toBe(0);
});

test('reduced motion retains the previous price and a static status', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/loading-lab');
  const panel = page.getByTestId('quote-lab');
  await panel.getByRole('button', { name: '80 ms', exact: true }).click();
  await expect(panel.getByText('4,80 €', { exact: true })).toHaveCount(3);
  await panel.getByRole('button', { name: '1 800 ms' }).click();
  await expect(panel.getByTestId('quote-bar')).toBeVisible();
  await expect(panel.getByText('Mise à jour du tarif…')).toBeVisible();
  await expect(panel.getByText('4,80 €', { exact: true })).toHaveCount(2);
  await expect
    .poll(() =>
      panel.evaluate(
        (root) =>
          root
            .getAnimations({ subtree: true })
            .filter(
              (animation) =>
                animation.effect?.getTiming().iterations === Infinity,
            ).length,
      ),
    )
    .toBe(0);
  await expect(panel.getByText('5,60 €', { exact: true })).toHaveCount(3);
});

// Layout proofs: each loading feedback of the lab is measured while it shows
// (`expectStableLayout`), and the architecture suite owes one per feedback.
/** The lab once every first load is over: what each test starts measuring from. */
async function openSettledLab(page: Page): Promise<void> {
  await page.goto('/loading-lab');
  await expect(page.getByText('148 commandes')).toBeVisible();
  await expect(page.getByText('Chargement des ventes…')).toBeHidden();
  await expect(page.getByText('Chargement du journal…')).toBeHidden();
  await expect(page.getByText('Chargement des commandes…')).toBeHidden();
  await expect(page.getByText('Estimation…')).toBeHidden();
}

const proofs = test.describe('layout stays put while loading', () => {
  test('first load of the dashboard, the report, the orders and the journal', async ({
    page,
  }) => {
    await page.goto('/content-projection');
    await page.getByTestId('nav-toggle').click();
    await expect(page.getByTestId('nav-panel')).toBeVisible();
    await expectStableLayout(
      page,
      async () => {
        // Client-side: the page document, and the probe in it, stay.
        await page
          .getByTestId('nav-panel')
          .getByRole('link', { name: 'Loading Lab' })
          .click();
        await expect(page.getByText('Chargement des ventes…')).toBeVisible();
        await expect(page.getByText('Chargement du journal…')).toBeVisible();
        await expect(page.getByText('Chargement des commandes…')).toBeVisible();
        await expect(page.getByText('10 656 €')).toBeVisible();
        await expect(page.getByText('148 commandes')).toBeVisible();
        await expect(page.getByText('Chargement du journal…')).toBeHidden();
        await expect(page.getByText('Chargement des commandes…')).toBeHidden();
      },
      {
        shows: [
          'layout-stable:loadingLab.dailySales+dailyVolume#loading',
          'layout-stable:loadingLab.packingEstimate#loading',
          'layout-stable:loadingFeed.activityFeed#loading',
          'layout-stable:loadingOrders.recentOrders#loading',
        ],
      },
    );
  });

  test('the sales activity bar does not move the page', async ({ page }) => {
    await openSettledLab(page);
    await expectStableLayout(
      page,
      async () => {
        await page
          .getByRole('button', { name: 'Actualiser les chiffres' })
          .click();
        await expect(page.getByText('Actualisation des ventes…')).toBeVisible();
        await expect(page.getByText('Actualisation des ventes…')).toBeHidden();
      },
      {
        shows: ['layout-stable:loadingLab.dailySales+dailyVolume#reloading'],
      },
    );
  });

  test('the delivery quote, loading then reloading', async ({ page }) => {
    await openSettledLab(page);
    const panel = page.getByTestId('quote-lab');
    await expectStableLayout(
      page,
      async () => {
        await panel.getByRole('button', { name: '1 800 ms' }).click();
        await expect(page.getByText('Calcul du tarif…')).toBeVisible();
        await expect(page.getByText('Calcul du tarif…')).toBeHidden();
        await panel.getByRole('button', { name: '1 800 ms' }).click();
        await expect(page.getByText('Mise à jour du tarif…')).toBeVisible();
        await expect(page.getByText('Mise à jour du tarif…')).toBeHidden();
      },
      {
        shows: [
          'layout-stable:loadingTiming.deliveryQuote#loading',
          'layout-stable:loadingTiming.deliveryQuote#reloading',
        ],
      },
    );
  });

  test('the order list refreshing', async ({ page }) => {
    await openSettledLab(page);
    await expectStableLayout(
      page,
      async () => {
        await page
          .getByRole('button', { name: 'Actualiser', exact: true })
          .click();
        await expect(page.getByText('Actualisation…')).toBeVisible();
        await expect(page.getByText('Actualisation…')).toBeHidden();
      },
      { shows: ['layout-stable:loadingOrders.recentOrders#reloading'] },
    );
  });

  // The dispatch cell reserves the height of its two lines (asyncSlot.reserved):
  // the button and its feedback take the same room.
  test('one order being sent', async ({ page }) => {
    await openSettledLab(page);
    await expectStableLayout(
      page,
      async () => {
        await page
          .getByRole('button', { name: 'Expédier la commande 4820' })
          .click();
        await expect(page.getByText('Expédition en cours…')).toBeVisible();
        await expect(page.getByText('Expédition en cours…')).toBeHidden();
      },
      { shows: ['layout-stable:dispatchReceipt.dispatchOrder#loading'] },
    );
  });

  test('the daily report, computed twice', async ({ page }) => {
    await openSettledLab(page);
    const compute = page.getByRole('button', { name: 'Calculer le bilan' });
    await expectStableLayout(
      page,
      async () => {
        await compute.click();
        await expect(page.getByText('Calcul du bilan…')).toBeVisible();
        await expect(page.getByText('Calcul du bilan…')).toBeHidden();
        await compute.click();
        await expect(page.getByText('Nouveau calcul…')).toBeVisible();
        await expect(page.getByText('Nouveau calcul…')).toBeHidden();
      },
      {
        shows: [
          'layout-stable:loadingReport.dailyReport#loading',
          'layout-stable:loadingReport.dailyReport#reloading',
        ],
      },
    );
  });

  // The progress line reserves its room (asyncSlot.reserved): the hint, the
  // progress and the CSV details that follow them do not move the card.
  test('the order export while it runs', async ({ page }) => {
    await openSettledLab(page);
    const progress = page.getByRole('progressbar', {
      name: 'Commandes exportées',
    });
    await expectStableLayout(
      page,
      async () => {
        await page.getByRole('button', { name: 'Préparer le CSV' }).click();
        await expect(progress).toBeVisible();
        await expect(progress).toBeHidden({ timeout: 15_000 });
      },
      { shows: ['layout-stable:loadingExport.orderExport#loading'] },
    );
  });

  test('the journal loading older operations', async ({ page }) => {
    await openSettledLab(page);
    await expectStableLayout(
      page,
      async () => {
        await page
          .getByRole('button', { name: 'Afficher les opérations précédentes' })
          .click();
        await expect(
          page.getByText('Chargement des opérations précédentes…'),
        ).toBeVisible();
        await expect(
          page.getByText('Chargement des opérations précédentes…'),
        ).toBeHidden();
      },
      { shows: ['layout-stable:loadingFeed.activityFeed#reloading'] },
    );
  });
});
void proofs;
