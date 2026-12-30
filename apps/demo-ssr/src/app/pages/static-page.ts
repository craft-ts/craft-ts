import {
  article,
  button,
  content,
  craftComponent,
  div,
  h2,
  li,
  p,
  sanitizedHtml,
  section,
  span,
  ul,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  state,
  craftMethod,
} from '@craft-ts/core';
import { PageLayout } from './page-layout';
import { page as pageStyle } from '../ssr-lab.style';

export const { SsrStaticPageView, provideSsrStaticPageView } = craftService(
  { name: 'ssrStaticPageView', providedIn: 'toProvide' },
  function* () {
    yield* state('counter', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
    });
  },
);

export const StaticPage = craftComponent('SsrStaticPage', () =>
  PageLayout({
    eyebrow: 'Mode `block` sans donnée asynchrone',
    heading: 'HTML statique rendu par le serveur',
    intro:
      'Le contenu principal existe entièrement dans la réponse initiale. Le bouton ci-dessous prouve que l’hydratation a ensuite attaché le comportement.',
    body: content(() =>
      section({ class: pageStyle.grid }, [
        article({ class: pageStyle.card, 'data-ssrCard': 'accent' }, [
          span({ class: pageStyle.badge }, 'SSR'),
          h2({ class: pageStyle.cardTitle }, 'Le contenu est déjà là'),
          p(
            { class: pageStyle.text },
            'Ce titre, ce texte et le compteur ont été produits dans le HTML serveur.',
          ),
          div({
            class: pageStyle.quote,
            innerHTML: sanitizedHtml(
              'La première peinture <strong>ne dépend pas</strong> du JavaScript.',
            ),
          }),
          button(
            'staticCounterButton',
            {
              class: pageStyle.button,
              type: 'button',
              click: SsrStaticPageView.counter.increment,
            },
            ['Tester l’hydratation · ', span(SsrStaticPageView.counter)],
          ),
        ]),
        article({ class: pageStyle.card }, [
          h2({ class: pageStyle.cardTitle }, 'À observer'),
          ul({ class: pageStyle.list }, [
            li('Afficher la source de la page.'),
            li('Repérer le texte déjà livré par le serveur.'),
            li('Cliquer après hydratation : le compteur devient interactif.'),
          ]),
        ]),
      ]),
    ),
  }),
).pipe(withProviders(() => [provideSsrStaticPageView()]));
