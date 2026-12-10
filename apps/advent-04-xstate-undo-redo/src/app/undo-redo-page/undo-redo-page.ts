import {
  a,
  aside,
  button,
  craftComponent,
  div,
  forNode,
  header,
  heading,
  li,
  main,
  ol,
  p,
  safeUrl,
  section,
  span,
  textarea,
  ul,
  withProviders,
} from '@craft-ts/component';
import { eventValue } from '../event-value';
import { undoRedo } from './undo-redo.style';
import { provideUndoRedoEditor, UndoRedoEditor } from './undo-redo-model';

const SOURCE_URL =
  'https://github.com/statelyai/xstate/tree/b831dc44c2792863e89c16769f3b8558292afa31/examples/undo-redo-react';

const MAPPING = [
  {
    upstream: 'after: { quiet } + reenter: true',
    port: 'switchMap(timer(QUIET_MS)) sur typed / undone / redone',
  },
  {
    upstream: 'states idle | editing',
    port: 'craftStateMachine burst : idle | editing',
  },
  {
    upstream: 'type (idle) → past.push(present)',
    port: 'craftMethod type lit l’étape avant de la quitter',
  },
  {
    upstream: 'type (editing) → present, future []',
    port: 'craftMethod type ; past inchangé',
  },
  {
    upstream: 'undo / redo sans entrée → no-op',
    port: 'return anticipé dans les méthodes undo / redo',
  },
  {
    upstream: 'HISTORY_LIMIT = 20',
    port: 'pushCapped : slice(-HISTORY_LIMIT)',
  },
];

export const UndoRedoPage = craftComponent('UndoRedoPage', () =>
  main({ class: undoRedo.root }, [
    header({ class: undoRedo.masthead }, [
      p({ class: undoRedo.eyebrow }, 'Avent CraftTS / 04'),
      p({ class: undoRedo.eyebrow }, '10 déc. 2026'),
    ]),
    section({ class: undoRedo.intro }, [
      p({ class: undoRedo.accentLabel }, 'XState → CraftTS'),
      heading({ class: undoRedo.title }, 'Annuler / rétablir'),
      p(
        { class: undoRedo.lede },
        'L’exemple « undo-redo-react » de XState : une machine à deux états regroupe les frappes rapprochées en une seule entrée d’annulation. Une pause de 700 ms ferme la rafale ; annuler ou rétablir la ferme aussi.',
      ),
    ]),
    section({ class: undoRedo.workbench }, [
      section(
        {
          class: undoRedo.editorPanel,
          'aria-labelledby': 'editor-heading',
        },
        [
          header({ class: undoRedo.panelHeader }, [
            heading(
              { id: 'editor-heading', class: undoRedo.panelTitle },
              'Éditeur',
            ),
            span(
              { class: undoRedo.status, 'data-testid': 'burst-status' },
              UndoRedoEditor.burst.statusLabel,
            ),
          ]),
          textarea('editorText', {
            class: undoRedo.editor,
            'aria-label': 'Texte',
            rows: 6,
            placeholder: 'Tapez ici, puis faites une pause…',
            value: UndoRedoEditor.history.present,
            *input(event: Event) {
              yield* UndoRedoEditor.typeText(eventValue(event));
            },
          }),
          div({ class: undoRedo.toolbar }, [
            button(
              'undo',
              {
                type: 'button',
                class: undoRedo.control,
                disabled: UndoRedoEditor.history.cannotUndo,
                click: UndoRedoEditor.undoEdit,
              },
              'Annuler',
            ),
            button(
              'redo',
              {
                type: 'button',
                class: undoRedo.control,
                disabled: UndoRedoEditor.history.cannotRedo,
                click: UndoRedoEditor.redoEdit,
              },
              'Rétablir',
            ),
          ]),
        ],
      ),
      aside(
        {
          class: undoRedo.inspector,
          'aria-labelledby': 'inspector-heading',
        },
        [
          p({ class: undoRedo.accentLabel }, 'Amont → portage'),
          heading(
            { id: 'inspector-heading', class: undoRedo.panelTitle },
            'Qui fait quoi',
          ),
          ul(
            { class: undoRedo.mapping },
            MAPPING.map(({ upstream, port }) =>
              li({ class: undoRedo.mappingRow }, [
                span({ class: undoRedo.code }, upstream),
                ' → ',
                span({ class: undoRedo.code }, port),
              ]),
            ),
          ),
          section({ class: undoRedo.experiment }, [
            p({ class: undoRedo.accentLabel }, 'À essayer'),
            p(
              { class: undoRedo.copy },
              'Tapez quelques mots d’un trait, puis faites une pause : une seule entrée apparaît dans « past ». Annulez, puis tapez à nouveau : « future » se vide.',
            ),
          ]),
          a(
            'openUpstreamXState',
            {
              class: undoRedo.source,
              href: safeUrl(SOURCE_URL),
              'data-navigation': 'external',
            },
            'Exemple officiel XState ↗',
          ),
        ],
      ),
    ]),
    section({ class: undoRedo.stacks, 'aria-label': 'Piles' }, [
      div({ class: undoRedo.stack }, [
        heading(
          { class: undoRedo.stackTitle },
          UndoRedoEditor.history.pastTitle,
        ),
        ol(
          { class: undoRedo.entryList, 'data-testid': 'past-list' },
          forNode(
            UndoRedoEditor.history.pastRows,
            { track: (row) => row.key },
            (row) =>
              li({ class: undoRedo.entry }, function* () {
                return (yield* row()).text;
              }),
          ),
        ),
      ]),
      div({ class: undoRedo.stack }, [
        heading(
          { class: undoRedo.stackTitle },
          UndoRedoEditor.history.futureTitle,
        ),
        ol(
          { class: undoRedo.entryList, 'data-testid': 'future-list' },
          forNode(
            UndoRedoEditor.history.futureRows,
            { track: (row) => row.key },
            (row) =>
              li({ class: undoRedo.entry }, function* () {
                return (yield* row()).text;
              }),
          ),
        ),
      ]),
    ]),
  ]),
).pipe(withProviders([provideUndoRedoEditor()]));
