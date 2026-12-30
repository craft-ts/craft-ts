import {
  article,
  content,
  craftComponent,
  div,
  h2,
  p,
  section,
  span,
  strong,
} from '@craft-ts/component';
import { asyncStateNode, pendingNode } from '@craft-ts/component';
import {
  withProviders,
  craftService,
  craftComputed,
  craftSleep,
  query,
  settled,
} from '@craft-ts/core';
import { PageLayout } from './page-layout';
import { page as pageStyle } from '../ssr-lab.style';

type SsrData = Readonly<{
  visitors: number;
  region: string;
  generatedAt: string;
}>;

export const { SsrDataPageView, provideSsrDataPageView } = craftService(
  { name: 'ssrDataPageView', providedIn: 'toProvide' },
  function* () {
    const data = yield* query('ssrData', {
      params: () => true,
      loader: function* () {
        yield* craftSleep(160);
        return {
          visitors: 1284,
          region: 'Europe / Paris',
          generatedAt: new Date().toLocaleTimeString('fr-FR'),
        } satisfies SsrData;
      },
    });
    yield* craftComputed('resolvedPagesDataPage', function* () {
      return yield* settled(data);
    });
    yield* craftComputed('visitorsLabel', function* () {
      const value = yield* settled(data);
      return typeof value === 'object' && value !== null && 'visitors' in value
        ? value.visitors.toLocaleString('fr-FR')
        : '';
    });
  },
);

export const DataPage = craftComponent('SsrDataPage', () =>
  PageLayout({
    eyebrow: 'Route SSR : `block`',
    heading: 'Query résolue avant la réponse',
    intro:
      'La route déclare explicitement qu’elle attend ses données. Le HTML initial contient déjà la valeur résolue et le snapshot la transfère à hydrateCraft.',
    body: content(() =>
      div({ class: pageStyle.waitingSections }, [
        asyncStateNode(SsrDataPageView.ssrData, {
          loading: () =>
            div({ class: pageStyle.pendingBox }, [
              span('Le serveur résout la query…'),
              div({ class: pageStyle.skeleton }),
            ]),
        }),
        section({ class: pageStyle.grid }, [
          article({ class: pageStyle.card, 'data-ssrCard': 'accent' }, [
            span({ class: pageStyle.badge }, 'SSR fetch'),
            h2({ class: pageStyle.cardTitle }, 'Données prêtes'),
            div({ class: pageStyle.metric }, [
              strong(SsrDataPageView.visitorsLabel),
              span({ class: pageStyle.muted }, 'visiteurs servis aujourd’hui'),
            ]),
            p(
              { class: pageStyle.text },
              'La query a été exécutée une fois côté serveur puis réutilisée côté client.',
            ),
          ]),
          article({ class: pageStyle.card }, [
            h2({ class: pageStyle.cardTitle }, 'Payload rendu'),
            div({ class: pageStyle.dataList }, [
              p({ class: pageStyle.dataRow }, [
                strong('Région · '),
                function* () {
                  return (yield* SsrDataPageView.resolvedPagesDataPage())
                    .region;
                },
              ]),
              p({ class: pageStyle.dataRow }, [
                strong('Généré à · '),
                function* () {
                  return (yield* SsrDataPageView.resolvedPagesDataPage())
                    .generatedAt;
                },
              ]),
            ]),
          ]),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]),
    ),
  }),
).pipe(withProviders(() => [provideSsrDataPageView()]));
