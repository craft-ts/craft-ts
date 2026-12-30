// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region route
import {
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  type CraftSecurityPolicyInput,
  provideCraftPublicOrigin,
  provideCraftRouter,
  query,
  craftRouteHead,
  withProviders,
} from '@craft-ts/core';
import {
  craftComponent,
  CraftRouterOutlet,
  p,
  provideCraftRootComponent,
} from '@craft-ts/component';

export const { AnimalDetails } = craftService(
  { name: 'AnimalDetails', providedIn: 'global' },
  function* () {
    yield* query('animal', {
      params: () => true as const,
      loader: async () => ({
        id: '42',
        name: 'Rex',
        summary: 'A calm dog looking for a garden.',
      }),
    });
  },
);

const AnimalPage = craftComponent('AnimalPage', () => p('Rex'));

export const { shelterRoutes } = craftRoutes('shelter', [
  craftRoute('animals/:id', {
    component: AnimalPage,
    holdUntil: function* () {
      return (yield* AnimalDetails()).animal;
    },
    head: craftRouteHead(function* () {
      const animal = yield* (yield* AnimalDetails()).animal.settledValue();
      return {
        lang: 'en',
        title: `${animal.name} | Shelter`,
        description: animal.summary,
        canonical: `/animals/${animal.id}`,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Thing',
          name: animal.name,
        },
      };
    }),
  }),
]);

const App = craftComponent('ShelterApp', () => CraftRouterOutlet());

export const config = craftAppConfig().pipe(
  withProviders(() => [
    provideCraftRootComponent(App),
    provideCraftRouter(shelterRoutes.toRoutes()),
    provideCraftPublicOrigin('https://shelter.example'),
  ]),
);
// #endregion route

// #region server
import { renderCraft } from '@craft-ts/component';

export async function renderDocument(
  url: string,
  cspNonce: string,
  securityPolicy: CraftSecurityPolicyInput,
) {
  const { html, headHtml, htmlLang } = await renderCraft({
    config,
    url,
    cspNonce,
    securityPolicy,
  });
  // `htmlLang` is not escaped. A language tag holds nothing but these characters.
  const lang = htmlLang?.match(/^[a-z\d-]+$/i)?.[0] ?? 'en';
  return `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    ${headHtml}
  </head>
  <body>${html}</body>
</html>`;
}
// #endregion server

// #region alternates
import {
  alternatesFor,
  createI18nRuntime,
  defineLocale,
  msg,
} from '@craft-ts/i18n';

const i18n = createI18nRuntime({
  locales: [
    defineLocale('fr', { title: msg`Refuge` }),
    defineLocale('en', { title: msg`Shelter` }),
  ],
});

export const alternates = alternatesFor(i18n, {
  fr: '/fr/animaux',
  en: '/en/animals',
});
// #endregion alternates

// #region lang
import { state } from '@craft-ts/core';

export const { Language } = craftService(
  { name: 'Language', providedIn: 'global' },
  function* () {
    yield* state('active', 'fr' as 'fr' | 'en');
  },
);

export const localizedHead = craftRouteHead(function* () {
  return { lang: yield* (yield* Language()).active() };
});
// #endregion lang

const { localizedRoutes } = craftRoutes('localized', [
  { path: 'localized', component: AnimalPage, head: localizedHead },
]);

describe('guide/routing/head.md', () => {
  it('gives the server the active language', async () => {
    const { htmlLang } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(localizedRoutes.toRoutes()),
        ],
      },
      url: '/localized',
      securityPolicy: { transfer: { mode: 'allowlist', allow: [] } },
    });

    expect(htmlLang).toBe('fr');
  });

  it('writes the head of the animal in the server document', async () => {
    const document = await renderDocument('/animals/42', 'r4nd0m', {
      transfer: { mode: 'allowlist', allow: [] },
    });

    expect(document).toContain(
      '<title data-craft-head="title">Rex | Shelter</title>',
    );
    expect(document).toContain('<html lang="en">');
    expect(document).toContain('href="https://shelter.example/animals/42"');
    expect(document).toContain('nonce="r4nd0m"');
  });

  it('lists one path per declared language', () => {
    expect(alternates).toEqual({ fr: '/fr/animaux', en: '/en/animals' });
  });
});
