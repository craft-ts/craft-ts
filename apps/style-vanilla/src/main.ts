// The whole stylesheet, emitted at build time by `craftStyle()` from every
// `*.style.ts` in the app. Nothing is computed in the browser.
import 'virtual:craft-style.css';
import { createBadge } from './badge.ts';

const app = document.querySelector('#app');
app?.append(
  createBadge(document, 'Ready'),
  createBadge(document, 'Failed', 'danger'),
);
