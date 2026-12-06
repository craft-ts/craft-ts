# Jour 1 — Redux Tree View → CraftTS

[Exemple officiel Redux](https://github.com/reduxjs/redux/tree/ce8d8362218b43219437badba5ec23e3cfaa918e/examples/tree-view), commit `ce8d8362218b43219437badba5ec23e3cfaa918e`. La [licence MIT](LICENSE.upstream) est reproduite intégralement.

La démo d'origine montre comment modifier une hiérarchie dans un registre plat. Le port conserve la suppression transitive et la rend observable : le nombre d'entrées dans le registre chute en même temps que les lignes disparaissent ; le compteur d'une branche voisine est intact. C'est l'effacement **du sous-arbre entier**, et non la simple normalisation d'une liste ou la disparition d'une ligne, qui distingue ce port des précédents.

| Amont → portage           | Redux                                                | CraftTS                                                                                                                               |
| ------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Registre                  | Objet indexé par ID, liens `childIds`                | Un `state('treeSnapshot')` contient une `ReadonlyMap` et le prochain ID. Le provider est attaché à la page.                           |
| Compteur par nœud         | `INCREMENT` avec ID                                  | Une méthode de l'insertion remplace seulement l'entrée du compteur visé.                                                              |
| Ajout d'un enfant         | `CREATE_NODE` puis `ADD_CHILD`                       | `appendChild` publie l'entrée initialisée à zéro et le lien parent→enfant dans la même mise à jour.                                   |
| Suppression d'une branche | `REMOVE_CHILD` puis `DELETE_NODE`, parcours récursif | `pruneBranch` détache le parent et supprime toutes les entrées descendantes dans le même instantané. La racine n'est pas supprimable. |
| Rendu                     | `ConnectedNode` récursif et sélecteur par ID         | Projection préordre et `forNode` indexé par ID ; la profondeur est affichée par l'indentation et la relation par l'ID du parent.      |
| Données initiales         | 1 000 entrées avec `Math.random()`                   | Démo lisible à 7 entrées par défaut ; bouton « Arbre (1 000) » avec la même distribution mais une graine fixe.                        |

## Avant / après

Extrait réel de [`Node.js`](https://github.com/reduxjs/redux/blob/ce8d8362218b43219437badba5ec23e3cfaa918e/examples/tree-view/src/containers/Node.js#L22-L28) (React/Redux) :

```text
handleRemoveClick = e => {
  e.preventDefault()

  const { removeChild, deleteNode, parentId, id } = this.props
  removeChild(parentId, id)
  deleteNode(id)
}
```

Extrait réel de la [méthode d'insertion CraftTS](src/app/tree-view/tree-view-model.ts) :

```text
yield* craftMethod(
  'pruneBranch',
  ({ id, parentId }: { id: number; parentId: number | null }) =>
    update((tree) => removeBranch(tree, id, parentId)),
);
```

Dans [`removeBranch`](src/app/tree-view/tree.ts), le parcours efface les entrées directement dans la nouvelle copie du registre, qui n'est publiée qu'après le retrait du lien parent. Les lignes et le total sont des lectures dérivées, jamais des états miroir.

## Lancer et vérifier

Depuis la racine du dépôt (`unset NO_COLOR` si le terminal le définit : Nx pose `FORCE_COLOR` à ses sous-processus) :

```sh
npx nx serve advent-01-redux-tree-view  # http://localhost:4241/#/tree
npx nx lint advent-01-redux-tree-view  # ESLint --max-warnings 0
npx nx typecheck advent-01-redux-tree-view
npx nx architecture advent-01-redux-tree-view
npx nx test advent-01-redux-tree-view
npx nx build advent-01-redux-tree-view
npx nx e2e advent-01-redux-tree-view
npx prettier --check 'apps/advent-01-redux-tree-view/**/*.{ts,mjs,json,html,md}'
```

Sur « Démo (7) », incrémenter `#4`, ajouter un enfant à `#2`, puis supprimer `#1`. Les nœuds `#1`, `#2`, `#3` et le nouveau `#7` disparaissent ; le registre revient de 8 à 4 entrées et `#4` conserve son compteur. Le parcours et la variante à 1 000 entrées sont testés par Playwright Chromium sur `vite preview` : le serveur `page` (MCP du registre) n'est pas connecté dans cette session. Les captures avant/après sont intégrées à l'[artefact](../../advent/artefacts/day-01.html).

## Ce que les contrôles ont apporté

- La passe déclarative ESLint a déplacé les libellés, identifiants visuels et conditions hors des bindings vers un calcul de l'insertion. `forNode` transmet son entrée à un composant de ligne typé ; un clic lit cette entrée et appelle une seule méthode, sans réaction artificielle pour l'écriture d'un état unique. L'adaptation directe `deepYieldable(AdventTreeView.treeSnapshot.treeRows)` passait le typage mais laissait la liste vide dans Chromium. Résoudre le service dans le factory parent rétablissait le rendu mais était rejeté par ESLint. Le composant de ligne garde les liaisons réactives sans forcer cette combinaison.
- ESLint et l'architecture ont rejeté le CSS externe : la vue utilise une feuille `craftStyles` et le style de défilement `provides(scrollPort.block)`. L'architecture vérifie le placement de l'écran, le graphe DI, le chargement paresseux et les styles émis. Le filtre `include` cible tous les fichiers applicatifs : le nom `sourcePaths` de l'autre port n'existe pas sur la base de ce jour et élargissait le graphe à des doublons des bibliothèques.
- Le typecheck Nx n'a pas besoin de recompiler séparément toutes les bibliothèques : le `tsc` de l'app résout leurs sources via les alias du dépôt. Le projet déclare explicitement ce périmètre, sans écriture de `nx sync` sur le reste du monorepo. `craft-migrate` est non applicable : l'amont est React/Redux, sans code Angular à convertir ; aucune étape Angular intermédiaire n'a été créée.

- Les sept contrôles passent. La découverte des projets Nx avertit que Vite ignore les options esbuild au profit d’Oxc (`nx show project` reproduit le diagnostic). Le build Vite direct de cette application ne l’émet pas ; les autres projets du monorepo sont restés intacts.

## Points à discuter en review

- **◆ REVIEW — Atomicité.** Garder le lien et le registre dans le même `state` empêche un instantané orphelin entre deux actions. Deux notifications Redux ont volontairement été remplacées par une seule écriture ; pas d'undo ni de persistance ajoutés.
- **◆ REVIEW — Granularité.** Le port ne promet pas les mêmes coûts que les connexions Redux par ID : la projection préordre refait un parcours à chaque édition et le registre est recopié (`O(n)`), même si les entrées non touchées gardent leur référence et les lignes leur clé. La variante de 1 000 entrées vérifie le comportement, pas la performance. L'arborescence visuelle est une liste, pas un widget ARIA `tree` (pas de navigation aux flèches).
