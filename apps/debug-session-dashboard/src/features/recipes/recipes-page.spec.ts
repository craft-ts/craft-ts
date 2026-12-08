import { expect, it } from 'vitest';
import { openDashboard } from '../../../test/dashboard-page';

it('lists the recipes, then opens one with its steps and its session', async () => {
  const { element, shown, click } = await openDashboard('/recipes');
  await click('recipe-card', 'Reprendre le panier avant la commande');
  // Each step reads in business words; its JSON stays one click away.
  await shown('recipe-steps', 'Figer un point de reprise à cet état');
  const [raw] = await shown('recipe-step-raw');
  expect(raw?.textContent).toContain('"type": "checkpoint"');
  await shown('recipe-source-session');
  // The replay's own status has nothing to say about a recipe.
  expect(element.textContent).not.toContain('Importe une session');
});
