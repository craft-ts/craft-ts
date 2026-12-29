import {
  assertExhaustiveRouteExceptions,
  craftException,
  craftExceptionHandler,
  craftRouteHead,
  craftRoutes,
  type CraftRouteHead,
} from '@craft-ts/core';

/** What a route says about its document: the server and the browser write it. */
const headOf = (head: CraftRouteHead) =>
  craftRouteHead(function* () {
    // Declared by every page: `og:title`, `og:description` and `og:url` follow it.
    return { lang: 'fr', openGraph: { type: 'website' }, ...head };
  });

export const { ssrRoutes } = craftRoutes('ssr', [
  {
    path: '',
    head: headOf({
      title: 'SSR lab · CraftTS',
      description: 'Démonstration SSR et hydratation avec CraftTS.',
      canonical: '/',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'SSR lab · CraftTS',
      },
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/overview-page')).then(
        ({ OverviewPage }) => OverviewPage,
      ),
    ssr: { mode: 'block' },
  },
  {
    path: 'static',
    head: headOf({
      title: 'Rendu statique · SSR lab',
      description: 'Une page CraftTS rendue entièrement côté serveur.',
      canonical: '/static',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/static-page')).then(
        ({ StaticPage }) => StaticPage,
      ),
    ssr: { mode: 'block' },
  },
  {
    path: 'request',
    head: headOf({
      title: 'Contexte de requête · SSR lab',
      description: 'Une page SSR personnalisée par les paramètres de requête.',
      canonical: '/request',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/request-page')).then(
        ({ RequestPage }) => RequestPage,
      ),
    ssr: { mode: 'block' },
  },
  {
    path: 'data',
    head: headOf({
      title: 'Données bloquantes · SSR lab',
      description: 'Une query résolue côté serveur avant le premier rendu.',
      canonical: '/data',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/data-page')).then(({ DataPage }) => DataPage),
    ssr: { mode: 'block' },
  },
  {
    path: 'fallback',
    head: headOf({
      title: 'Fallback SSR · SSR lab',
      description: 'Un shell SSR affiché avant une donnée différée.',
      canonical: '/fallback',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/fallback-page')).then(
        ({ FallbackPage }) => FallbackPage,
      ),
    ssr: { mode: 'fallback' },
  },
  {
    path: 'client-only',
    head: headOf({
      title: 'Client only · SSR lab',
      description: 'Une donnée disponible uniquement après hydratation.',
      canonical: '/client-only',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/client-only-page')).then(
        ({ ClientOnlyPage }) => ClientOnlyPage,
      ),
    ssr: { mode: 'client' },
  },
  {
    path: 'upload',
    head: headOf({
      title: 'Envoi de fichier · SSR lab',
      description: 'Un fichier envoyé à une fonction serveur.',
      canonical: '/upload',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/upload-page')).then(
        ({ UploadPage }) => UploadPage,
      ),
    ssr: { mode: 'block' },
  },
  {
    path: 'form-without-js',
    head: headOf({
      title: 'Formulaire sans JavaScript · SSR lab',
      description: 'Un formulaire qui fonctionne avant l’hydratation.',
      canonical: '/form-without-js',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/animal-page')).then(
        ({ AnimalPage }) => AnimalPage,
      ),
    ssr: { mode: 'block' },
  },
  {
    // An address that moved: only the head of the target is ever published.
    path: 'legacy-static',
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/static-page')).then(
        ({ StaticPage }) => StaticPage,
      ),
    head: headOf({ title: 'Ancienne adresse · SSR lab' }),
    canActivate: function* () {
      return craftException({ _tag: 'MOVED' });
    },
    handleExceptions: {
      MOVED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/static');
      }),
    },
    ssr: { mode: 'block' },
  },
  {
    path: '**',
    head: headOf({
      title: 'Page non trouvée · SSR lab',
    }),
    loadComponent: ({ withRetry }) =>
      withRetry(import('./pages/not-found-page')).then(
        ({ NotFoundPage }) => NotFoundPage,
      ),
    ssr: { mode: 'block' },
  },
]);

assertExhaustiveRouteExceptions(ssrRoutes);
