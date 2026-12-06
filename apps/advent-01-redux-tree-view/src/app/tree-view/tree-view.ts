import {
  a,
  aside,
  button,
  craftComponent,
  div,
  forNode,
  header,
  heading,
  headingSection,
  main,
  ol,
  p,
  safeUrl,
  section,
  span,
} from '@craft-ts/component';
import { TreeBranchRow } from './tree-branch-row';
import { lab } from './tree-lab.style';
import { AdventTreeView, provideAdventTreeView } from './tree-view-model';

const SOURCE_URL =
  'https://github.com/reduxjs/redux/tree/ce8d8362218b43219437badba5ec23e3cfaa918e/examples/tree-view';

export const TreeViewPage = craftComponent(
  'TreeViewPage',
  { providers: [provideAdventTreeView()] },
  () =>
    main({ class: lab.root }, [
      header({ class: lab.masthead }, [
        p({ class: lab.eyebrow }, 'Avent CraftTS / 01'),
        p({ class: lab.eyebrow }, '06 déc. 2026'),
      ]),
      div({ class: lab.intro }, [
        p({ class: lab.accentLabel }, 'Redux → CraftTS'),
        heading({ class: lab.title }, 'Tree View'),
        p(
          { class: lab.lede },
          'Des compteurs indépendants dans un arbre normalisé. Supprimez une branche : ses descendants disparaissent du modèle en une seule écriture.',
        ),
      ]),
      div(
        { class: lab.workbench },
        headingSection([
          section({ class: lab.treePanel, 'aria-labelledby': 'tree-heading' }, [
            div({ class: lab.panelHeader }, [
              heading(
                { id: 'tree-heading', class: lab.panelTitle },
                'Arbre interactif',
              ),
              div({ class: lab.toolbar }, [
                button(
                  'loadSampleTree',
                  {
                    class: lab.control,
                    type: 'button',
                    click: AdventTreeView.treeSnapshot.loadSampleTree,
                  },
                  'Démo (7)',
                ),
                button(
                  'loadLargeTree',
                  {
                    class: lab.control,
                    type: 'button',
                    click: AdventTreeView.treeSnapshot.loadLargeTree,
                  },
                  'Arbre (1 000)',
                ),
              ]),
            ]),
            ol(
              {
                class: lab.treeList,
                'aria-label': 'Nœuds en parcours préordre',
              },
              forNode(
                AdventTreeView.treeSnapshot.treeRows,
                { track: (row) => row.id },
                (row) => TreeBranchRow({ entry: row }),
              ),
            ),
          ]),
          aside(
            { class: lab.inspector, 'aria-labelledby': 'inspector-heading' },
            [
              p({ class: lab.accentLabel }, 'Modèle en direct'),
              heading(
                { id: 'inspector-heading', class: lab.panelTitle },
                'Registre normalisé',
              ),
              div({ class: lab.stat, role: 'status' }, [
                span(
                  { class: lab.statNumber },
                  AdventTreeView.treeSnapshot.treeNodeTotal,
                ),
                span(' entrées dans le registre'),
              ]),
              p({ class: lab.copy }, [
                'Chaque entrée contient un compteur et ses ',
                span({ class: lab.code }, 'childIds'),
                '. Le total lit le registre, pas le DOM.',
              ]),
              div({ class: lab.experiment }, [
                p({ class: lab.accentLabel }, 'À essayer'),
                p({ class: lab.copy }, [
                  'Incrémentez ',
                  span({ class: lab.code }, '#4'),
                  ', puis supprimez ',
                  span({ class: lab.code }, '#1'),
                  ' : ',
                  span({ class: lab.code }, '#1 → #2 → #3'),
                  ' disparaît, le compteur de ',
                  span({ class: lab.code }, '#4'),
                  ' reste à 1.',
                ]),
              ]),
              a(
                'openUpstreamRedux',
                {
                  class: lab.source,
                  href: safeUrl(SOURCE_URL),
                  'data-navigation': 'external',
                },
                'Exemple officiel Redux ↗',
              ),
            ],
          ),
        ]),
      ),
    ]),
);
