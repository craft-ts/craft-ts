// @vitest-environment jsdom
// The root configuration runs this spec without the direct setup file, so it
// installs the second engine itself.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { markYieldableValue } from '@craft-ts/core';
import { heading } from '../../a11y';
import { craftComponent } from '../../component';
import { signal } from '../../host-runtime';
import { div, p, span } from '../../hyperscript';
import { renderCraftComponent } from '../../testing';
import { ifNode } from '../../if-node';
import { mountNode } from '../interpreter/rendered-children';
import {
  countDirectMounts,
  directMountNode,
  observeDirectMounts,
  type DirectMountCounts,
} from './direct-mount-node';
import { installDirectEngine } from './install';

const count = signal(1);
const visible = signal(true);
const condition = markYieldableValue(() => visible(), 'visible');
// Defined once: component names must be unique.
const Child = craftComponent('directChild', () => span('enfant'));
const Page = craftComponent('directPage', () =>
  div([
    'texte fixe',
    () => count(),
    heading('Titre'),
    Child(),
    ifNode(condition, () => p('branche')),
  ]),
);

/** Both engines together: later tasks move kinds from one to the other. */
function mounts(
  counts: DirectMountCounts,
  kind: keyof DirectMountCounts['direct'],
): number {
  return (counts.direct[kind] ?? 0) + (counts.delegated[kind] ?? 0);
}

describe('installDirectEngine', () => {
  beforeAll(installDirectEngine);

  afterEach(() => {
    observeDirectMounts(undefined);
    visible.set(true);
    document.body.replaceChildren();
  });

  it('replaces the dispatcher the rendered nodes read', () => {
    expect(mountNode).toBe(directMountNode);
  });

  it('renders through the current engine and counts what it delegates', async () => {
    const counts = countDirectMounts();
    const { element, destroy } = await renderCraftComponent(Page);

    expect(element.textContent).toBe('texte fixe1Titreenfantbranche');
    expect(element.querySelector('h1')?.textContent).toBe('Titre');
    expect(element.querySelector('span')?.textContent).toBe('enfant');
    expect(element.querySelector('p')?.textContent).toBe('branche');
    expect(counts.delegated.heading).toBe(1);
    expect(
      Object.values(counts.delegated).reduce((sum, value) => sum + value, 0),
    ).toBeGreaterThan(0);
    destroy();
  });

  it('is reached again by the children of a delegated node', async () => {
    const counts = countDirectMounts();
    const { destroy } = await renderCraftComponent(Page);

    expect(mounts(counts, 'element')).toBe(3);
    expect(mounts(counts, 'text')).toBe(4);
    expect(mounts(counts, 'reactive-text')).toBe(1);
    expect(mounts(counts, 'heading')).toBe(1);
    expect(mounts(counts, 'component')).toBe(1);
    expect(mounts(counts, 'if')).toBe(1);
    destroy();
  });

  it('also receives the mounts made after the first render', async () => {
    const counts = countDirectMounts();
    const { element, flush, destroy } = await renderCraftComponent(Page);
    const elements = mounts(counts, 'element');
    const texts = mounts(counts, 'text');

    visible.set(false);
    await flush();
    expect(element.querySelector('p')).toBeNull();
    visible.set(true);
    await flush();

    expect(element.querySelector('p')?.textContent).toBe('branche');
    expect(mounts(counts, 'element')).toBe(elements + 1);
    expect(mounts(counts, 'text')).toBe(texts + 1);
    destroy();
  });

  it('counts nothing once the observer is removed', async () => {
    const counts = countDirectMounts();
    observeDirectMounts(undefined);
    const { element, destroy } = await renderCraftComponent(Page);

    expect(element.textContent).toBe('texte fixe1Titreenfantbranche');
    expect(counts).toEqual({ direct: {}, delegated: {} });
    destroy();
  });

  it('fails the render when the observer throws', async () => {
    observeDirectMounts(() => {
      throw new Error('observed a direct mount');
    });

    await expect(renderCraftComponent(Page)).rejects.toThrow(
      'observed a direct mount',
    );
  });
});
