import { expect, test } from '@playwright/test';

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
