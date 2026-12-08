// @vitest-environment jsdom
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { emitStyles, findProjectStyleModules } from '@craft-ts/style/vite';
import { badge } from './badge.style.ts';
import { createBadge } from './badge.ts';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('a plain DOM component styled by @craft-ts/style', () => {
  it('carries classes the emitted CSS defines, and its variant attribute', async () => {
    const { css } = await emitStyles(await findProjectStyleModules(appRoot));

    const element = createBadge(document, 'Failed', 'danger');
    document.body.append(element);

    expect(element.className).toBe(badge.root);
    expect(element.dataset['tone']).toBe('danger');
    expect(element.firstElementChild?.className).toBe(badge.dot);
    expect(element.textContent).toBe('Failed');
    for (const atom of [
      ...element.className.split(' '),
      ...badge.dot.split(' '),
    ]) {
      expect(css).toContain(`.${atom}`);
    }
  });
});
