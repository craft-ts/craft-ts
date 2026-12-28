# Signaler en développement un bloc atteint pendant qu'il se dessine

Romain a choisi de signaler le cas plutôt que de le corriger. Le signalement est sur la branche `claude/defauts-bibliotheques-1798406768252` (commit `42605a64`). Il a fallu trois versions ; ce dossier garde les essais du relecteur adverse qui ont écarté les deux premières.

Le récit et les règles sont dans `docs/plans/2026-12-25-moteur-2.md`.

## Les trois versions

| Version                                             | Ce qu'elle fait                                                 | Pourquoi elle est écartée ou retenue                                                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1. La marque du noyau, sur tous les effets de rendu | un message dès qu'un effet de rendu finit avec la marque        | **écartée** : fausses alertes sur des écritures légitimes, dont `selectOrCreate` dans une liaison (4 messages dans un test de la démo) |
| 2. La marque, puis la condition relue pour vérifier | un message seulement si la branche affichée n'est plus la bonne | **écartée** : relire la condition change ce que la page fait ensuite ; le développement ne se comporte plus comme la production        |
| 3. La marque seule, sur `ifNode` et `matchNode`     | un message par bloc du code, « la branche peut être en retard » | **retenue** : elle ne lit qu'un drapeau ; même affichage en développement et en production sur tous les essais                         |

## Ce que la version retenue ne sait pas faire

- Distinguer une écriture qui change la condition d'une écriture qui la laisse telle quelle : les deux sont signalées.
- Voir un texte en retard, dans une ligne de liste ou dans le corps d'un composant.
- Voir une liste qui abandonne après 8 passes.

## Les essais

`essais/`, à lancer avec `ROOT=<arbre> SPEC=<fichier> npx vitest run --disable-console-intercept --config <essai.config.ts>`, depuis un dossier `tmp/relecture-signal/` à la racine de l'arbre.

- `a1` à `a5` : première relecture. Fausses alertes de la version 1 (`a2` et `a4` pour `selectOrCreate`, `a5` pour un autre champ du même état), cas manqués, variables de module.
- `b1` à `b5` : seconde relecture. `b2` et `b5` montrent l'écart entre développement et production de la version 2 ; ils servent de modèle aux deux tests « in production » de `render-reached.spec.ts`.
- `e1` : quand le noyau pose et efface sa marque.

## La mesure

`mesures/serie.json` : la branche entière (trois commits) contre `main`, 15 passes. La page du banc s'affiche à l'identique sur 47 états, et aucun ralentissement n'est lisible : montage 96,0 puis 96,1 ms en médiane, mémoire +0,2 %.
