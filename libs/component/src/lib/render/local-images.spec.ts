// @vitest-environment jsdom
import { provideCraftSecurityPolicy } from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from '../component';
import { div, h, img } from '../hyperscript';
import type { CraftNodeChildren } from '../render/vnode';
import { safeLocalImageUrl, sanitizedHtml, safeResourceUrl } from '../security';
import { renderCraftComponent } from '../testing';

const BLOB = 'blob:http://localhost/5b0c8c6e-7d7e-4d55-9a43-3c1a2f0b9a10';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const allowed = provideCraftSecurityPolicy({ dom: { allowLocalImages: true } });
const closed = provideCraftSecurityPolicy({ dom: {} });

let nextName = 0;
function render(view: () => CraftNodeChildren, provider = allowed) {
  const component = craftComponent(`localImage${nextName++}`, () =>
    div([view()]),
  );
  return renderCraftComponent(component, { providers: [provider] });
}

describe('safeLocalImageUrl', () => {
  it('returns a local image URL and leaves an absent one absent', () => {
    expect(safeLocalImageUrl(BLOB)).toBe(BLOB);
    expect(safeLocalImageUrl(PNG)).toBe(PNG);
    expect(safeLocalImageUrl(undefined)).toBeUndefined();
    expect(safeLocalImageUrl(null)).toBeUndefined();
  });

  it.each([
    '',
    '/photo.png',
    'https://example.test/a.png',
    'javascript:alert(1)',
    ' ' + BLOB,
    'data:image/svg+xml;base64,PHN2Zy8+',
    'data:text/html;base64,PGI+',
  ])('refuses %j', (url) => {
    expect(() => safeLocalImageUrl(url)).toThrow('safeLocalImageUrl()');
  });

  it('does not replace the policy', async () => {
    const rendered = await render(
      () => img({ alt: '', src: safeLocalImageUrl(BLOB) }),
      closed,
    ).then(
      (view) => view.nativeElement.querySelector('img')?.getAttribute('src'),
      () => null,
    );
    expect(rendered ?? null).toBeNull();
  });
});

async function imageSrc(src: string, provider = allowed) {
  const rendered = await render(() => img({ alt: '', src }), provider);
  const value = rendered.nativeElement
    .querySelector('img')!
    .getAttribute('src');
  rendered.destroy();
  return value;
}

describe('dom.allowLocalImages', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it.each([
    BLOB,
    PNG,
    'data:image/jpeg;base64,/9j/4AAQ',
    'data:image/gif;base64,R0lGODlh',
    'data:image/webp;base64,UklGRg==',
    'data:image/avif;base64,AAAAHGZ0eXA=',
    'DATA:IMAGE/PNG;BASE64,iVBORw0KGgo=',
  ])('renders %s in img[src]', async (url) => {
    await expect(imageSrc(url)).resolves.toBe(url);
  });

  it.each([BLOB, PNG])('is closed by default: %s', async (url) => {
    await expect(imageSrc(url, closed)).rejects.toThrow(
      'CRAFT_DOM_URL_BLOCKED',
    );
  });

  it.each([
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/svg+xml,<svg onload="alert(1)"/>',
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/png,raw',
    'data:image/png;charset=utf-8;base64,iVBORw0KGgo=',
    'data:image/png;base64,iVBOR"onerror="alert(1)',
    'data:image/pngx;base64,iVBORw0KGgo=',
    'data:;base64,iVBORw0KGgo=',
    ` ${PNG}`,
    'da\tta:image/png;base64,iVBORw0KGgo=',
    'blob:',
    'filesystem:http://localhost/temporary/a.png',
    'javascript:alert(1)',
  ])('still refuses %j in img[src]', async (url) => {
    await expect(imageSrc(url)).rejects.toThrow('CRAFT_DOM_URL_BLOCKED');
  });

  it.each([
    ['iframe[src]', () => h('iframe', { src: PNG, title: 't' })],
    ['iframe[src] blob', () => h('iframe', { src: BLOB, title: 't' })],
    ['object[data]', () => h('object', { data: PNG })],
    ['embed[src]', () => h('embed', { src: PNG })],
    ['a[href]', () => h('a', { href: PNG }, 'x')],
    ['a[href] blob', () => h('a', { href: BLOB }, 'x')],
    ['use[href]', () => h('svg', [h('use', { href: PNG })])],
    ['use[xlink:href]', () => h('svg', [h('use', { 'xlink:href': BLOB })])],
    ['img[srcset]', () => img({ alt: '', srcset: `${BLOB} 1x` })],
    ['source[src]', () => h('source', { src: BLOB })],
    ['video[poster]', () => h('video', { poster: PNG })],
    ['input[src]', () => h('input', { type: 'image', src: PNG, alt: '' })],
    ['script[src]', () => h('script', { src: BLOB })],
  ])('still refuses %s', async (_target, view) => {
    await expect(render(view)).rejects.toThrow('CRAFT_DOM_URL_BLOCKED');
  });

  it('does not open the public helpers or the sanitized markup', () => {
    expect(() => safeResourceUrl(BLOB)).toThrow('CRAFT_DOM_URL_BLOCKED');
    expect(sanitizedHtml(`<img src="${PNG}" alt="">`).value).toBe(
      '<img alt="">',
    );
  });
});
