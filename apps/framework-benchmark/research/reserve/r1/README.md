# R1 : la mise en réserve mesurée sur le vrai code

Règles (règle de lecture validée, cas d'abandon, réserves, décision) : écrites
avant la mesure dans `docs/plans/2026-12-25-moteur-2.md`. Données :
[mesures/r1.json](mesures/r1.json). Étape précédente, sur une copie du moteur :
[../README.md](../README.md).

## Décision

**« Confirmée avec réserves », dans les deux séries.** Aucun cas d'abandon.

| Série | Gain de `tab-back` alourdi, pire passe | Gain brut, médiane | Écart maximal du témoin | Réserves atteintes               |
| ----- | -------------------------------------: | -----------------: | ----------------------: | -------------------------------- |
| 1     |                                 86,5 % |             90,6 % |                  11,6 % | `mount` (1 passe lisible), tas   |
| 2     |                                 84,8 % |             90,9 % |                  14,0 % | `theme` (2 passes lisibles), tas |

## Ce qui est mesuré

Code mesuré : la branche `claude/mise-en-reserve-17983604507569` au commit
`eb3682c1`, contre `main` au commit `31c7d2db` dont elle part. Page de
`page-lab.mjs` à l'échelle 1 (1 735 instances de 55 types, 2 579 nœuds). Cinq
variantes : `craft` (référence, `main`), `craft-aa` (la même, témoin), `sans` (la
branche, page inchangée), `reserve` (la branche, la page portant l'option),
`solid` (pour situer).

`preparer.mjs` extrait `libs/` des deux commits sous `tmp/reserve-r1/racines`.
Pour la candidate, une façade ajoutée à la copie de `libs/component/src/index.ts`
rappelle `ifNode` et `forNode` avec `{ keepAlive: true }`, par l'écriture
publique, pour `onBoard`, `onFiles`, `onNotes` et `rows` (les mêmes que `R0`).
Les sources de la page et `libs/` ne sont pas modifiés. La façade ajoute un appel
de fonction par `ifNode` et `forNode` : compté contre la candidate.

## Preuves, avant la mesure

`controle.mjs` : sortie 0, 11 attentes sur 11.

| Contrôle             | Candidate                                                                            | Témoin négatif                                                       |
| -------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| (1) hors du document | `.board` et 21 lignes sur 40 sorties, conservées, mêmes nœuds au retour              | référence et branche sans l'option : la vue est détruite, (1) échoue |
| (2) rien n'est écrit | 0 mutation pendant la réserve                                                        | suspension coupée : 149 mutations (onglet) et 44 (lignes)            |
| (3) état au retour   | case cochée et sélection retirée pendant la réserve à jour ; DOM égal à la référence | effets périmés oubliés : (3) échoue                                  |

Banc en contrôle seul puis au début de chaque série : 5 variantes identiques sur
47 états, instances identiques par type. Destruction de la page avec des vues en
réserve : aucune erreur, l'ancien tableau et une ancienne ligne sont libérés.

## Les deux séries

15 passes chacune, lancées séparément par le coordinateur, rien d'autre ne
tournant (charge sur 1 minute : 0,22 avant et 0,82 après ; 0,37 et 1,08).
Médianes en ms, série 1 puis série 2.

| Opération    |     Référence | Sans l'option |     Candidate |       Solid | Candidate, écart médian |
| ------------ | ------------: | ------------: | ------------: | ----------: | ----------------------: |
| `mount`      |   89,6 / 86,6 |   90,0 / 88,7 |   97,7 / 95,1 | 17,6 / 17,9 |         +8,9 % / +9,8 % |
| `toggle-one` |     1,0 / 1,0 |    1,05 / 1,0 |    1,15 / 1,1 |   0,7 / 0,7 |       +11,1 % / +15,0 % |
| `counter`    |   0,55 / 0,55 |   0,55 / 0,55 |    0,55 / 0,6 | 0,65 / 0,65 |        +10,0 % / +8,3 % |
| `filter`     |    2,3 / 2,25 |    2,3 / 2,25 |   1,25 / 1,25 |  1,15 / 1,2 |       -45,8 % / -45,5 % |
| `unfilter`   |    7,65 / 7,7 |    7,45 / 7,4 |    0,9 / 0,85 | 2,05 / 2,15 |       -88,9 % / -88,9 % |
| `sort`       |     1,7 / 1,7 |   1,75 / 1,75 |   1,85 / 1,85 | 1,35 / 1,35 |         +6,1 % / +6,7 % |
| `tab`        |   7,05 / 6,85 |   7,05 / 6,85 |   6,85 / 6,75 | 2,35 / 2,25 |         -2,1 % / -0,7 % |
| `tab-back`   | 11,05 / 10,95 |   11,2 / 11,1 |    1,0 / 1,05 |   2,6 / 2,5 |       -90,6 % / -90,9 % |
| `theme`      |     2,5 / 2,5 |    2,55 / 2,5 |     3,0 / 3,1 |   1,2 / 1,2 |       +17,3 % / +16,7 % |
| `remount`    | 39,55 / 39,35 | 39,65 / 39,55 | 40,25 / 39,75 | 8,15 / 7,95 |         +1,8 % / +0,6 % |

L'écart médian est la médiane des écarts passe par passe, pas le rapport des
deux médianes.

### Le gain

- `tab-back` : gain brut de 89,3 à 92,0 % sur les 30 passes. Alourdi selon la
  règle, il reste entre 84,8 et 89,2 %, pour un seuil de 50 %.
- `unfilter` (ne décide pas) : gain alourdi de 83,5 % au moins.
- `filter` : la candidate sort les lignes au lieu de les détruire, et gagne 45 %
  en médiane. Ce gain ne se lit pas avec la règle : alourdi, il tombe à 3 et
  5 % dans la pire passe de chaque série.

### La branche sans l'option

Aucun ralentissement lisible, dans aucune série, sur aucune opération. Les
écarts médians vont de -3,3 à +2,9 %, sauf `counter` (+9,1 % dans la série 1,
0 % dans la série 2, pour deux médianes égales à 0,55 ms et des valeurs au
pas de 0,05 ms) et `tab-back` (+1,8 % puis +6,8 %, témoin à 11,6 et 14,0 %). Le tas
monte de 0,3 %. Le cas d'abandon « sans l'option, rien ne coûte » n'est pas
atteint.

### Ce que l'option coûte quand la vue est affichée

- **`theme`, réserve atteinte dans la série 2.** +17 % en médiane dans les deux
  séries ; l'écart est positif sur les 30 passes et dépasse 10 % sur 26. Deux
  passes de la série 2 le dépassent de façon lisible (+34,0 %, seuil 32,7 %).
- **`mount`, réserve atteinte dans la série 1.** +9 à +10 % en médiane, positif
  sur 27 passes sur 30. Une passe de la série 1 est lisible (+87,7 %, 164,2 ms
  contre 87,5 ms) ; c'est une valeur isolée, les autres vont de -6 à +31 %.
- `toggle-one` : +11 et +15 % en médiane, non lisible (1,0 contre 1,1 ms).
  `sort` : +6 à +7 %, non lisible. `counter` : non lisible.
- `tab` et `remount` : pas d'écart.

### Tas

`tas.mjs`, une page neuve par relevé, 5 répétitions, médianes en Mio ; identiques
dans les deux séries. Le témoin s'écarte de 0,0 %.

| Point                              | Référence | Sans l'option | Candidate |       Écart |
| ---------------------------------- | --------: | ------------: | --------: | ----------: |
| montage                            |     11,60 |         11,63 |     12,67 |      +9,2 % |
| juste après `tab` (vue en réserve) |     10,25 |         10,29 |     14,44 | **+40,9 %** |
| après `tab-back`                   |     11,87 |         11,90 |     14,48 |     +22,1 % |
| après `filter` (lignes en réserve) |      9,85 |          9,88 |     12,75 |     +29,4 % |

La réserve sur le tas est atteinte : +40,9 % avec l'onglet en réserve, au-delà
de 30 %. `R0`, sur la copie du moteur, donnait +33,5 % au même point et +3,8 %
au montage.

## Lecture

- Le gain de `R0` tient sur le vrai code : revenir sur l'onglet coûte 1 ms au
  lieu de 11, soit 2,5 fois moins que Solid sur cette opération.
- Sans l'option, rien de mesurable ne change.
- Avec l'option, une vue affichée coûte : environ 9 % au montage, 6 à 17 % sur
  les mises à jour qui touchent beaucoup de liaisons, 9 % de mémoire. Ces coûts
  n'existaient pas dans `R0` (montage +2,5 %, `theme` 0 à +7 %, tas +3,8 %). Ils
  viennent de la façon dont la suspension est écrite ici : chaque effet d'une vue
  faite avec l'option est enveloppé, et quand une écriture l'atteint il attend la
  fin de l'écriture puis passe dans l'ordre de création, soit deux exécutions de
  l'enveloppe au lieu d'une.

## Limites

- Une seule machine, sans carte graphique, Chromium sans affichage.
- Les deux séries sont lancées par la même personne, avec les mêmes scripts : il
  n'y a pas de relecteur indépendant pour cette mesure, à la différence de `R0`.
- Le code mesuré a un défaut connu, écrit dans le plan et dans le message du
  commit `ffe6a824` ; la page du banc ne le rencontre pas.
- La page du banc ne contient ni query, ni formulaire, ni routeur.

## Après la fusion de `main` dans la branche

La branche a reçu `main` (`7468c6ec`) avant l'ouverture de la PR 224. Une série
de 15 passes sur ce code, `mesures/apres-fusion.json`, donne la même lecture ;
elle n'a pas ses contrôles ni sa mesure de tas séparée, et la machine était plus
chargée (le témoin s'y écarte jusqu'à 30 %).

| Opération  | `main` | Sans l'option | Avec l'option | Solid |
| ---------- | -----: | ------------: | ------------: | ----: |
| `tab-back` |  14,15 |          16,3 |          1,15 |  3,35 |
| `unfilter` |    9,6 |           9,8 |           1,0 |   2,7 |
| `mount`    |  111,7 |         112,0 |         119,6 |  20,3 |
| `theme`    |    3,0 |          2,95 |           3,5 |  1,35 |

- Gain alourdi par la règle, pire passe : 82,6 % sur `tab-back`, 77,8 % sur
  `unfilter`.
- Avec l'option, en médiane des écarts par passe : `mount` +13,1 %, `theme`
  +13,5 %, tas après le montage +9,3 %. Sans l'option : +0,9 %, -3,5 % et +0,3 %.
- La page s'affiche à l'identique pour les cinq variantes, sur 47 états.

## Refaire

```sh
node apps/framework-benchmark/research/reserve/r1/preparer.mjs 31c7d2db eb3682c1
NODE_ENV=production node apps/framework-benchmark/research/reserve/r1/controle.mjs
R=tmp/reserve-r1/racines
NODE_ENV=production PAGE_OUTPUT=tmp/reserve-r1/serie-1 PAGE_SCALES=1 PAGE_RUNS=15 \
PAGE_VARIANTS="craft=craft-page@$R/main,craft-aa=craft-page@$R/main,sans=craft-page@$R/branche,reserve=craft-page@$R/candidate,solid=solid-page" \
node apps/framework-benchmark/page-lab.mjs
NODE_ENV=production node apps/framework-benchmark/research/reserve/r1/tas.mjs 1
node apps/framework-benchmark/research/reserve/r1/rapport.mjs 1
```
