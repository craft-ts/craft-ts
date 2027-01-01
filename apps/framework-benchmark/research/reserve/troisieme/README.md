# Sonde d'une troisième façon de suspendre une vue gardée

Une sonde, pas une étape de mesure. Elle répond à une question : peut-on suspendre les effets d'une vue gardée (`keepAlive`) en les détachant de leurs sources au départ et en les rattachant au retour, au lieu de les laisser abonnés pendant l'absence ?

Verdict : la variante ne passe pas la règle écrite avant la sonde. La première écriture (`eb3682c1`) reste la version de référence.

Le récit, les règles et la décision sont dans `docs/plans/2026-12-25-moteur-2.md`.

## Ce que contient ce dossier

- `variante.diff` : la variante en entier, à appliquer sur `eb3682c1` (`git apply`). Elle n'est commitée nulle part ailleurs.
- `essais/` : les cinq essais du relecteur adverse qui la mettent en défaut, et leur configuration vitest. Ils se lancent avec deux variables : `ROOT`, l'arbre à essayer, et `SPEC`, le fichier d'essai. Chaque essai affiche la page sans l'option (`off`) puis avec (`on`).
- `mesures/` : trois séries courtes du banc (7, 9 et 7 passes), variantes `craft` (`main`), `reserve` (la variante) et `reserve-v1` (la première écriture). Elles indiquent, elles ne concluent pas.

## Ce qui a tenu

- Toute la suite passe (4 684 tests) et la page du banc s'affiche à l'identique sur 47 états.
- Le défaut connu de la première écriture a disparu, et les deux cas qui ont arrêté la seconde passent.
- Les essais des relecteurs précédents donnent les mêmes sorties avec et sans l'option.

## Les défauts trouvés par le relecteur

Aucun n'existe, sur les mêmes pages, ni avec la première écriture ni sans l'option.

| Essai                                     | Ce qui se passe                                                                                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `vue-ouverte-a-tort`, `texte-en-retard`   | Un composant qui vient d'être monté écrit une valeur ; l'écriture est perdue. Une vue reste ouverte alors que sa condition est fausse.          |
| `erreur-reportee`                         | Une erreur levée au retour d'une vue n'est pas levée tout de suite : elle ressort plus tard, sur une écriture sans rapport, qu'elle interrompt. |
| `nettoyage-perdu`                         | Le nettoyage d'un effet n'est jamais appelé quand l'effet est détruit pendant sa propre exécution.                                              |
| `memoire-retenue` (mineur, `--expose-gc`) | Un effet rejoué au retour retient l'ancienne valeur de ses sources tant que la vue vit.                                                         |

Le premier vient d'un choix de la variante : la condition d'un `ifNode`, son gabarit et le montage de son contenu tournent dans un seul effet du noyau, qui ignore une écriture sur ce qu'il vient de lire.

## Deux défauts de `main` rencontrés en chemin

Vérifiés sur `31c7d2db`, sans l'option :

- `vue-ouverte-a-tort` : dans les quatre configurations sans voisin fermé, la vue reste ouverte alors que sa condition est fausse.
- `nettoyage-perdu` : 12 configurations sur 64 perdent des nettoyages après la destruction de la page.

La première écriture les cache, parce qu'elle attend la fin de la publication. La variante redevient une page ordinaire, avec ces défauts.

## Les trois séries courtes

Médianes en ms : `main` / variante / première écriture.

| Opération          | Série 1 (7 passes)    | Série 2 (9 passes)    | Série 3 (7 passes)    |
| ------------------ | --------------------- | --------------------- | --------------------- |
| `mount`            | 100,2 / 103,6 / 99,5  | 107,5 / 113,2 / 120,5 | 96,6 / 108,1 / 110,6  |
| `theme`            | 2,60 / 3,15 / 3,10    | 3,05 / 3,30 / 3,60    | 2,60 / 3,05 / 3,15    |
| `tab`              | 7,75 / 8,55 / 7,30    | 8,60 / 9,20 / 8,85    | 8,15 / 8,80 / 7,55    |
| `tab-back`         | 11,95 / 2,50 / 1,10   | 15,30 / 3,00 / 1,25   | 13,20 / 2,55 / 1,10   |
| `filter`           | 2,40 / 2,25 / 1,30    | 2,70 / 2,70 / 1,55    | 2,50 / 2,40 / 1,35    |
| `unfilter`         | 8,50 / 1,80 / 0,95    | 9,90 / 2,15 / 1,05    | 8,25 / 1,85 / 0,90    |
| tas à la fin (Mio) | 12,93 / 13,76 / 14,03 | 12,94 / 13,76 / 14,03 | 12,93 / 13,76 / 14,03 |

Sur les 23 passes :

- au montage et au changement de thème, la variante est plus légère que la première écriture dans 12 passes sur 23 : aucun avantage établi ;
- le retour d'un onglet est plus lent que la première écriture dans 23 passes sur 23, environ 2,3 fois, et reste 4 à 5 fois plus rapide que `main` ;
- le gain de la première écriture sur `filter` disparaît, et `tab` passe au-dessus de `main` ;
- le tas est plus léger que la première écriture dans 23 passes sur 23.
