import {
  a,
  article,
  content,
  craftComponent,
  h2,
  li,
  p,
  asyncStateNode,
  pendingNode,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { withProviders, craftService, CraftRouterLink } from '@craft-ts/core';
import { craftComputed, query, settled } from '@craft-ts/core';
import { PageLayout } from './page-layout';
import { Pipeline } from './pipeline';
import { page as pageStyle } from '../ssr-lab.style';

type Product = Readonly<{ id: string; name: string }>;

const PRODUCTS: readonly Product[] = [
  { id: 'craft-starter', name: 'Craft Starter' },
  { id: 'craft-pro', name: 'Craft Pro' },
  { id: 'runtime-pass', name: 'Runtime Pass' },
];

export const { SsrOverviewPageView, provideSsrOverviewPageView } = craftService(
  { name: 'ssrOverviewPageView', providedIn: 'toProvide' },
  function* () {
    const products = yield* query('localProducts', {
      params: () => true,
      loader: function* () {
        return PRODUCTS;
      },
    });
    const resolved = yield* craftComputed('resolvedProducts', function* () {
      return yield* settled(products);
    });
    yield* craftComputed('renderedCountLabel', function* () {
      return `Produits rendus : ${(yield* resolved()).length}`;
    });
    yield* craftComputed('firstProductLabel', function* () {
      const first = (yield* resolved())[0];
      return `Premier produit : ${first?.name ?? 'aucun'}`;
    });
  },
);

export const OverviewPage = craftComponent('SsrOverviewPage', () =>
  PageLayout({
    eyebrow: 'Rendu côté serveur · démonstration',
    heading: 'Comprendre SSR par l’expérience',
    intro:
      'Chaque page expose une décision différente : attendre la donnée, afficher un fallback, ou laisser le navigateur la charger après hydratation.',
    body: content(() =>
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
        article({ class: [pageStyle.card, pageStyle.waitingCard] }, [
          span({ class: pageStyle.badge }, 'query locale'),
          h2({ class: pageStyle.cardTitle }, 'Une query résolue au rendu'),
          p(
            { class: pageStyle.text },
            'Cette liste vient d’une query locale, sans appel réseau : le serveur la résout pendant le rendu et le HTML initial la contient déjà.',
          ),
          // Reached by a client navigation, the page has no SSR snapshot:
          // the list waits for its query here, not in the whole page.
          asyncStateNode(SsrOverviewPageView.localProducts, {
            loading: () =>
              p({ class: pageStyle.muted }, 'Chargement des produits…'),
          }),
          ul({ class: pageStyle.list }, [
            SsrOverviewPageView.renderedCountLabel,
            SsrOverviewPageView.firstProductLabel,
          ]).pipe(pendingNode({ ssr: 'block' })),
        ]),
      ]),
    ),
  }),
).pipe(withProviders(() => [provideSsrOverviewPageView()]));
