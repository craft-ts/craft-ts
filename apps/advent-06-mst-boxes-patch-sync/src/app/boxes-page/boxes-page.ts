import {
  a,
  aside,
  button,
  craftComponent,
  div,
  header,
  heading,
  headingSection,
  ifNode,
  input,
  label,
  li,
  main,
  p,
  safeUrl,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { withProviders } from '@craft-ts/core';
import { BoxesCanvas } from './boxes-canvas';
import { boxes } from './boxes.style';
import { BoxesStore, provideBoxesStore } from './boxes-store';
import { eventValue } from './dom-events';
import { PatchJournal } from './patch-journal';

const SOURCE_URL =
  'https://github.com/mobxjs/mobx-state-tree/tree/048f1ebf0d2c49983ec8914d78162882bc1a3e3e/packages/mst-example-boxes';

const MAPPING = [
  {
    upstream: 'types.model Box / Arrow / Store',
    port: 'state canvas : une valeur JSON immuable',
  },
  {
    upstream: 'types.reference(Box)',
    port: 'ids, résolus par les computed boxes / arrows',
  },
  {
    upstream: 'onPatch(store, socketSend)',
    port: 'diffJson(avant, après) → localPatches$, relié au fil',
  },
  {
    upstream: 'socket.onmessage → applyPatch',
    port: 'on$(transport.link(changes$)) → applyCanvasPatches',
  },
  {
    upstream: 'isHandlingMessage (anti-écho)',
    port: 'aucun drapeau : un patch reçu n’entre jamais dans localPatches$',
  },
  {
    upstream: 'server.js : relais WebSocket',
    port: 'BroadcastChannel, derrière le contrat abstrait PatchTransport',
  },
];

export const BoxesPage = craftComponent('BoxesPage', () =>
  main({ class: boxes.root }, [
    header({ class: boxes.masthead }, [
      p({ class: boxes.eyebrow }, 'Avent CraftTS / 06'),
      p({ class: boxes.eyebrow }, '12 déc. 2026'),
    ]),
    section({ class: boxes.intro }, [
      p({ class: boxes.accentLabel }, 'MobX-State-Tree → CraftTS'),
      heading({ class: boxes.title }, 'Boîtes synchronisées par patchs'),
      p(
        { class: boxes.lede },
        'L’éditeur « boxes » de MobX-State-Tree : chaque action produit des patchs JSON, envoyés aux autres clients qui les appliquent. Ouvrez cette page dans un deuxième onglet, puis déplacez, renommez ou créez une boîte : l’autre onglet suit pendant le geste, sans renvoyer ce qu’il reçoit.',
      ),
    ]),
    section({ class: boxes.workbench }, [
      section({ class: boxes.stage, 'aria-label': 'Éditeur' }, [
        BoxesCanvas(),
        div({ class: boxes.toolbar }, [
          button(
            'generate',
            {
              type: 'button',
              class: boxes.control,
              title: 'generate boxes',
              click: BoxesStore.generate,
            },
            '! 20 boîtes au hasard',
          ),
          p(
            { class: boxes.hint },
            'Glisser pour déplacer · clic pour sélectionner · Ctrl (⌘) + clic sur la toile pour créer une boîte reliée à la sélection.',
          ),
        ]),
      ]),
      aside(
        { class: boxes.inspector, 'aria-labelledby': 'inspector-heading' },
        headingSection([
          section({ class: boxes.section }, [
            heading(
              { id: 'inspector-heading', class: boxes.panelTitle },
              'Légende',
            ),
            ifNode(
              'captionOpen',
              BoxesStore.canvas.hasSelection,
              () =>
                label({ class: boxes.field, htmlFor: 'caption' }, [
                  span({ class: boxes.accentLabel }, 'Caption'),
                  input('caption', {
                    id: 'caption',
                    class: boxes.input,
                    value: BoxesStore.canvas.caption,
                    *input(event: Event) {
                      yield* BoxesStore.rename(eventValue(event));
                    },
                  }),
                ]),
              () =>
                p(
                  { class: boxes.hint },
                  '(sélectionnez une boîte pour la renommer)',
                ),
            ),
          ]),
          PatchJournal(),
          section({ class: boxes.section }, [
            p({ class: boxes.accentLabel }, 'Amont → portage'),
            ul(
              { class: boxes.mapping },
              MAPPING.map(({ upstream, port }) =>
                li({ class: boxes.mappingRow }, [
                  span({ class: boxes.code }, upstream),
                  ' → ',
                  span({ class: boxes.code }, port),
                ]),
              ),
            ),
          ]),
          a(
            'openUpstreamBoxes',
            {
              class: boxes.source,
              href: safeUrl(SOURCE_URL),
              'data-navigation': 'external',
            },
            'Exemple officiel MobX-State-Tree ↗',
          ),
        ]),
      ),
    ]),
  ]),
).pipe(withProviders(() => [provideBoxesStore()]));
