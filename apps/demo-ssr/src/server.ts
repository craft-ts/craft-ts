import { renderCraft } from '@craft-ts/component';
import type { CraftFormRender } from '@craft-ts/core';
import { appConfig } from './app/app.config';
import { DEMO_SECURITY_POLICY } from './app/security-policy';

export type RenderResult = Readonly<{ status: number; html: string }>;
export type RenderAssets = Readonly<{
  scriptSrc: string;
  styleHref: string;
}>;
const DEVELOPMENT_ASSETS: RenderAssets = {
  scriptSrc: '/src/main.ts',
  // The emitted stylesheet, served as CSS (`?direct`) rather than as the JS
  // module `main.ts` imports, so the server-rendered HTML is styled before any
  // script runs. `\0` is how Vite spells a virtual module id in a URL.
  styleHref: '/@id/__x00__virtual:craft-style.css?direct',
};

const KNOWN_PATHS = new Set([
  '/',
  '/static',
  '/request',
  '/data',
  '/fallback',
  '/client-only',
  '/upload',
  '/form-without-js',
  '/legacy-static',
]);

export async function renderPage(
  url: URL,
  assets: RenderAssets = DEVELOPMENT_ASSETS,
  cspNonce?: string,
  form?: CraftFormRender,
): Promise<RenderResult> {
  const rendered = await renderCraft({
    config: appConfig,
    url: `${url.pathname}${url.search}${url.hash}`,
    // Le transfert est fermé par défaut : cette démo déclare ce qu'elle
    // accepte de faire voyager jusqu'au navigateur, adresse par adresse.
    securityPolicy: DEMO_SECURITY_POLICY,
    ...(cspNonce ? { cspNonce } : {}),
    ...(form ? { form } : {}),
  });
  const normalizedPath = url.pathname.replace(/\/$/, '') || '/';

  const status = KNOWN_PATHS.has(normalizedPath) ? 200 : 404;
  return {
    status,
    html: documentShell(rendered, assets, status),
  };
}

export async function renderDeferredApi(): Promise<{
  readonly message: string;
  readonly generatedAt: string;
}> {
  await new Promise((resolve) => setTimeout(resolve, 650));
  return {
    message: 'Le bloc différé est arrivé après le premier rendu.',
    generatedAt: new Date().toLocaleTimeString('fr-FR'),
  };
}

function documentShell(
  // `headHtml` holds the title, description, canonical, Open Graph and JSON-LD of the route.
  rendered: Readonly<{
    html: string;
    headHtml: string;
    htmlLang: string | undefined;
  }>,
  assets: RenderAssets,
  status: number,
): string {
  const robots = status === 200 ? 'index,follow' : 'noindex,nofollow';
  // `htmlLang` is not escaped: only what reads as a language tag is written.
  const lang = rendered.htmlLang?.match(/^[a-z\d-]+$/i)?.[0] ?? 'fr';
  return `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="${robots}" />
    ${rendered.headHtml}
    <link rel="stylesheet" href="${assets.styleHref}" />
  </head>
  <body>
    ${rendered.html}
    <script type="module" src="${assets.scriptSrc}"></script>
  </body>
</html>`;
}
