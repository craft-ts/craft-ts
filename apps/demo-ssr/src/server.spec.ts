import { describe, expect, it, vi } from 'vitest';
import type { CraftTransferSnapshot } from '@craft-ts/core';
import { renderDeferredApi, renderPage } from './server';

describe('CraftTS SSR demo', () => {
  it('renders a Craft root, transfer snapshot and initial route on the server', async () => {
    const result = await renderPage(new URL('http://localhost/'));

    expect(result.status).toBe(200);
    expect(result.html).toContain('<html lang="fr">');
    expect(result.html).toContain('<craft-root data-craft-hk="SsrLabApp/0">');
    expect(result.html).toContain('Comprendre SSR par l’expérience');
    expect(result.html).toContain('__CRAFT_TRANSFER__');
    expect(result.html).toContain(
      '<link data-craft-head="canonical" rel="canonical" href="http://localhost:4300/">',
    );
    expect(result.html).toContain(
      '<meta name="robots" content="index,follow" />',
    );
  });

  it('resolves the overview products during SSR without a network call', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const result = await renderPage(new URL('http://localhost/'));

      expect(result.html).toContain('Une query résolue au rendu');
      expect(result.html).toContain('Produits rendus : 3');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('blocks the data route until the query is resolved', async () => {
    const result = await renderPage(new URL('http://localhost/data'));

    expect(result.html).toContain('1 284');
    expect(result.html).not.toContain('Le serveur résout la query');
  });

  // Node, like production: the ordinals drawn here are not the ones a jsdom
  // render draws, and the allowlist has to name the data all the same.
  it('transfers the data the allowlist names', async () => {
    const data = await renderPage(new URL('http://localhost/data'));
    const staticPage = await renderPage(new URL('http://localhost/static'));

    expect(Object.values(transferSnapshot(data.html).queries)).toEqual([
      {
        status: 'resolved',
        value: expect.objectContaining({ visitors: 1284 }),
      },
    ]);
    expect(Object.values(transferSnapshot(staticPage.html).values)).toEqual([
      0,
    ]);
  });

  it('keeps client-only data out of the server query execution', async () => {
    const result = await renderPage(new URL('http://localhost/client-only'));

    expect(result.html).toContain('En attente de l’hydratation');
    expect(result.html).not.toContain('visite(s)');
  });

  it('renders the fallback boundary without waiting for its client payload', async () => {
    const result = await renderPage(new URL('http://localhost/fallback'));

    expect(result.html).toContain('Le bloc différé arrive après le rendu');
    expect(result.html).toContain(
      'Le titre et cette carte sont dans la réponse initiale.',
    );
    expect(result.html).toContain('Quand choisir ce mode ?');
    expect(result.html).not.toContain(
      'Le bloc différé est arrivé après le premier rendu',
    );
  });

  it('renders unknown URLs with a server-side 404', async () => {
    const result = await renderPage(new URL('http://localhost/missing'));

    expect(result.status).toBe(404);
    expect(result.html).toContain('Page non trouvée');
    expect(result.html).toContain(
      '<meta name="robots" content="noindex,nofollow" />',
    );
  });

  it.each([
    ['/', 'SSR lab · CraftTS'],
    ['/static', 'Rendu statique · SSR lab'],
    ['/request', 'Contexte de requête · SSR lab'],
    ['/data', 'Données bloquantes · SSR lab'],
    ['/fallback', 'Fallback SSR · SSR lab'],
    ['/client-only', 'Client only · SSR lab'],
    ['/upload', 'Envoi de fichier · SSR lab'],
    ['/missing', 'Page non trouvée · SSR lab'],
    ['/legacy-static', 'Rendu statique · SSR lab'],
  ])('writes one title in the head of %s', async (path, title) => {
    const { html } = await renderPage(new URL(path, 'http://localhost/'));
    const head = html.slice(0, html.indexOf('</head>'));

    expect(head.match(/<title/g)).toHaveLength(1);
    expect(head).toContain(`<title data-craft-head="title">${title}</title>`);
  });

  it.each([
    ['/', 'SSR lab · CraftTS', 'http://localhost:4300/'],
    ['/static', 'Rendu statique · SSR lab', 'http://localhost:4300/static'],
    [
      '/request',
      'Contexte de requête · SSR lab',
      'http://localhost:4300/request',
    ],
    ['/data', 'Données bloquantes · SSR lab', 'http://localhost:4300/data'],
    ['/fallback', 'Fallback SSR · SSR lab', 'http://localhost:4300/fallback'],
    [
      '/client-only',
      'Client only · SSR lab',
      'http://localhost:4300/client-only',
    ],
    ['/upload', 'Envoi de fichier · SSR lab', 'http://localhost:4300/upload'],
  ])('describes %s for Open Graph, once', async (path, title, url) => {
    const { html } = await renderPage(new URL(path, 'http://localhost/'));
    const head = html.slice(0, html.indexOf('</head>'));
    const contents = (attribute: string, name: string) =>
      [
        ...head.matchAll(
          new RegExp(`${attribute}="${name}" content="([^"]*)"`, 'g'),
        ),
      ].map(([, content]) => content);

    expect(contents('property', 'og:type')).toEqual(['website']);
    expect(contents('property', 'og:title')).toEqual([title]);
    expect(contents('property', 'og:url')).toEqual([url]);
    expect(contents('property', 'og:description')).toEqual(
      contents('name', 'description'),
    );
  });

  it('describes the upload page and links to its canonical address', async () => {
    const { status, html } = await renderPage(
      new URL('http://localhost/upload'),
    );
    const head = html.slice(0, html.indexOf('</head>'));

    expect(status).toBe(200);
    expect(head).toContain(
      '<link data-craft-head="canonical" rel="canonical" href="http://localhost:4300/upload">',
    );
    expect(head).toContain(
      'content="Un fichier envoyé à une fonction serveur."',
    );
  });

  it('gives the JSON-LD the nonce of the request', async () => {
    const { html } = await renderPage(
      new URL('http://localhost/'),
      undefined,
      'r4nd0m',
    );

    expect(html).toMatch(
      /<script data-craft-head="jsonld:0"[^>]* nonce="r4nd0m"/,
    );
  });

  // The production policy has no `'unsafe-inline'`: a browser refuses whatever
  // this test finds. Next.js and SvelteKit check the same thing in theirs.
  it.each(['/', '/data', '/static', '/fallback'])(
    'writes nothing on %s that a strict CSP refuses — next.js app-csp, sveltekit csp',
    async (path) => {
      const url = new URL(path, 'http://localhost');
      const { html } = await renderPage(url, undefined, 'n0nce-A');
      const next = await renderPage(url, undefined, 'n0nce-B');
      const tags = html.match(/<(?:script|style)\b[^>]*>/g) ?? [];

      expect(tags).not.toEqual([]);
      expect(
        tags.filter(
          (tag) =>
            !tag.includes('nonce="n0nce-A"') &&
            // Data blocks and same-origin files do not need one.
            !/type="application\/json"| src="\//.test(tag),
        ),
      ).toEqual([]);
      expect(html).not.toMatch(/<[^>]+\s(?:on[a-z]+|style)=/);
      expect(next.html).not.toContain('n0nce-A');
    },
  );

  it('serves the deferred client payload separately', async () => {
    await expect(renderDeferredApi()).resolves.toMatchObject({
      message: expect.stringContaining('bloc différé'),
    });
  });
});

function transferSnapshot(html: string): CraftTransferSnapshot {
  const script = /<script id="__CRAFT_TRANSFER__"[^>]*>(.*?)<\/script>/s.exec(
    html,
  );
  return JSON.parse(script?.[1] ?? 'null');
}
