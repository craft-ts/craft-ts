// oxlint-disable @nx/enforce-module-boundaries
import 'virtual:craft-style.css';
import { hydrateCraft } from '@craft-ts/component';
import { config, isPageName } from './app';

const host = document.querySelector<HTMLElement>('craft-root');
const name = document.body.dataset['page'] ?? '';
if (!host || !isPageName(name)) throw new Error('Page inconnue');
// Ce que le serveur a écrit : chacun de ces nœuds doit rester dans la page.
const served = [...host.querySelectorAll('*')];
const app = hydrateCraft({
  config: config(name),
  host,
});

Object.assign(window, {
  hydration: () => ({
    served: served.length,
    kept: served.filter((node) => node.isConnected).length,
    mismatches: app.mismatches.map((mismatch) => mismatch.message),
  }),
});
