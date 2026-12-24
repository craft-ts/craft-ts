# Perfs web : journal des décisions

Branche `feat/perf-web`, base `453714898` (`fix/accroches-poc`). But : rapprocher craft-ts des performances de Solid sur le web, avec un compilateur optionnel.
Ordre : W0 → W3 étapes 1 à 4 → W1 → W2 → mesure cumulée → suite de W3 → W5 → W4 → W6.

## Protocole de mesure, écrit le 24 décembre 2026 avant la première série

### Deux relevés

| Relevé                      | Outil                                             | Quand                                    |
| --------------------------- | ------------------------------------------------- | ---------------------------------------- |
| Millisecondes, tas          | `page-lab.mjs` (page réaliste), `lab.mjs` (liste) | machine au calme, autres agents en pause |
| Millions d'instructions CPU | `cpu-lab.mjs` (page et liste)                     | à tout moment                            |

`cpu-lab.mjs` lit le compteur macOS du processus de la page. V8 y tourne sur un seul fil, avec un grand tas de départ : les nettoyages complets du tas n'y sont donc **pas** comptés. Ils se voient dans les millisecondes et dans la taille du tas. `load` compte le chargement du script, le montage et la première image.

### Règles

1. DOM comparés avant de chronométrer : `page-lab.mjs` (47 états, nombre d'instances par type) et `cpu-lab.mjs` (9 états de la liste).
2. Même Chromium, builds de production, versions dans un ordre alterné ou tiré au sort. Une version « témoin » (`craft-aa`) est la référence construite une deuxième fois.
3. Nombre de passes fixé ici, avant de lancer. Toutes les séries sont gardées, avec la charge au début et à la fin.
4. **Un écart en ms est retenu** si les trois conditions sont réunies :
   - charge (moyenne sur une minute) sous 6 au début de la série ;
   - témoin à moins de 3 % de la référence sur la même colonne ;
   - l'intervalle à 95 % de l'écart (`lab-stats.mjs`) exclut 0, et l'écart dépasse celui du témoin.
5. **Un écart en instructions est retenu** si son intervalle exclut 0 et s'il dépasse 1 % et l'écart du témoin.
6. Si une série en ms n'est pas retenue à cause de la charge ou du témoin, elle est refaite une fois. Ensuite, seules les instructions servent, et c'est dit.
7. Les critères en « % de moins sur la page » se jugent sur `mount`, échelle 1, `page-lab.mjs` : c'est la colonne des chiffres de novembre (39,2 / 26,5 / 9,3 ms). L'échelle 2, `remount` et les instructions sont donnés à côté. Si les ms ne sont pas retenues, le critère se juge sur `load` **et** `remount` en instructions, le moins bon des deux.
8. Un critère raté est dit et ne bouge pas.

### Séries de W0

- Versions : `craft` (base), `craft-aa`, `main` (`9af4b1552`, une seule fois), `solid`, et `vanilla` pour la liste.
- Page : 2 séries de 8 passes, échelles 1 et 2, 3 boucles d'actions par passe. **Référence reproductible** : les deux médianes de `mount` à moins de 5 % l'une de l'autre, pour `craft` et pour `solid`.
- Liste de 5 000 lignes : 1 série de 8 passes, 3 boucles.
- Instructions : 7 passes, page à l'échelle 1 et liste de 5 000 lignes.

## Décisions

1. **Pas de profil ni de tri des colonnes après coup** : toutes les colonnes sont publiées.
2. **`main` mesuré avec le même banc** : seules les bibliothèques changent (`git archive` dans `tmp/perf-lab/roots/main`).
3. **Réglage de `cpu-lab.mjs`** : en ne regardant que le témoin, `load` et `remount` oscillaient entre deux paliers (1 404 et 1 590, 417 et 484) selon le moment du nettoyage complet du tas. Grand tas de départ et nettoyage avant chaque relevé : le témoin est depuis à moins de 1 %, 2 % au pire sur `load`. Un essai à blanc d'une passe avait affiché les autres versions avant ce réglage ; il n'est pas retenu.

## W0 : référence

### Instructions CPU (24 décembre 2026, 7 passes, charge 15 à 18)

DOM identiques : page aux échelles 1 et 2 (47 états ; 1 735 et 3 259 instances de 55 types), liste de 5 000 lignes (9 états).

| Page, échelle 1, M instructions |    load | toggle-one | counter | filter | sort |   tab | theme | remount |
| ------------------------------- | ------: | ---------: | ------: | -----: | ---: | ----: | ----: | ------: |
| craft                           | 1 399,5 |        8,1 |     4,2 |   65,8 | 12,9 | 142,4 |  28,6 |   417,5 |
| craft-aa                        | 1 396,0 |        8,1 |     4,2 |   65,9 | 12,9 | 142,2 |  28,5 |   418,0 |
| main                            | 1 390,6 |        7,8 |     4,2 |   63,8 | 12,9 | 137,9 |  28,5 |   399,9 |
| solid                           |   811,5 |        7,2 |     7,0 |   22,2 | 15,0 |  30,1 |  15,7 |   101,8 |

| Liste de 5 000, M instructions |    load | update-one | update-tenth | reverse | filter |
| ------------------------------ | ------: | ---------: | -----------: | ------: | -----: |
| craft                          | 1 919,8 |       19,4 |         45,4 |   178,3 |  310,8 |
| craft-aa                       | 1 920,9 |       19,5 |         45,4 |   178,3 |  311,1 |
| main                           | 1 910,5 |       19,4 |         45,1 |   178,8 |  314,8 |
| solid                          | 1 103,8 |       91,9 |        109,7 |   204,3 |  227,7 |
| vanilla                        |   565,5 |       15,4 |         16,7 |    75,2 |   47,4 |

- Remontage de la page : craft-ts demande 4,1 fois les instructions de Solid.
- Coût des corrections de la base face à `origin/main` : +4,4 % au remontage, +3 % sur `filter` et `tab`, sous le seuil de 1 % au chargement.
- Le retard de craft-ts est au montage. Sur cette liste, modifier une ligne lui coûte moins qu'à Solid, dont la version compare toute la liste dans un store : ce banc ne reproduit donc pas l'écart « une ligne » 5,0 contre 0,22 ms vu face à Blood. À reprendre dans W5 avec le banc d'origine.
