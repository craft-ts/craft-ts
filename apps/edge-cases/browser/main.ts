import { hydrateCraft } from '@craft-ts/component';
import { CASES, isCaseName } from './cases';

declare global {
  interface Window {
    /** The test decides when: it acts on the server page first. */
    hydrate: () => number;
  }
}

window.hydrate = () => {
  const name = document.body.dataset['case'] ?? '';
  if (!isCaseName(name)) throw new Error(`Unknown case "${name}".`);
  return hydrateCraft({ config: CASES[name]() }).mismatches.length;
};
