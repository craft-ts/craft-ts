import {
  article,
  button,
  content,
  craftComponent,
  form,
  h2,
  input,
  label,
  p,
  section,
  span,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  BrowserLocation,
  craftExpose,
} from '@craft-ts/core';
import { PageLayout } from './page-layout';
import { page as pageStyle } from '../ssr-lab.style';

export const { SsrRequestPageView, provideSsrRequestPageView } = craftService(
  { name: 'ssrRequestPageView', providedIn: 'toProvide' },
  function* () {
    const search = yield* BrowserLocation.search();
    const name = new URLSearchParams(search).get('name') || 'visiteur';
    yield* craftExpose('name', name);
  },
);

export const RequestPage = craftComponent('SsrRequestPage', () =>
  PageLayout({
    eyebrow: 'Données de la requête disponibles au SSR',
    heading: 'Personnalisation par URL',
    intro:
      'Le serveur et le navigateur utilisent la même route Craft. La première réponse lit la query string, puis les navigations suivantes restent côté client.',
    body: content(() =>
      section({ class: pageStyle.grid }, [
        article({ class: pageStyle.card, 'data-ssrCard': 'accent' }, [
          span({ class: pageStyle.badge }, 'SSR'),
          h2(
            { class: pageStyle.cardTitle },
            `Bonjour ${SsrRequestPageView.name} !`,
          ),
          p(
            { class: pageStyle.text },
            'Cette salutation a été résolue pendant le rendu de la route.',
          ),
          form({ class: pageStyle.form, method: 'get', action: '/request' }, [
            label({ for: 'name', class: pageStyle.label }, 'Changer le nom'),
            input('requestNameInput', {
              class: pageStyle.input,
              id: 'name',
              name: 'name',
              value: SsrRequestPageView.name,
            }),
            button(
              'requestSubmitButton',
              { class: pageStyle.button, type: 'submit' },
              'Rendre à nouveau',
            ),
          ]),
        ]),
        article({ class: pageStyle.card }, [
          h2({ class: pageStyle.cardTitle }, 'Frontière SSR / SPA'),
          p(
            { class: pageStyle.text },
            'Un rechargement direct repasse par renderCraft. Le formulaire et les liens internes sont ensuite interceptés par le routeur CraftTS.',
          ),
        ]),
      ]),
    ),
  }),
).pipe(withProviders(() => [provideSsrRequestPageView()]));
