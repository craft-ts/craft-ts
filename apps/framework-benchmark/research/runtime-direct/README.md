# Runtime « direct » : recherche

**Ce dossier est une archive.** Rien ici n'est publié ni utilisé par craft-ts. Rapport, mesures et limites : `docs/benchmarks/2026-12-25-runtime-direct.md`.

Le prototype répond à une question : en gardant l'écriture applicative de craft-ts telle quelle (donc ses types), que vaut un moteur réécrit de zéro ? Les deux fixtures du banc, `src/craft-page` et `src/craft/main.ts`, sont construites sans y toucher ; seule la racine des bibliothèques change.

| Fichier           | Rôle                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| `rt.ts.txt`       | le moteur, en un module : signaux, services, injection, balises, composants, `forNode`, `ifNode`, `matchNode` |
| `rt-coeur.ts.txt` | la couche de rendu seule, sur le vrai `@craft-ts/core` (sonde du lot 0, `docs/plans/2026-12-25-moteur-2.md`)  |
| `prepare.mjs`     | écrit une racine de bibliothèques (`libs/core`, `libs/component`, `libs/style`) à partir de `rt.ts.txt`       |
| `mesures/`        | résultats bruts de `page-lab.mjs` et `lab.mjs` : page, liste de 5 000 lignes, ablations, sonde (`sonde.json`) |

La source finit par `.txt` pour rester hors des contrôles du dépôt, comme dans `../compilateur-fusion`.

## Relancer

```sh
node apps/framework-benchmark/research/runtime-direct/prepare.mjs tmp/perf-lab/direct
node apps/framework-benchmark/research/runtime-direct/prepare.mjs tmp/perf-lab/direct-contrats contrats
node apps/framework-benchmark/research/runtime-direct/prepare.mjs tmp/perf-lab/s1 coeur
node apps/framework-benchmark/research/runtime-direct/prepare.mjs tmp/perf-lab/s2 coeur leger

NODE_ENV=production \
PAGE_VARIANTS="craft=craft-page,craft-aa=craft-page,direct=craft-page@tmp/perf-lab/direct,contrats=craft-page@tmp/perf-lab/direct-contrats,solid=solid-page" \
PAGE_COUNT=false node apps/framework-benchmark/page-lab.mjs

NODE_ENV=production \
LAB_VARIANTS="craft,direct=craft@tmp/perf-lab/direct,solid,vanilla" \
LAB_CASES='[{"rows":5000,"indexes":false},{"rows":5000,"indexes":true}]' \
node apps/framework-benchmark/lab.mjs
```

`PAGE_COUNT=false` : le compteur d'instances de `page-lab.mjs` instrumente le moteur actuel. La variante `contrats` expose le sien : `__craftDirect.instances()`, `__craftDirect.target(element)` et `__craftDirect.stats`.

## Variantes de `prepare.mjs`

| Argument     | Effet                                                                                                    |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `contrats`   | une identité par instance de composant, un registre, une cible par balise nommée ; adresses à la demande |
| `cedees`     | chaque lecture cède une requête à un pilote, comme le moteur actuel                                      |
| `injecteurs` | un injecteur et une portée par instance de composant                                                     |
| `cellules`   | une cellule calculée par entrée de composant                                                             |
| `coeur`      | rendu de `rt-coeur.ts.txt` sur le vrai cœur, liaisons évaluées par le pilote actuel (`S1`)               |
| `leger`      | avec `coeur` seulement : pilote léger, lectures et services, toute autre requête lève (`S2`)             |

`cedees`, `injecteurs` et `cellules` remettent un coût du moteur actuel dans le prototype, pour savoir ce que chacun pèse ici. Elles se combinent, sans `coeur`.

## Ce que le prototype ne fait pas

Il ne couvre que ce que les deux fixtures emploient. Manquent, entre autres : rejeu et sessions enregistrées, effets suivis par le registre, hydratation et rendu serveur, hôtes autres que le DOM (`CraftHost`), nœuds asynchrones (`asyncStateNode`, `pendingNode`, `catchNode`, `deferNode`), contenu projeté, directives, propriétés d'hôte d'un appel de composant, corps de composant rejoué, `onDestroy`, politiques de sécurité au-delà d'un contrôle d'URL, mode développement, enveloppes de `yield` et observateurs de lecture.
