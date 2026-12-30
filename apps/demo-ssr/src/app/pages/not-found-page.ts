import { a, content, craftComponent, p, section } from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
import { PageLayout } from './page-layout';
import { page as pageStyle } from '../ssr-lab.style';

export const NotFoundPage = craftComponent('SsrNotFoundPage', () =>
  PageLayout({
    eyebrow: 'Rendu serveur · 404',
    heading: 'Page non trouvée',
    intro: 'Le serveur et le routeur CraftTS partagent la même route wildcard.',
    body: content(() =>
      section({ class: [pageStyle.card, pageStyle.notFound] }, [
        p(
          { class: pageStyle.text },
          'Cette URL ne correspond à aucun scénario SSR.',
        ),
        a(
          'notFoundHomeLink',
          { class: pageStyle.button },
          'Revenir à l’accueil',
        ).pipe(CraftRouterLink({ to: '' })),
      ]),
    ),
  }),
);
