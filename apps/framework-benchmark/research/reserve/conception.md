# Mise en réserve des vues : ce que la fonction demanderait dans `libs/`

Note de conception. Rien n'est appliqué. Elle part de la variante de recherche
(`prepare.mjs`), qui n'a été éprouvée que sur la page du banc.

## Moteur : suspendre et reprendre un effet

- C'est le manque principal. `createEffect`
  (`libs/core/src/lib/host/craft-signal.ts:406`) ne rend qu'un arrêt, et
  `ɵCraftRenderEffect` (`libs/core/src/lib/craft-effect.ts:160`) n'a que
  `destroy`.
- alien-signals 3.2.1 n'offre pas ce crochet (`esm/index.mjs:212`, `run`). Trois
  voies à comparer : une contribution à alien-signals, une copie entretenue, une
  enveloppe autour de chaque effet dans `craft-signal.ts`. Aucune n'est évaluée ;
  la recherche n'a essayé que la copie.
- Il faut savoir quels effets appartiennent à une vue, y compris ceux créés plus
  tard pendant leur exécution. La variante retient une « zone » à la création.
- Au dégel, rejouer dans l'ordre de création et ne relancer que les effets dont
  une dépendance a changé.

## Rendu

- Points de départ et de retour : `IfRenderedNode`
  (`libs/component/src/lib/render/interpreter/control-flow-rendered-nodes.ts:524`,
  vue détruite à la ligne 556, par `patchChildren` avec une liste vide ; la ligne 558 est le nettoyage de l'effet) et `ForRenderedNode` (même
  fichier, ligne 110 ; liste vide à la ligne 225, clés parties à la ligne 331).
- Détacher et rattacher existe déjà : `host-nodes.ts:176` et `:197`, utilisés par
  les frontières (`boundary-rendered-nodes.ts:231` et `:240`). Les vues d'une
  frontière restent cependant vivantes.
- Le déplacement d'une plage suit son parent courant : une ligne en réserve doit
  être rattachée, pas déplacée.

## Écriture côté application

Une option explicite, sur chaque nœud concerné. Forme proposée, non essayée :

```ts
ifNode(Page.onBoard, () => Board(), { keepAlive: true });
forNode(Page.rows, { track: byId, keepAlive: { max: 100 } }, row);
```

Le nom est à choisir : « keepAlive » laisse croire que la vue travaille encore.

## Sens de `onDestroy`

Une vue en réserve n'est pas détruite : ses `DestroyRef.onDestroy`, ceux des
effets compris (`craft-effect.ts:321`), attendent l'éviction ou la destruction du
parent. Un composant qui ferme une ressource à `onDestroy` la garderait ouverte.
Faut-il deux signaux, « mis en réserve » et « revenu » ? Question ouverte.

## État conservé

La vue revient avec son état propre, ses champs saisis et, peut-être, son
défilement (non vérifié), au lieu de repartir de zéro. C'est un changement de
comportement visible, pas une optimisation transparente.

## Composants éligibles

Sans option explicite, seuls des composants sans service fourni, sans état propre
et sans `onDestroy` pourraient être mis en réserve sans que cela se voie. La
recherche n'a pas écrit ce tri.

## Ce que le moteur ne gèle pas

Le gel couvre les effets du noyau seulement. Minuteries, flux, requêtes en cours,
écouteurs globaux et animations continuent. Les services fournis par la vue
restent en vie.

## Éviction

`forNode` ne distingue pas une ligne filtrée d'une ligne supprimée : toute clé
partie reste en réserve. Il faut un plafond, ou un signal de l'application. Sur la
page du banc, le tas avec un onglet en réserve monte de 33,5 %.

## Registre et rejeu

Non éprouvés : les adresses de rejeu et le registre d'une vue en réserve (visible
ou non pour les outils), l'hydratation d'une page dont une vue est marquée, les
nœuds asynchrones et les zones imbriquées.
