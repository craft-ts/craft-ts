import {
  article,
  content,
  craftComponent,
  div,
  h2,
  p,
  section,
  span,
} from '@craft-ts/component';
import { asyncStateNode, pendingNode } from '@craft-ts/component';
import {
  withProviders,
  craftService,
  CraftHttpClient,
  craftComputed,
  query,
  settled,
} from '@craft-ts/core';
import { PageLayout } from './page-layout';
import { page as pageStyle } from '../ssr-lab.style';

export const { SsrFallbackPageView, provideSsrFallbackPageView } = craftService(
  { name: 'ssrFallbackPageView', providedIn: 'toProvide' },
  function* () {
    const data = yield* query('deferredData', {
      params: () => true,
      loader: function* () {
        return yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/deferred',
          success: response<{ message: string }>(),
        }));
      },
    });
    yield* craftComputed('resolvedPagesFallbackPage', function* () {
      return yield* settled(data);
    });
    yield* craftComputed('message', function* () {
      const value = yield* settled(data);
      return hasMessage(value) ? value.message : '';
    });
  },
);

export const FallbackPage = craftComponent('SsrFallbackPage', () =>
  PageLayout({
    eyebrow: 'Route SSR : `fallback`',
    heading: 'Shell serveur, contenu différé',
    intro:
      'Le serveur rend la structure et le pending block. La query est autorisée à démarrer côté serveur, mais la page peut répondre avec son fallback sans la bloquer.',
    body: content(() =>
      div({ class: pageStyle.waitingSections }, [
        asyncStateNode(SsrFallbackPageView.deferredData, {
          loading: () =>
            div({ class: pageStyle.pendingBox }, [
              span('Le bloc différé arrive après le rendu…'),
              div({ class: pageStyle.skeleton }),
            ]),
          exception: {
            HttpError: () =>
              p(
                { class: pageStyle.muted },
                'Le bloc différé est indisponible.',
              ),
          },
        }),
        section({ class: pageStyle.grid }, [
          article({ class: pageStyle.card, 'data-ssrCard': 'accent' }, [
            span(
              { class: pageStyle.badge, 'data-ssrBadge': 'fallback' },
              'SSR fallback',
            ),
            h2({ class: pageStyle.cardTitle }, 'Le shell est immédiat'),
            p(
              { class: pageStyle.text },
              'Le titre et cette carte sont dans la réponse initiale.',
            ),
            span(SsrFallbackPageView.message).pipe(
              pendingNode({ ssr: 'fallback' }),
            ),
          ]),
          article({ class: pageStyle.card }, [
            h2({ class: pageStyle.cardTitle }, 'Quand choisir ce mode ?'),
            p(
              { class: pageStyle.text },
              'Pour un widget secondaire qui peut apparaître après le premier rendu sans bloquer le document.',
            ),
          ]),
        ]),
      ]),
    ),
  }),
).pipe(withProviders(() => [provideSsrFallbackPageView()]));

function hasMessage(value: unknown): value is { message: string } {
  return (
    value !== null &&
    typeof value === 'object' &&
    'message' in value &&
    typeof value.message === 'string'
  );
}
