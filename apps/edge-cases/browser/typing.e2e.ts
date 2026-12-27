import { expect, type Locator } from '@playwright/test';
import { hydrate, openCase, test } from './open';

/** Replaces the text of a field, one real key at a time. */
async function type(field: Locator, text: string) {
  await field.press('ControlOrMeta+a');
  await field.pressSequentially(text);
}

// Each goes through texts a number field cannot read yet: `1.`, `-`, `1e`.
for (const [text, value] of [
  ['1.05', 1.05],
  ['-5', -5],
  ['1e3', 1000],
] as const) {
  for (const [field, label] of [
    ['bound', 'a bound number field'],
    ['field', 'a field of CraftFieldDirective'],
  ] as const) {
    test(`${label} keeps ${text} as typed`, async ({ page }) => {
      await openCase(page, 'numbers');
      expect(await hydrate(page)).toBe(0);
      // The witness says what this browser makes of the keys.
      await type(page.locator('#free'), text);
      await expect(page.locator('#free')).toHaveValue(text);

      await type(page.locator(`#${field}`), text);

      await expect(page.locator(`#${field}`)).toHaveValue(text);
      await expect
        .poll(async () =>
          Number(await page.locator(`#${field}-state`).textContent()),
        )
        .toBe(value);
    });
  }
}
