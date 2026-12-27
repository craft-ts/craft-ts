import { renderCraft } from '@craft-ts/component';
import { CASES, isCaseName } from './cases';

export async function renderCase(name: string): Promise<string | undefined> {
  if (!isCaseName(name)) return undefined;
  const { html } = await renderCraft({ config: CASES[name]() });
  return html;
}
