import {
  a,
  article,
  craftComponent, withProviders,
  h2,
  li,
  p,
  pendingNode,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { craftService, CraftRouterLink, craftPrivate } from '@craft-ts/core';
import { craftComputed, query, settled } from '@craft-ts/core';
import { page } from './page-layout';
import { Pipeline } from './pipeline';
import { getPublicProducts } from '../../../../demo-with-server-function/src/products/public-products.fn-client';
import { page as pageStyle } from '../ssr-lab.style';

export const { SsrOverviewPageView, provideSsrOverviewPageView } = craftService(
  { name: 'ssrOverviewPageView', providedIn: 'toProvide' },
  function* () {
    const products = yield* craftPrivate(query('serverFunctionProducts', {
      params: () => true,
      loader: function* () {
        return yield* getPublicProducts({});
      },
    }));
    yield* craftComputed(
      'resolvedProducts',
      function* () {
        return yield* settled(products);
      },
    );
  },
);

export const OverviewPage = craftComponent(
  'SsrOverviewPage',
  () =>
    page(
      'Rendu côté serveur · démonstration',
      'Comprendre SSR par l’expérience',
      'Chaque page expose une décision différente : attendre la donnée, afficher un fallback, ou laisser le navigateur la charger après hydratation.',
      section({ class: pageStyle.grid }, [
        article({ class: pageStyle.card }, [
          h2({ class: pageStyle.cardTitle }, 'Le pipeline'),
          p(
            { class: pageStyle.text },
            'Le serveur produit le premier HTML. Le navigateur reprend ensuite le même arbre CraftTS.',
          ),
          Pipeline(),
          p(
            { class: pageStyle.muted },
            'Désactive JavaScript après un rechargement pour observer le HTML initial.',
          ),
        ]),
        article({ class: pageStyle.card, 'data-ssrCard': 'accent' }, [
          h2({ class: pageStyle.cardTitle }, 'Ce que l’on compare'),
          ul({ class: pageStyle.list }, [
            li("ssr: { mode: 'block' } : la route attend une query."),
            li(
              "ssr: { mode: 'fallback' } : le shell part avec un pending block.",
            ),
            li(
              "ssr: { mode: 'client' } : la source ne démarre qu’au navigateur.",
            ),
          ]),
          a(
            'overviewDataLink',
            { class: pageStyle.button },
            'Voir la query bloquante',
          ).pipe(CraftRouterLink({ to: 'data' })),
        ]),
        article({ class: pageStyle.card }, [
          span({ class: pageStyle.badge }, 'server function'),
          h2({ class: pageStyle.cardTitle }, 'Même façade, deux transports'),
          p(
            { class: pageStyle.text },
            'Cette liste appelle la façade produit partagée avec la démo server functions. En SSR, application.invoke est utilisé directement ; après hydratation, le snapshot évite un second appel.',
          ),
          ul({ class: pageStyle.list }, [
            function* () {
              return `Produits rendus : ${(yield* SsrOverviewPageView.resolvedProducts()).length}`;
            },
            function* () {
              const first = (yield* SsrOverviewPageView.resolvedProducts())[0];
              return `Premier produit : ${first?.name ?? 'aucun'}`;
            },
          ]).pipe(
            // Reached by a client navigation, the page has no SSR snapshot:
            // the list waits for its query here, not in the whole page.
            pendingNode({
              ssr: 'block',
              fallback: () => p({ class: pageStyle.muted }, 'Chargement des produits…'),
            }),
          ),
        ]),
      ]),
    ),
).pipe(withProviders([provideSsrOverviewPageView()]));
