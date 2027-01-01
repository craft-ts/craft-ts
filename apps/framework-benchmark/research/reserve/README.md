# R0 : mise en réserve des vues, sur la page du banc

Règles (cas d'abandon, réserves, règle de lecture, décision) : écrites avant la
mesure dans `docs/plans/2026-12-25-moteur-2.md`, section « Suite demandée par
Romain ». Données : [mesures/r0.json](mesures/r0.json). Note de conception, non
appliquée : [conception.md](conception.md).

## Décision

**Selon la règle du plan, sur la moins favorable des deux séries : « non
concluant ».** Aucun cas d'abandon ne s'est produit, dans aucune des deux
séries. C'est la règle de lecture qui n'est pas remplie dans la première.

| Série     | Gain de `tab-back`, pire passe | Médiane | Écart maximal du témoin | Seuil de lecture | Passes lisibles |
| --------- | -----------------------------: | ------: | ----------------------: | ---------------: | --------------: |
| exécuteur |                         87,5 % |  90,6 % |                  31,6 % |           94,8 % |        0 sur 15 |
| relecteur |                         88,9 % |  90,1 % |                  23,7 % |           71,2 % |       15 sur 15 |

La série du relecteur, seule, aurait donné « prête sous conditions ».

Ce qui suit décrit les mesures et ne change pas la règle :

- dans la série de l'exécuteur, la passe 14 vaut 21,85 ms pour la référence,
  14,95 ms pour sa copie et 1,55 ms pour la candidate ; les deux autres plus
  grands écarts du témoin sont 20,3 et 18,4 % ;
- sur ses 15 passes, la candidate va de 1,35 à 2,1 ms et la référence de 14,7 à
  22,95 ms : les deux plages ne se touchent pas ;
- un gain ne peut pas dépasser 100 %. Dès que le témoin s'écarte de plus de
  33,3 % sur une passe, aucun gain de cette opération n'est lisible, quelle que
  soit sa taille. La règle est peu adaptée à un gain de cet ordre. Elle n'est
  pas corrigée après coup : une nouvelle mesure demanderait une règle écrite
  avant elle.

## Ce qui est mesuré

La page de `page-lab.mjs` à l'échelle 1 (1 735 instances de 55 types, 2 579
nœuds selon le banc). Quatre variantes : `craft` (référence), `craft-aa` (la même
entrée reconstruite, témoin A/A), `reserve` (candidate), `solid` (pour situer).
`tab` quitte l'onglet, `tab-back` y revient ; `filter` filtre la liste,
`unfilter` retire le filtre.

## Comment la variante est faite

`prepare.mjs <racine>` copie `libs/{core,component,style}/src` sous `tmp/` et y
applique des remplacements, chacun exigeant exactement une occurrence. `libs/`,
les sources de la page et `page-lab.mjs` ne sont pas modifiés.

- Une copie d'alien-signals 3.2.1 reçoit des « zones » (`zones.mjs.txt`). Un
  effet retient la zone de sa création. Si elle est gelée, il est rangé comme
  périmé et ne s'exécute pas. Au dégel, les périmés repartent dans la file, dans
  l'ordre de création.
- `ifNode` : au départ, gel puis retrait du DOM dans un porteur ; au retour,
  rattachement puis dégel.
- `forNode` : une zone par ligne, une réserve par clé.
- Le choix est explicite (`facade.ts.txt`) : seuls `onBoard`, `onFiles`,
  `onNotes` et `rows` sont marqués.

C'est donc une **mise en réserve, gel prouvé sur une copie du moteur**. Dans
`libs/` tel quel, aucun point ne permet de suspendre une liaison :
`libs/core/src/lib/host/craft-signal.ts:406` (`createEffect`) ne rend qu'un
arrêt, `libs/core/src/lib/craft-effect.ts:160` (`ɵCraftRenderEffect`) n'offre
que `destroy`, et `run` d'alien-signals
(`node_modules/alien-signals/esm/index.mjs:212`) n'est pas interceptable.

## Preuves

`controle.mjs` : sortie 0, 14 attentes sur 14 (rejouées par l'exécuteur 2 avant
la série).

| Contrôle             | Candidate                                                                            | Témoin négatif                                                                |
| -------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| (1) hors du document | `.board` et 21 lignes sur 40 sorties, conservées, mêmes nœuds au retour              | référence : la vue est détruite, (1) échoue                                   |
| (2) gel              | 0 mutation ; sur la copie à compteur, 0 liaison gelée exécutée                       | gel coupé : 149 mutations et 182 liaisons gelées (onglet), 44 et 174 (lignes) |
| (3) état au retour   | case cochée et sélection retirée pendant la réserve à jour ; DOM égal à la référence | périmés oubliés au dégel : (3) échoue                                         |

Destruction avec des vues en réserve (`remount`) : aucune erreur de page, l'ancien
tableau et une ancienne ligne sont libérés. Ce contrôle mémoire n'a pas de témoin
négatif.

Banc en contrôle seul et au début de la série : 4 variantes identiques sur 47
états, instances identiques par type.

## Série du relecteur

15 passes, lancée une fois, seule (charge 0,34 avant et 1,48 après). Médianes en
ms. Les chiffres de l'exécuteur sont dans la partie suivante.

| Opération    | Référence | Témoin | Candidate | Solid |
| ------------ | --------: | -----: | --------: | ----: |
| `mount`      |     115,5 |  114,1 |     117,2 |    23 |
| `toggle-one` |       1,5 |   1,55 |      1,55 |  1,05 |
| `counter`    |       0,8 |    0,8 |       0,8 |   0,9 |
| `filter`     |      3,05 |    2,9 |      1,85 |   1,6 |
| `unfilter`   |      9,75 |   9,75 |       1,2 |  2,85 |
| `sort`       |       2,5 |   2,55 |      2,65 |  1,95 |
| `tab`        |      9,95 |  10,05 |      8,95 |  3,25 |
| `tab-back`   |      16,6 |  16,45 |      1,55 |   3,6 |
| `theme`      |      3,35 |    3,5 |       3,7 |  1,55 |
| `remount`    |     53,05 |  54,45 |     55,35 | 11,15 |

- `unfilter` (ne décide pas) : gain de 82,9 % dans la pire passe, 87,2 % en
  médiane ; témoin 19,9 % ; 15 passes lisibles sur 15.
- Tas juste après `tab` : 9,70 (référence), 9,70 (témoin), 12,95 Mio
  (candidate), soit +33,5 %, comme chez l'exécuteur.
- Le relecteur a recalculé `tab-back`, `unfilter`, `filter` et `tab` depuis les
  échantillons bruts des deux séries : mêmes chiffres que `rapport.mjs`.

## Essais du relecteur

- **Contrôles rejoués** : sortie 0, 14 attentes sur 14, témoins négatifs
  compris. Une racine préparée à nouveau est identique octet pour octet.
- **Séquences non prévues** : 7 séquences écrites (plusieurs états changés
  pendant la réserve ; filtrer, changer d'onglet, revenir, retirer le filtre ;
  allers-retours répétés ; remontage avec des vues en réserve ; trois onglets ;
  quatre filtres avec tri) et 20 séquences aléatoires de 40 clics. Le DOM
  normalisé est comparé à la référence après chaque pas, soit 871 états : aucune
  différence, aucune erreur de page, aucune liaison gelée exécutée. Le témoin
  « périmés oubliés » diffère de la référence dans les 27 séquences.
- **Fuite** : aucune observée. Onglet, candidate : 6 059 nœuds et 407 écouteurs
  après 1, 10, 50 et 100 allers-retours ; tas de 12,98 Mio après 1, 13,09 après
  10, 13,33 après 100. La référence monte aussi : 11,32, 11,85 et 12,03 Mio.
  Filtre, candidate : 5 334 nœuds constants, tas de 11,54 puis 11,65 et
  11,90 Mio.

## Série de l'exécuteur

15 passes, 6 boucles mesurées après 2 d'échauffement. À chaque passe, le banc
tire au sort l'ordre des quatre variantes (ordre non enregistré). Charge sur 1
minute : 0,60 avant, 2,05 après (la série elle-même), 4 processeurs.

Millisecondes, médiane des passes [min ; max]. « Écart » : candidate / référence
de même passe, moins 1 (négatif : plus rapide). « Témoin » : plus grand écart
absolu de la copie, pour la même opération.

| Opération    |             Référence |            Témoin A/A |             Candidate |               Solid | Écart %, médiane [min ; max] | Témoin max % | Passes lisibles |
| ------------ | --------------------: | --------------------: | --------------------: | ------------------: | ---------------------------: | -----------: | --------------: |
| `mount`      | 116,7 [106,3 ; 158,5] | 116,2 [104,7 ; 143,1] | 121,1 [102,1 ; 148,1] |  24,1 [21,5 ; 34,3] |         +2,5 [-25,4 ; +27,1] |         27,8 |               0 |
| `toggle-one` |      1,6 [1,4 ; 1,95] |      1,6 [1,3 ; 2,05] |     1,6 [1,35 ; 1,85] |    1,05 [0,9 ; 1,2] |         -3,6 [-22,9 ; +13,8] |         25,7 |               0 |
| `counter`    |    0,85 [0,75 ; 1,05] |     0,85 [0,7 ; 1,05] |      0,85 [0,7 ; 1,2] |    0,95 [0,8 ; 1,1] |          0,0 [-19,0 ; +33,3] |         23,8 |               0 |
| `filter`     |      3,35 [2,9 ; 3,8] |     3,25 [2,6 ; 3,75] |    1,95 [1,65 ; 2,45] |     1,7 [1,5 ; 2,1] |        -42,4 [-52,1 ; -27,0] |         29,3 |               0 |
| `unfilter`   |    10,7 [9,65 ; 13,1] |   10,6 [8,45 ; 13,55] |      1,3 [1,1 ; 1,55] |  3,25 [2,85 ; 3,45] |        -88,4 [-90,1 ; -85,4] |         31,3 |               0 |
| `sort`       |      2,7 [2,5 ; 3,15] |      2,65 [2,1 ; 3,3] |     2,85 [2,2 ; 3,35] |    2,1 [1,75 ; 2,7] |          0,0 [-14,5 ; +15,1] |         24,5 |               0 |
| `tab`        |   10,85 [9,4 ; 13,25] |   10,9 [9,45 ; 12,55] |      9,9 [8,2 ; 12,3] |    3,4 [2,8 ; 3,95] |        -11,8 [-26,1 ; +10,3] |         20,7 |               0 |
| `tab-back`   |   18,0 [14,7 ; 22,95] | 16,65 [14,95 ; 19,25] |      1,7 [1,35 ; 2,1] |   3,65 [3,0 ; 4,15] |        -90,6 [-92,9 ; -87,5] |         31,6 |               0 |
| `theme`      |       4,2 [3,3 ; 4,5] |      3,9 [3,2 ; 4,45] |      4,2 [3,05 ; 4,5] |  1,85 [1,55 ; 2,05] |          0,0 [-12,9 ; +21,6] |         21,3 |               0 |
| `remount`    |  58,45 [47,2 ; 71,75] |  56,65 [45,7 ; 65,85] |    59,8 [49,0 ; 68,9] | 12,35 [9,75 ; 14,7] |         -1,8 [-18,3 ; +28,0] |         21,3 |               0 |

Gain passe par passe, en % (passes 1 à 15) :

- `tab-back` : 92,8 ; 90,6 ; 87,5 ; 89,7 ; 88,1 ; 90,4 ; 90,6 ; 88,3 ; 91,2 ;
  88,4 ; 90,9 ; 90,6 ; 92,6 ; 92,9 ; 92,8
- `unfilter` (ne décide pas, non lisible non plus) : 90,1 ; 88,8 ; 89,3 ; 89,3 ;
  87,9 ; 89,0 ; 88,0 ; 85,4 ; 88,5 ; 87,6 ; 87,0 ; 87,6 ; 88,4 ; 88,7 ; 86,4

### Tas

`tas.mjs`, une page neuve par relevé, 5 répétitions, médianes en Mio. Le témoin
s'écarte de 0,0 %.

| Point                              | Référence | Témoin A/A | Candidate |       Écart |
| ---------------------------------- | --------: | ---------: | --------: | ----------: |
| montage                            |     11,02 |      11,02 |     11,44 |      +3,8 % |
| juste après `tab` (vue en réserve) |      9,70 |       9,70 |     12,95 | **+33,5 %** |
| après `tab-back`                   |     11,29 |      11,29 |     12,99 |     +15,0 % |
| après `filter` (lignes en réserve) |      9,31 |       9,31 |     11,51 |     +23,6 % |

En fin de navigation du banc (`heapMiB`) : 12,35 contre 12,67 Mio (+2,6 %).

## Cas d'abandon

| Cas                                                    | Résultat, dans les deux séries                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `tab-back` gagne moins de 50 % sur une passe           | non observé (pires passes : 87,5 et 88,9 %) ; non lisible dans la première série |
| DOM différent de la référence après une action du banc | non observé (47 états du banc, 871 états du relecteur)                           |
| changement fait en réserve manquant au retour          | non observé (contrôle 3)                                                         |

## Réserves

- **Tas : signalée, dans les deux séries.** +33,5 % avec l'onglet en réserve,
  au-delà de 30 %.
- **Ralentissement de plus de 10 % : non lisible.** Aucune médiane ne dépasse
  +10 % (la plus haute est `mount`, +2,5 %). Des passes isolées le dépassent :
  `counter` jusqu'à +33,3 %, `remount` +28,0 %, `mount` +27,1 %, `theme`
  +21,6 %, `sort` +15,1 %, `toggle-one` +13,8 %, `tab` +10,3 %. Aucune n'atteint
  trois fois le témoin. Cela ne prouve pas l'absence de ralentissement. `counter`
  et `toggle-one` durent environ 1 à 2 ms pour une horloge au pas d'environ
  0,1 ms.

Dans la série du relecteur : une passe de `sort` dépasse le seuil de façon
lisible (+58,1 %, 3,4 contre 2,15 ms, pour un seuil de 55,5 %), alors que sa
médiane est à +2,2 % et que ce dépassement n'apparaît pas chez l'exécuteur.
`theme` est à +6,8 % en médiane, avec 7 passes sur 15 au-dessus de +10 %, non
lisible. Un ralentissement de `sort` ou de `theme` n'est donc ni établi ni
écarté.

## Conditions, si la piste est poursuivie

1. Il faut un point de suspension et de reprise d'un effet, qui n'existe pas dans
   `libs/` (voir plus haut). La meilleure décision possible pour cette étape est
   donc « prête sous conditions », jamais « prête à proposer ».
2. La réserve n'a pas de plafond : il faut une règle d'éviction.
3. Le coût en tas est à accepter ou à borner.

## Limites

- Deux séries de 15 passes, sur une machine partagée, Chromium seul. Le temps
  du banc s'arrête à la mise à jour du DOM : la mise en page et le dessin n'y
  sont pas.
- Relancer `rapport.mjs` réécrit les champs de tête de `mesures/r0.json`
  (`commande`, `controle`) depuis le dernier passage.
- La réserve n'a pas de plafond ; une ligne supprimée y resterait.
- Non éprouvés : zones imbriquées, `whenFalse` (lève une erreur), nœuds
  asynchrones, hydratation et rejeu, changement de gabarit avec des lignes en
  réserve.
- Les sources de la page n'ont ni `onDestroy`, ni minuterie, ni requête
  (recherche dans `src/craft-page/`) : ces cas ne sont pas couverts.
- Le compteur du contrôle ne voit que les liaisons de rendu.
- Le premier affichage d'un onglet n'est pas accéléré.
- La mise en réserve d'une route est hors de l'étape.

## Commandes

```sh
export PATH=/opt/node24/bin:$PATH PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers
export NX_DAEMON=false NX_NO_CLOUD=true NODE_ENV=production
D=apps/framework-benchmark/research/reserve

# Preuves
node $D/controle.mjs
node $D/prepare.mjs tmp/reserve/racine
PAGE_OUTPUT=tmp/reserve/dom PAGE_SCALES=1 PAGE_CHECK=only \
PAGE_VARIANTS="craft=craft-page,craft-aa=craft-page,reserve=craft-page@tmp/reserve/racine,solid=solid-page" \
node apps/framework-benchmark/page-lab.mjs

# Série (4 à 5 minutes), puis tas, puis calculs
# Seconde série : remplacer « executeur » par « relecteur »
# et ajouter TAS_OUTPUT=tmp/reserve/tas-relecteur.json devant tas.mjs.
PAGE_OUTPUT=tmp/reserve/serie-executeur PAGE_SCALES=1 PAGE_RUNS=15 \
PAGE_VARIANTS="craft=craft-page,craft-aa=craft-page,reserve=craft-page@tmp/reserve/racine,solid=solid-page" \
node apps/framework-benchmark/page-lab.mjs
node $D/tas.mjs
node $D/rapport.mjs executeur
npx prettier --write $D/mesures/r0.json
```
