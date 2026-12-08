import { badge } from './badge.style.ts';

export type BadgeTone = 'neutral' | 'danger';

/**
 * A plain DOM component: no framework, no renderer. The sheet hands back class
 * strings; the element carries them and the state attribute the sheet's axis
 * reads.
 */
export function createBadge(
  document: Document,
  label: string,
  tone: BadgeTone = 'neutral',
): HTMLElement {
  const root = document.createElement('span');
  root.className = badge.root;
  root.dataset['tone'] = tone;
  const dot = document.createElement('span');
  dot.className = badge.dot;
  root.append(dot, label);
  return root;
}
