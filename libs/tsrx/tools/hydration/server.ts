// oxlint-disable @nx/enforce-module-boundaries
import { renderCraft } from '@craft-ts/component';
import { config, isPageName } from './app';

export async function render(name: string): Promise<string> {
  if (!isPageName(name)) throw new Error('Page inconnue');
  const rendered = await renderCraft({
    config: config(name),
    url: '/',
    // Le transfert est fermé par défaut : sans lui le navigateur repart du
    // chargement, et l'on mesurerait cet écart au lieu de l'hydratation.
    securityPolicy: { transfer: { mode: 'legacy' } },
  });
  return rendered.html;
}
