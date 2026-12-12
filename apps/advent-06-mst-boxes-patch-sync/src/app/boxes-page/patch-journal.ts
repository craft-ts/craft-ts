import {
  craftComponent,
  forNode,
  heading,
  li,
  p,
  section,
  span,
  ul,
} from '@craft-ts/component';
import type { Direction } from './canvas';
import { boxes } from './boxes.style';
import { BoxesStore } from './boxes-store';

const DIRECTION_LABEL: Readonly<Record<Direction, string>> = {
  sent: '↑ envoyé',
  received: '↓ reçu',
};

/** Upstream `server.js` prints every message it relays; here each tab shows its own. */
export const PatchJournal = craftComponent('PatchJournal', () =>
  section({ class: boxes.section, 'aria-labelledby': 'journal-heading' }, [
    heading(
      { id: 'journal-heading', class: boxes.panelTitle },
      'Patchs sur le fil',
    ),
    p(
      { class: boxes.code, 'data-testid': 'journal-summary' },
      BoxesStore.journal.summary,
    ),
    ul(
      { class: boxes.journal, 'data-testid': 'journal' },
      forNode(
        BoxesStore.journal.entries,
        { track: (entry) => entry.seq },
        (entry) =>
          li({ class: boxes.entry, 'data-testid': 'journal-entry' }, [
            span({ class: boxes.accentLabel }, function* () {
              return DIRECTION_LABEL[(yield* entry()).direction];
            }),
            forNode(
              function* () {
                return (yield* entry()).lines;
              },
              { track: (line) => line },
              (line) => p({ class: boxes.entryLine }, line),
            ),
          ]),
      ),
    ),
  ]),
);
