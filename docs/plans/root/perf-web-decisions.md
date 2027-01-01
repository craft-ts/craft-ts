# Perfs web : journal des décisions

Branche `feat/perf-web`, base `453714898` (`fix/accroches-poc`). But : rapprocher craft-ts des performances de Solid sur le web, avec un compilateur optionnel.
Ordre : W0 → W3 étapes 1 à 4 → W1 → W2 → mesure cumulée → suite de W3 → W5 → W4 → W6.

> **Correction du 24 décembre 2026, 20 h 40 : Solid était mesuré avec sa version de développement.** `NODE_ENV=development` était posé dans le terminal, et Vite prenait `solid-js/dist/dev.js`. Les constructions craft-ts sont identiques octet pour octet dans les deux modes : tous les écarts craft contre craft restent valables. Les rapports à Solid ci-dessous sont corrigés ; les valeurs brutes « solid » des tableaux d'origine, en instructions comme en ms, sont celles de sa version de développement. Valeurs de production : voir « Solid en production ».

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

### Lecture de l'étape 4 de W3, écrite avant toute mesure du compilateur

La règle et le seuil de −30 % ne changent pas : si le chargement les fait échouer, le critère est raté.

Le chargement contient une part que le compilateur ne peut pas réduire : Solid en demande lui-même environ 805 M d'instructions, contre 1 399 M pour craft-ts. À −30 %, il faudrait combler environ 70 % de l'écart avec Solid au chargement, contre 40 % au remontage (418 M contre 102 M).

Le rapport publie donc séparément, pour le chargement et pour le remontage : la baisse en %, et la part de l'écart avec Solid comblée, soit (craft − craft compilé) / (craft − Solid), avec les trois variantes prises dans la même série. Si les deux chiffres mènent à des décisions différentes, le coordinateur écrit au chef du chantier avant d'arrêter le compilateur.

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

- Remontage de la page : craft-ts demande **5,3 fois** les instructions de Solid en production (4,1 fois sa version de développement).
- Coût des corrections de la base face à `origin/main` : +4,4 % au remontage, +3 % sur `filter` et `tab`, sous le seuil de 1 % au chargement.
- Le retard de craft-ts est au montage. Sur cette liste, modifier une ligne lui coûte moins qu'à Solid, dont la version compare toute la liste dans un store : ce banc ne reproduit donc pas l'écart « une ligne » 5,0 contre 0,22 ms vu face à Blood. À reprendre dans W5 avec le banc d'origine.

Deuxième série d'instructions sur la page (24 décembre, 19 h 18) : `load` 1 399,4 et `remount` 417,9 pour craft-ts, 801,2 et 101,9 pour Solid. L'écart avec la première série est de 0,1 % au plus pour craft-ts, 1,3 % pour Solid.

### Millisecondes (24 décembre 2026, 19 h 09 à 19 h 17, 8 passes par série)

Autres agents en pause. Restaient actifs, sans y toucher : `jj` (un cœur entier), le Chrome de Romain (0,6 cœur), WindowServer et, au début, l'indexation Spotlight.

| Série de la page     | Charge au départ | craft-ts, `mount` |          témoin |     Solid | Retenue ?    |
| -------------------- | ---------------: | ----------------: | --------------: | --------: | ------------ |
| 1, échelle 1         |             18,3 |             45,15 |  46,25 (+2,4 %) |     11,15 | non : charge |
| 1, échelle 2         |             18,3 |              62,8 |  64,45 (+2,6 %) |     15,25 | non : charge |
| 2, échelle 1         |              4,8 |         **44,85** |   46,0 (+2,6 %) | **11,15** | **oui**      |
| 2, échelle 2         |              4,8 |             70,65 |   66,0 (−6,6 %) |      16,1 | non : témoin |
| 1 refaite, échelle 1 |              5,0 |             55,65 | 48,15 (−13,5 %) |      12,7 | non : témoin |
| 1 refaite, échelle 2 |              5,0 |             76,65 |  68,1 (−11,2 %) |      16,4 | non : témoin |

- **Critère de référence reproductible : raté en ms.** Les deux séries lancées à une charge admise donnent 44,85 et 55,65 ms, soit 24 % d'écart pour 5 % permis. La règle n'autorise pas de troisième essai.
- **La référence qui sert de base est donc en instructions**, reproduite à 0,1 % près. Les ms de la série 2 à l'échelle 1 restent la seule valeur retenue : craft-ts vaut 4,0 fois Solid au montage et 3,9 fois au remontage (21,45 contre 5,45), Solid étant en version de développement : rapports sous-estimés, non remesurés en ms.
- `main` en ms sur la page : aucune série retenue. Son écart se lit en instructions.
- Une charge faible ne suffit pas à garantir des ms stables sur cette machine : le témoin décide.

| Liste de 5 000 lignes, ms (charge 5,8) | mount | update-one | update-tenth | reverse | filter | restore | tas, Mio |
| -------------------------------------- | ----: | ---------: | -----------: | ------: | -----: | ------: | -------: |
| craft                                  |  66,6 |       1,15 |         3,45 |   12,35 |    8,3 |    23,8 |    30,95 |
| craft-aa                               |  67,8 |        1,1 |         3,45 |   12,45 |    8,3 |   23,85 |    30,95 |
| main                                   |  66,6 |        1,1 |         3,45 |    12,3 |    7,8 |    18,7 |    29,48 |
| solid                                  |  23,4 |        4,5 |          5,6 |   11,55 |    7,2 |    17,4 |    12,91 |
| vanilla                                |  6,85 |        1,1 |          1,4 |    6,55 |   2,85 |     3,4 |     1,88 |

Écarts retenus : montage 2,8 fois Solid en version de développement (témoin +1,8 %) ; tas 2,4 fois. Non remesurés en production. `update-one` n'est pas retenu (témoin −4,3 %). `restore` : `main` −21,4 % [−26,9 ; −0,9], alors que les instructions de `filter` + retour ne montrent pas cet écart (+1,3 %) : à regarder du côté du nettoyage du tas, sans conclure ici.

Tas de la page après montage, échelle 1 : craft-ts 11,71 Mio, `main` 11,21, Solid 3,40.

## W3, étapes 1 à 3

### Étape 1 : balises compilées

1. **Référence avant correctif** : `libs/component`, 105 fichiers et 1 315 tests (le plan en annonçait 104 et 1 313). Même total avec le moteur modifié.
2. **Relecture de `release` face à `destroy`** : mêmes libérations dans le même ordre. Phase asynchrone, dialogue et directives n'existent pas sur une balise compilée (formes refusées). Rien à changer.
3. **Relecture de `adopt` face à `patch`** : un écart corrigé. `adopt` recalculait l'emplacement `asyncSlot` à partir de la classe courante, alors que le moteur usuel fige au montage le contexte des descendants. Avec une classe réactive changée avant l'adoption, un indicateur ajouté ensuite retenait les données au lieu de les recouvrir. L'emplacement est maintenant mémorisé au montage.
4. **Quatre tests ajoutés au lieu de trois** : l'emplacement `asyncSlot` en a deux (celui du plan et celui de l'écart ci-dessus), soit 14 tests dédiés.
5. **Erreur pendant le montage** : une exception métier prise par un `catch` n'interrompt pas le montage, la frontière est rappelée. Le test masque la source (`showSource: false`) : en la montrant, les adresses de rejeu sont « ambiguës » dès le moteur usuel, entre la source et le repli. Ce point du moteur usuel n'est pas traité ici.
6. **Lockfile** : seule la ligne de `magic-string` est ajoutée. `npm install` élaguait aussi des paquets `@emnapi` sans rapport.

### Étape 2 : toute la suite des composants, compilée

1. **Même total qu'à l'étape 1** : 105 fichiers, 1 315 tests verts. 94 fichiers transformés, 1 346 balises compilées, 210 refusées (187 pour « argument unique ambigu »).
2. **La suite passe bien par le montage compilé** : en faisant lever `mountElement`, 580 tests échouent.
3. **Contrôle par décalage d'index** (puis annulé) : 8 des 14 tests dédiés échouent, mais **aucun** des 1 315 tests de la suite compilée. Les adresses de rejeu des balises compilées ne sont donc protégées que par `compile-tags.spec.ts`.
4. **Oxlint** : la règle de frontières Nx est coupée pour `vitest.compiled.config.ts` et `compile-tags.spec.ts`, qui importent le moteur par chemin relatif.
5. **CI** : `test-compiled` est ajoutée à la commande `nx affected` existante.

### Étape 3 : la page de référence compilée

1. **DOM identiques dans Chromium** (`PAGE_CHECK=only`, variantes craft, craft+tags, solid) : 47 instantanés ; 1 735 instances de composants à l'échelle 1, 3 259 à l'échelle 2, de 55 types.
2. **Balises de `craft-page`** : 66 compilées, 4 refusées. La liste (`src/craft/main.ts`) en ajoute 3, sans refus.
3. **Liste** (`CPU_CHECK=only`, 5 000 lignes) : 3 variantes identiques sur 9 instantanés.
4. **Le moteur compilé est livré même sans le plugin** : `mount-node.ts` importe `compiled-tag.ts`, donc le bundle d'une application non compilée contient `mountElement` et `adopt`. Le comportement ne change pas ; le poids ajouté n'a pas été mesuré.

## W3, étape 4 : instructions CPU (24 décembre 2026, 7 passes)

Vérifié avant : suites relancées par le coordinateur (14, 1 315 et 1 315 tests), types, DOM identiques sur la page (échelles 1 et 2) et la liste. Les variantes sont prises dans la même série ; `base` est `870d7d375`, avant le compilateur.

| M d'instructions  |   craft | témoin A/A | craft compilé |    base |   Solid |
| ----------------- | ------: | ---------: | ------------: | ------: | ------: |
| Page, chargement  | 1 404,1 |    1 408,5 |       1 392,8 | 1 399,9 |   809,3 |
| Page, remontage   |   416,9 |      416,7 |         416,9 |   418,2 |   101,8 |
| Liste, chargement | 1 923,0 |    1 924,4 |       1 917,0 | 1 919,4 | 1 103,3 |

| Craft compilé face à craft | Baisse | Intervalle à 95 % | Part de l'écart avec Solid comblée |
| -------------------------- | -----: | ----------------- | ---------------------------------: |
| Page, chargement           |  0,8 % | −1,0 à −0,5 %     |                              1,9 % |
| Page, remontage            |  0,0 % | −0,3 à +0,3 %     |                              0,0 % |

- **Aucun gain retenu au montage** (règle : plus de 1 %). Les deux chiffres vont dans le même sens : moins de 10 %.
- **Interactions** : onglets −2,9 %, `toggle-one` +3,5 % (sous les 5 % de régression), le reste sous 1 %.
- **Ce n'est pas un défaut de couverture** : sur une copie instrumentée, 2 521 des 2 579 éléments sont montés par un plan, au chargement comme au remontage.
- **Coût sans le plugin** : le morceau commun de la page passe de 63 078 à 64 705 octets gzip (+1,6 ko, +2,6 %).

### Millisecondes et décision (24 décembre 2026, 19 h 40 à 19 h 44, 15 passes)

Charge au départ 5,86. Restaient actifs, sans y toucher : `jj` (lancé par `notre serve`), le Chrome de Romain, WindowServer et la mise à jour de Logi Options.

| Page, échelle 1 | craft | témoin A/A | craft compilé | Solid | Compilé face à craft (95 %) |
| --------------- | ----: | ---------: | ------------: | ----: | --------------------------- |
| Montage, ms     |  45,4 |       45,0 |          43,9 |  11,0 | −3,3 % [−5,8 ; +3,3]        |
| Remontage, ms   |  21,6 |       21,7 |          21,8 |   5,5 | +0,9 % [−2,3 ; +5,9]        |

- **Série retenue à l'échelle 1** : charge sous 6, témoin à −0,9 % et +0,5 %. L'écart du montage compilé n'est pas démontré, son intervalle contient 0. À l'échelle 2, les intervalles sont trop larges pour conclure (témoin de −15,9 à +18,7 % au montage).
- **Critère de −30 % : raté, et moins de 10 %.** Les ms et les instructions sont d'accord. La compilation balise par balise est arrêtée, l'étape 5 est sautée.
- **Retrait** : le montage compilé et le plugin sont retirés de la branche par un commit de retrait. Le code reste dans `20883d4f9` (moteur, plugin, tests), `432a33313` (suite des composants compilée, CI) et `31de4f58f` (banc de page).
- **Leçon** : créer les balises n'est pas le poste coûteux. La page a 1,4 élément par plan ; le coût est dans l'instance de composant. W1 commence par le chiffrer.

## W1 : profil chiffré du remontage (24 décembre 2026, 5 passes, instructions)

**Méthode.** Une copie de `libs` hors Git reçoit un interrupteur par poste, fixé à la compilation. Chaque variante retire un poste et rend le même DOM (instantané comparé après les remontages). Ces copies cassent des fonctions (mises à jour, rejeu, nettoyage) : elles donnent une **borne haute**, pas un gain promis. Page à l'échelle 1. Référence 430,8 M, témoin A/A à +0,1 %, Solid 102,8 M : **328 M d'écart**.

### Un poste retiré à la fois

| Poste retiré                                     |   Remontage | Intervalle à 95 % | Chargement |
| ------------------------------------------------ | ----------: | ----------------- | ---------: |
| Entrées : cellule par entrée, `Proxy`, coquilles | **−10,1 %** | −10,6 à −9,7      |     −3,8 % |
| Effets de liaison (l'évaluation reste)           |  **−6,6 %** | −7,0 à −6,4       |     −2,2 % |
| Injecteur par instance                           |  **−6,2 %** | −6,5 à −5,6       |     −1,7 % |
| Registre : effets suivis, étiquettes, cibles     |      −2,4 % | −2,7 à −2,1       |     −0,8 % |
| Portée asynchrone et contexte par rendu          |      −1,5 % | −1,7 à −1,0       |     −0,1 % |
| Adresses de rejeu                                |      −1,3 % | −1,8 à −1,0       |     +0,1 % |
| Contexte et identité par nœud                    |      −1,2 % | −1,8 à −1,0       |     −0,5 % |
| Effet du corps de composant                      |      −1,0 % | −1,3 à −0,8       |     −0,6 % |
| Injecteur par passe du corps                     |      −0,3 % | −0,7 à 0,0        |     −0,1 % |
| Contexte d'injection ouvert par effet            |      −0,2 % | −0,5 à +0,3       |      0,0 % |

### Les postes ne s'additionnent pas

| Cumul retiré                                        | Remontage, M |       Écart |
| --------------------------------------------------- | -----------: | ----------: |
| Entrées seules                                      |        385,5 |     −10,1 % |
| Les deux injecteurs                                 |        400,8 |      −6,6 % |
| Entrées et injecteurs                               |        319,6 | **−25,5 %** |
| Les huit postes hors effets (3 passes)              |        288,0 |     −33,1 % |
| Les mêmes, plus les deux sortes d'effets (3 passes) |        275,7 |     −36,0 % |
| Prototype « composants légers » non commité         |        370,5 |     −13,6 % |

La cause est le ramasse-miettes. Avec une jeune génération de 512 Mo, donc presque sans collecte, la référence descend à 320,4 M et Solid à 91,6 M ; entrées et injecteurs ensemble ne gagnent alors plus que 11,7 %. La collecte suit un seuil : passer sous une certaine quantité d'objets survivants rapporte plus que la somme des postes.

### Répartition des 328 M

| Part de l'écart                         | M d'instructions | Nature du chiffre |
| --------------------------------------- | ---------------: | ----------------- |
| Ramasse-miettes (110 contre 11)         |       environ 99 | mesuré            |
| Les dix postes ci-dessus, hors collecte |       environ 58 | mesuré            |
| Reste, hors collecte (263 contre 92)    |      environ 171 | mesuré en bloc    |

Le reste n'a pas été séparé par neutralisation. Le temps propre du profil, reporté sur les 263 M encore dépensés par craft, donne un ordre de grandeur : DOM natif 55, balises (propriétés, enfants) 53, générateurs et services 29, code du composant 29, code de la page 22, listes 6, signaux 5, non attribué par le profileur 60. Le nettoyage pèse environ 33 M dans la référence, à cheval sur ces familles : sa neutralisation (−0 %) n'est pas exploitable, car ce qui n'est plus libéré coûte en collecte.

### Ce dont la page se sert vraiment (comptage au chargement)

- **1 735 instances, 2 536 entrées.** Aucune passe du corps n'a créé quoi que ce soit : 1 735 injecteurs de passe ne servent à rien.
- **1 734 injecteurs d'instance sur 1 735** ne déclarent aucun fournisseur propre et n'ont résolu que `HostTagList`, donc le nom pour le registre.
- **Environ 2 950 effets de liaison.** Avec les cellules d'entrée, presque tous dépendent d'un signal. Avec des entrées lues directement, environ 2 250 n'ont **aucune** dépendance : ils ne pourraient jamais se relancer d'eux-mêmes. Seul un nouveau passage du parent peut changer leur valeur.

### Lecture

- Le registre, les adresses de rejeu et le contexte par effet pèsent peu : les garder coûte environ 4 %.
- Le gain de W1 est dans les entrées, l'injecteur et les effets sans dépendance, **ensemble**.
- W1 seul ne peut pas atteindre Solid : tout retirer laisse 276 M, soit 3,2 fois Solid en production.

### Critères de W1 (fixés par le chef du chantier avant le code)

1. Moteur d'abord, sans compilateur : injecteurs d'instance et de passe créés à la première demande, nom du registre lu sans injecteur, ordre des `onDestroy` inchangé. Les entrées ensuite.
2. Un critère par poste, plus un critère sur l'ensemble cumulé, mesuré après chaque étape, avec les Mo alloués par remontage.
3. **Ensemble de W1 : au moins −20 % au remontage, sans régression de plus de 2 % au chargement ni sur aucune interaction.** Sous 10 % : pas retenu. Entre les deux : on garde les postes qui paient, et on le dit. Ce critère remplace « 10 % sur la page ».
4. Le compilateur « qui choisit » n'est retenu que s'il ajoute un gain mesuré au moteur seul déjà allégé.
5. Registre et rejeu gardés.

## Plancher atteignable (24 décembre 2026, 5 passes, instructions)

**Méthode.** La même page, dans des versions de plus en plus proches de la vraie. DOM final identique pour toutes (instantané comparé). Les témoins sans mise à jour ne reproduisent que le montage et le démontage. Référence 430,2 M, témoin A/A à 0,0 % au remontage, Solid 103,0 M en version de développement, 86,5 M en production (colonne « Face à Solid »). Les Mo alloués sont lus sans aucune collecte.

| Version de la page                                                     | Remontage, M | Face à Solid | Mo alloués |
| ---------------------------------------------------------------------- | -----------: | -----------: | ---------: |
| DOM écrit à la main                                                    |         42,6 |          0,5 |        0,1 |
| Solid en production (série du 24 décembre, 20 h 31)                    |         86,5 |          1,0 |        3,1 |
| Balises craft, valeurs fixes, un seul composant                        |        117,2 |          1,4 |        3,1 |
| Les mêmes, 4 020 liaisons par fonction simple                          |        146,2 |          1,7 |        5,8 |
| Les mêmes, 4 020 liaisons par générateur                               |        177,2 |          2,0 |        7,5 |
| Vraie page sans composants (corps recopiés), services résolus une fois |        223,5 |          2,6 |        8,6 |
| Vraie page sans composants                                             |        245,3 |          2,8 |        9,6 |
| Vraie page, services résolus une fois                                  |        410,2 |          4,7 |       16,4 |
| Vraie page                                                             |        430,2 |          5,0 |       17,3 |

### Où va l'écart

| Part du remontage                                                 | M environ | Obtenu par                                   |
| ----------------------------------------------------------------- | --------: | -------------------------------------------- |
| Composants, tout compris (collecte incluse)                       |       185 | vraie page moins vraie page sans composants  |
| Balises : décrire puis interpréter                                |        75 | balises fixes moins DOM à la main            |
| Code de la page, listes, conditions, lecteurs `pluck` et `derive` |        62 | reste, non séparé                            |
| DOM natif, données comprises                                      |        43 | mesuré                                       |
| Effets de liaison                                                 |        21 | 7,2 k par liaison, rapporté à 2 950 liaisons |
| Générateurs des liaisons                                          |        23 | 7,7 k par liaison, rapporté à 2 950 liaisons |
| Lecture `yield* Service.membre()`                                 |        22 | page sans composants, avec et sans           |

Ces parts sont des différences entre versions. Le ramasse-miettes suit un seuil, donc elles valent à quelques M près et dépendent de l'ordre des retraits.

### Ce qu'un compilateur pourrait laisser au mieux

DOM écrit en direct, composants fondus, vraies liaisons craft (effet suivi par le registre et générateur) :

| Liaisons gardées                          | Service résolu une fois | Résolu à chaque lecture |
| ----------------------------------------- | ----------------------: | ----------------------: |
| 700 (celles qui peuvent vraiment changer) |                    69,8 |                   104,9 |
| 2 950 (toutes)                            |                   113,3 |                   254,9 |

Ce témoin n'a ni listes, ni conditions, ni code de page : c'est un plancher, pas une prévision. En y ajoutant les 62 M de ce poste, on arrive vers 130 M, soit environ 1,5 fois Solid (estimation par addition, non mesurée).

### Verdict sur l'objectif de 1,8 fois Solid (alors 185 M au remontage, 156 M face à Solid en production)

- **Impossible avec le moteur seul tel que ses balises fonctionnent** : même sans aucun composant, il reste 223 à 245 M, soit 2,6 à 2,8 fois Solid.
- **Les générateurs ne l'empêchent pas** : environ 23 M.
- **Réaliste seulement avec un compilateur qui fond les petits composants dans leur parent et écrit le DOM en direct.** La compilation balise par balise ne pouvait pas le montrer : 1,4 élément par plan, avec toutes les instances conservées.
- L'objectif n'est pas modifié.

### Découverte : lire un service depuis une liaison

`yield* Service.membre()` demande environ 50 k instructions de plus qu'un lecteur déjà résolu, contre 7 k pour un effet de liaison. Sur la vraie page, résoudre les services une seule fois donne **−4,6 % au remontage** (intervalle −5,1 à −4,2) et −2,8 % au chargement. C'est une borne haute obtenue en réécrivant la page. Le moteur doit pouvoir s'en approcher sans changement d'écriture : poste ajouté au plan de W1.

## Cible de W3 révisée (décision du chef du chantier)

1. W1 garde son critère. Le poste « service résolu une seule fois » est accepté, avec des tests : un service fourni plus bas dans l'arbre, remplacé par le registre ou libéré avec sa route n'est jamais lu depuis une résolution périmée.
2. W3 devient un compilateur qui fond les petits composants dans leur parent et écrit le DOM en direct, après W1 et W2.
3. **Preuve avant l'outil** : la sortie qu'il produirait pour la vraie page est d'abord écrite à la main, hors Git, listes, conditions et code de page compris. **Seuil : 185 M ou moins au remontage.** Au-dessus, le compilateur n'est pas construit. Mesure refaite ensuite sur la base allégée par W1.
4. Cette sortie garde registre, rejeu, sessions enregistrées, `onDestroy`, erreurs, services fournis par un composant et hydratation SSR. Ce qui n'est pas conservable est listé, avec la règle qui fait renoncer à fondre le composant. La part de composants fondables est donnée pour la page et pour `apps/demo`.

## Solid en production (24 décembre 2026, 5 passes, instructions)

| Page, M |    load | toggle-one | counter | filter | sort |   tab | theme | remount |
| ------- | ------: | ---------: | ------: | -----: | ---: | ----: | ----: | ------: |
| craft   | 1 400,7 |        8,1 |     4,2 |   66,0 | 12,9 | 142,2 |  28,5 |   417,6 |
| solid   |   795,0 |        7,7 |     7,5 |   19,0 | 15,6 |  25,9 |  17,5 |    78,9 |

| Liste de 5 000, M |    load | update-one | update-tenth | reverse | filter |
| ----------------- | ------: | ---------: | -----------: | ------: | -----: |
| craft             | 1 916,6 |       19,5 |         45,4 |   178,1 |  310,4 |
| solid             |   981,3 |       91,6 |        109,3 |   205,2 |  208,3 |

- Rapports : 1,76 au chargement et **5,3 au remontage** de la page ; 1,95 au chargement de la liste.
- **L'objectif de 1,8 fois se lit désormais face à Solid en production.**
- `cpu-lab.mjs`, `page-lab.mjs` et `lab.mjs` refusent maintenant de démarrer sans `NODE_ENV=production`, puis relisent le mode et les modules du résultat construit.

## Prototype : composants fondus à la main (24 décembre 2026)

Sources, règle et mesures : `apps/framework-benchmark/research/compilateur-fusion`.

| Remontage de la page                     |     M | Face à Solid (production) | Mo alloués |
| ---------------------------------------- | ----: | ------------------------: | ---------: |
| moteur de départ                         | 429,9 |                       5,0 |      17,34 |
| fusion prudente, retenue comme référence | 132,3 |                  **1,53** |       4,71 |
| Solid                                    |  86,5 |                       1,0 |       3,07 |

- Mesures prises par le relevé avec Mo alloués, dont les valeurs diffèrent un peu de `cpu-lab.mjs`.
- La fusion la plus poussée demandait 117,3 M, 2,85 Mo. La version prudente rend le même DOM, les mêmes adresses de rejeu et les mêmes effets de registre sur 32 étapes.
- Poids JS de la page compressé : 74,1 ko pour craft-ts, 78,4 ko avec la fusion prudente (+6 %).

### Couverture, avec une règle écrite avant le comptage

| Composants                                     |             Fondables |                                                                  Hôtes compilables, levées prévues comprises |
| ---------------------------------------------- | --------------------: | -----------------------------------------------------------------------------------------------------------: |
| page de mesure                                 |      56 sur 60 (93 %) |                                                                                                   non compté |
| `apps/demo`                                    | 16 sur 119 (**13 %**) |                         27 % ; 58 % avec `heading` ; 72 % avec liens du routeur, racines et enfants calculés |
| une application réelle, lue sans rien y écrire |  11 sur 60 (**18 %**) | 42 % ; 47 % avec `heading` et `headingSection` ; 57 % avec les appels externes ; 65 % avec plusieurs racines |

Raisons de refus dans l'application réelle : services fournis (33), composants sans parent (29), appel externe non prouvé (12), plusieurs racines (9), `headingSection` (7), contenu projeté (6).

### Décisions du chef du chantier

1. Le compilateur qui fond les composants **n'est pas construit** : la règle demandait au moins 30 % de couverture, elle n'est pas assouplie.
2. W1, puis W2. Les hôtes compilés viennent ensuite, écrits à la main avant tout outil. Il faut **les deux** : au moins −30 % d'instructions au remontage face au moteur allégé, et au moins 50 % des composants d'`apps/demo` couverts, coût de `heading` compris.
3. Ils passent derrière tout poste qui rapporte plus sur les routes réelles.
4. 550 effets de plus au registre sont acceptables, avec un rejeu croisé entre les deux versions.

## W1, étape 1 : injecteurs créés à la demande (`c09c63d55`)

| Page                     | témoin A/A |                  étape 1 |
| ------------------------ | ---------: | -----------------------: |
| load                     |      0,0 % |                   −0,4 % |
| toggle-one               |     +0,4 % |                   +0,9 % |
| counter                  |     −0,2 % |                   −0,1 % |
| filter                   |      0,0 % |              **−16,2 %** |
| sort                     |     +0,1 % |                   −0,1 % |
| tab                      |     +0,2 % |              **−14,9 %** |
| theme                    |      0,0 % |                   +1,1 % |
| remount                  |     −0,1 % | **−4,7 %** [−5,2 ; −4,5] |
| Mo alloués par remontage |      17,34 |                    16,12 |

- 7 passes ; deux autres séries donnent −5,2 % au remontage. Liste : de −0,9 à +0,4 %.
- Objectif de −4,5 % atteint, aucune perte de plus de 2 % : **étape gardée**.
- Contrôles du coordinateur : diff relu, core 2 643 tests verts, component 1 329, DOM, adresses, numéros et 5 107 effets de registre identiques sur 32 étapes. Budget de types passé par l'agent, non relancé par le coordinateur.
- Réserve levée le 25 décembre : l'effet de rendu s'arrête maintenant après tous les rappels de l'injecteur, mais une application ne le voit pas. **Commit gardé, ordre fixé par un test.**
  - Même test sur les deux versions : un `onDestroy` qui écrit un état lu par le corps ne le relance pas. Le corps s'exécute une seule fois, que la vue ou l'injecteur soit détruit. Les `onDestroy` passaient déjà avant l'arrêt de l'effet quand l'injecteur est détruit directement.
  - Raison : le corps sort aussitôt si son injecteur est en cours de destruction. Cette garde existait avant le commit.
  - Seul un rappel interne (`ɵonDestroy`) enregistré après le montage voit la différence : l'effet y est encore actif, il ne l'était plus avant.

## Routes réelles d'`apps/demo` (24 décembre 2026, production, 5 passes)

`/counter` (petite) et `/herbier` (la plus chargée des 42) ont été choisies avant toute mesure.

| M d'instructions      | `/counter` | étape 1 | `/herbier` | étape 1 |
| --------------------- | ---------: | ------: | ---------: | ------: |
| chargement à froid    |      903,4 |  +0,1 % |    1 274,3 |   0,0 % |
| aller-retour de route |      148,3 |  +0,4 % |      245,2 |  +0,3 % |
| interaction           |        7,4 |  −0,1 % |        9,1 |  +0,9 % |

- Témoin A/A : ±0,1 %, ±1,3 % sur l'interaction. **L'étape 1 n'apporte aucun gain visible sur ces routes.**
- Bases : page vide 22 M ; HTML et CSS sans JavaScript 100 M.
- Poids compressé : 48 et 49 fichiers JS pour 191 et 195 ko ; un fichier CSS de 113 ko (648 ko brut).

| Temps CPU du fil principal (trace, version minifiée) | `/counter`, chargement | `/counter`, aller-retour | `/herbier`, chargement | `/herbier`, aller-retour |
| ---------------------------------------------------- | ---------------------: | -----------------------: | ---------------------: | -----------------------: |
| JS exécuté, appels DOM compris                       |                   34 % |                     45 % |                   24 % |                     25 % |
| JS lu et compilé                                     |                   19 % |                      0 % |                   11 % |                      0 % |
| style, mise en page, dessin                          |                   23 % |                     36 % |                   45 % |                     58 % |

Une première répartition, faite sur une construction de développement, était fausse. Elle n'est pas reprise ici.

### Décisions du chef du chantier

1. Étape 1 gardée. Étapes 2 et 3 : mêmes critères. Les étapes 4 et 5 attendent son accord après leur mesure.
2. En parallèle, chiffrer sur `/counter` le gain maximal de chaque poste en le retirant : `libs/style` au chargement, JavaScript jamais exécuté, regroupement des fichiers, CSS limité à la route, injection, état et générateurs. Séparer ce qui vient de craft-ts et de la démo.
3. Témoin à ajouter : la même petite application écrite avec Solid, en production.
4. Un seul processus lourd à la fois. Pas de mesure au-dessus d'une charge de 10, sauf témoin A/A stable.

## W1, étapes 2 et 3 : essayées, puis retirées

Étape 2 (`d9afacb18`) : un effet de rendu sans dépendance rend son nœud au noyau. Étape 3 (`7ae060bca`) : les entrées sont lues dans des cases, sans signal. Écart avec le moteur d'avant W1, en instructions CPU, 7 passes :

| Page                     | témoin A/A |    étape 1 | étapes 1+2 | étapes 1+2+3 |
| ------------------------ | ---------: | ---------: | ---------: | -----------: |
| load                     |     −0,2 % |     −0,5 % |     +0,2 % |       +0,9 % |
| toggle-one               |     −0,1 % |     +0,5 % |     +0,8 % |   **+6,8 %** |
| counter                  |     −0,2 % |      0,0 % |      0,0 % |       +0,7 % |
| filter                   |      0,0 % |    −16,2 % |     −0,8 % |       +3,0 % |
| sort                     |     −0,2 % |      0,0 % |     +0,6 % |       +0,6 % |
| tab                      |      0,0 % |    −15,3 % |     −2,1 % |       +0,6 % |
| theme                    |     +0,3 % |     +1,1 % |     +1,0 % |       +2,5 % |
| remount                  |     −0,1 % | **−5,3 %** |     −4,2 % |   **+2,1 %** |
| Mo alloués par remontage |      17,34 |      16,12 |      16,32 |        16,98 |

- Liste de 5 000 lignes, étapes 1+2+3 : `update-tenth` +4,7 %, `filter` +3,4 %, `reverse` +1,1 %.
- Charge de la machine : 23 au départ, au-dessus de la limite de 10. Série gardée car le témoin A/A est stable (remontage −0,1 % [−0,6 ; +0,4]). Une seconde série de 3 passes va dans le même sens.
- DOM, effets et registre identiques sur 32 étapes : le comportement était bon, seul le coût ne l'était pas. Les deux routes réelles n'ont pas été mesurées pour ces étapes.
- **Cause probable, non prouvée** : chaque lecture d'entrée crée un lien et un ensemble de lecteurs, alors que le plan prévoyait une première lecture gratuite. Ces objets coûteraient plus que les effets économisés.

### Verdict de W1

Objectif de −20 % au remontage **manqué** ; cumul sous le seuil d'abandon de 10 %. Étapes 2 et 3 annulées par `9eab99e22` et `a612ef965`, sans correction tentée. Étapes 4 et 5 abandonnées. L'étape 1 reste, acceptée séparément, bien qu'elle soit elle aussi sous 10 % et invisible sur les deux routes réelles.

### Ce que W1 apprend

1. Retirer des objets ne suffit pas : le mécanisme qui les remplace a son propre coût, et il peut le dépasser.
2. Les −18 % visés en cumul étaient une estimation du plan, pas la mesure d'un code complet.
3. Un gain sur la page de mesure ne se voit pas forcément sur une route réelle : l'étape 1 en est l'exemple.
4. **W2 part de la même idée** (moins d'objets par instance). Avant tout code, il lui faudra une sortie écrite à la main et mesurée.

5. Le budget de types est fragile, d'après l'agent qui a codé ces étapes : une simple méthode ajoutée au cœur faisait passer `app-providers` de 1 864 à 3 228 instanciations par niveau. À contrôler à chaque étape de W2.
6. Le même agent désigne l'ensemble de lecteurs gardé par chaque case comme premier point à alléger. Cela appuie la cause probable, sans la prouver.

## Postes de `/counter` et témoin Solid (production, 5 passes)

| M d'instructions      | craft-ts | Solid | rapport |
| --------------------- | -------: | ----: | ------: |
| chargement à froid    |      908 |   350 |   2,6 × |
| aller-retour de route |      149 |    73 |   2,0 × |
| interaction           |      7,6 |   7,1 |   1,1 × |

| Chargement à froid, en M         |  craft-ts | Solid |
| -------------------------------- | --------: | ----: |
| page statique (HTML, CSS, rendu) |       324 |   324 |
| JS lu et compilé                 |       190 |    19 |
| modules évalués, puis démarrage  | 205 + 188 |     7 |

| Poste retiré                      | gain maximal au chargement |
| --------------------------------- | -------------------------: |
| `libs/style` réduit à ses valeurs |                    −19,0 % |
| fichiers regroupés (47 vers 10)   |                     −4,7 % |
| JavaScript jamais exécuté         |                     −4,4 % |
| options de la démo                |                     −2,7 % |
| CSS limité à la route             |                     −2,4 % |
| les cinq ensemble                 |                    −35,1 % |

Sur l'aller-retour, les options de la démo valent −15,9 %, dont −14 % pour les transitions de vue. Poids compressé : JS 192 ko contre 24 pour Solid ; CSS 113 ko, dont 14 utiles à la route.

**À lire comme des bornes hautes, sur une seule route.** −35 % et 1,8 × Solid (589 M contre 331, CSS réduit des deux côtés) sont obtenus en retirant les postes à la main. Limites :

- `/herbier` n'est pas ventilée ;
- le témoin Solid n'a qu'un petit routeur et deux vraies pages, sans rejeu, registre ni transitions de vue ;
- ce sont des instructions CPU, pas des millisecondes, et le réseau n'est pas vu.

### Ordre retenu par le chef du chantier

1. `libs/style` à la construction, après un plan court. Seuil : au moins −10 % au chargement de `/counter` avec les seuls modules vraiment traitables, sinon on ne construit pas.
2. Fichiers regroupés et CSS limité à la route, avec octets compressés et nombre de requêtes.
3. Évaluation des modules et JavaScript inutile dans `libs/core` et `libs/component`.
4. Transitions de vue.
5. W2, puis hôtes compilés, avec leurs seuils actuels.

## Styles à la construction et fichiers regroupés (0.18.0, production, 5 passes)

Variantes montées à la main dans la construction de la démo, sans code livré :

- `st` : borne haute, `libs/style` réduit à ses valeurs ;
- `stv` : 36 feuilles sur 48 remplacées par leurs valeurs, les 12 autres refusées car elles contiennent des fonctions ;
- `stvd` : `stv`, avec la table des emplacements d'attente et des états. **C'est la version livrable** ;
- `grp` : petits fichiers regroupés, seuil de fusion fixé à 20 ko avant la mesure ;
- `+ordre` : `strictExecutionOrder`, **ajouté après la passe d'essai** pour réparer un défaut (voir plus bas).

| Écart à la référence | chargement `/counter` | chargement `/herbier` | JS gzip `/counter` | JS gzip `/herbier` | requêtes |
| -------------------- | --------------------: | --------------------: | -----------------: | -----------------: | -------: |
| référence            |               911,1 M |             1 277,2 M |           180,0 ko |           181,0 ko |  44 / 42 |
| témoin A/A           |                 0,0 % |                 0,0 % |                  = |                  = |  44 / 42 |
| `st`                 |               −18,8 % |               −13,8 % |              148,1 |              150,4 |  41 / 39 |
| `stv`                |               −18,5 % |               −13,5 % |              149,2 |              151,5 |  41 / 39 |
| **`stvd`**           |           **−18,8 %** |           **−14,4 %** |          **147,5** |          **149,8** |  41 / 39 |
| `grp`                |                −3,7 % |                −0,7 % |              162,4 |              175,1 |    9 / 9 |
| `grp+ordre`          |                −3,1 % |                −0,1 % |              183,9 |              195,8 |  12 / 14 |
| `stvd+grp+ordre`     |               −25,8 % |               −15,5 % |              138,7 |              194,6 |  10 / 15 |

Aller-retour : +1,4 % au plus. Interaction : trop bruitée pour conclure (témoin à +3,2 % et +4,3 %). CSS identique à l'octet près partout.

### Verdicts, critères écrits avant la mesure

- **`stvd` passe** : au moins −10 % sur `/counter` et pas plus de +2 % sur `/herbier`, dans chacune des 5 passes.
- **`grp` ne passe pas** : sur `/herbier`, −0,7 % ne se distingue pas du témoin (−0,6 à +0,4 selon la passe).
- **`stvd+grp` n'a pas de résultat valide** : avec ce seuil, deux fichiers s'importent l'un l'autre et 41 fichiers échouent au démarrage, sans erreur en console. `grp` seul y échappe, sans garantie pour une autre application. `strictExecutionOrder` supprime le défaut mais alourdit le JS compressé de 2,2 % et 8,2 % par rapport à la référence.

### Contrôles

- 43 routes ouvertes à froid et par le routeur : DOM identiques, sauf une route qui varie aussi dans le témoin.
- Placement de l'attente sur `/loading-lab` : avec les durées de la démo (850 ms), il ne change rien à l'écran, donc `stv` ne différait pas. Durée ramenée à 500 ms pour toutes les variantes : `stv` diffère de 500 à 680 ms, `stvd` jamais hors du bruit du témoin. **La table des emplacements est donc nécessaire.** Images : écarts de 2 niveaux sur 255 au plus là où ils ont été examinés, présents aussi dans le témoin.

### Limites

- Charge de la machine : 23 au départ, au-dessus de la limite de 10. Série gardée car le témoin est stable au chargement.
- Instructions CPU, pas des millisecondes ; le gain réseau des requêtes en moins n'est pas mesuré.
- Le gain dépend des feuilles écrites par l'application : une application sans feuille `craft-ts` et sans `craftStyle()` n'y gagne rien.

## `craftStyle({ prebuild })` : mesure de la vraie sortie (production, 5 passes)

Construction de `a5ae42ce2` avec et sans l'option, et une seconde construction sans l'option comme témoin A/A. Sur 47 feuilles, 35 sont remplacées et 12 gardées.

| Chargement, écart à la référence | `/counter` (911,8 M) | `/herbier` (1 272,4 M) |
| -------------------------------- | -------------------: | ---------------------: |
| témoin A/A                       |               +0,1 % |                 +0,5 % |
| **`prebuild`**                   |          **−19,2 %** |            **−14,0 %** |
| `prebuild`, selon la passe       |      −18,8 à −20,3 % |        −13,3 à −14,6 % |
| écrit à la main, même série      |              −19,1 % |                −14,1 % |

**Critères tenus dans chaque passe** : au moins −10 % sur `/counter`, pas plus de +2 % sur `/herbier`. L'écart avec la version écrite à la main reste sous un point.

- Aller-retour : **+1,2 % sur `/counter`**, visible dans chaque passe (+0,9 à +1,3) ; −0,4 % sur `/herbier`.
- Interaction : dans le bruit (témoin à +1,5 %).
- Requêtes : 44 → 41 et 42 → 39.
- Charge de la machine : 7,38 au départ, 3,83 à la fin.
- Validité : témoin et référence identiques à l'octet, CSS identique dans les trois versions, 43 routes ouvertes à froid et par le routeur sans texte différent ni erreur nouvelle.

### JavaScript : moins sur 28 routes, plus sur 15

| Premier affichage | brut, ko      | gzip, ko      | brotli, ko    |
| ----------------- | ------------- | ------------- | ------------- |
| `/`               | 610,6 → 443,7 | 177,2 → 144,7 | 151,9 → 126,7 |
| `/counter`        | 616,1 → 447,5 | 180,0 → 147,5 | 154,5 → 129,2 |
| `/herbier`        | 621,4 → 461,8 | 181,0 → 149,8 | 155,3 → 131,3 |

- **28 routes baissent**, de 134 à 169 ko bruts et de 21,6 à 32,6 ko gzip.
- **15 routes chargent 27 à 29 ko bruts de plus.** Compressé, l'écart est petit : de −0,3 à +0,4 ko en gzip, de −0,3 à −0,9 ko en brotli. Neuf montent en gzip : `/pixel-art`, `/css-vars` et ses quatre sous-pages, `/view-transitions`, `/control-room`, `/pixel-art-matrix`. Six baissent légèrement : `/list-with-pagination`, `/query-params`, `/granular-mutation`, `/entity-cache`, `/full-demo`, `/debounced-web-search`. Leurs instructions CPU ne sont pas mesurées.
- **Total de la démo : +48 ko bruts** (979 941 → 1 028 353 octets, 138 fichiers dans les deux cas).

La cause principale est une feuille, `libs/ui/src/foundation/seasons.style.ts` : 11 643 → 55 267 caractères avant minification. `definePalette` y décrit quatre saisons en peu de code ; ses valeurs calculées, avec les paires clair et sombre, sont bien plus longues. Les 15 routes importent cette feuille et gardent aussi le moteur de styles, car une de leurs feuilles n'est pas remplaçable. Ni les tables (+95 caractères) ni une copie de module entre fichiers n'expliquent la hausse.

### Projet créé par la CLI

Trois feuilles remplacées, une gardée. 100 captures en ordre alterné, 50 de chaque : deux images apparaissent, **les mêmes avec et sans l'option**. La plus rare sort 9 fois sans et 11 fois avec ; elle diffère de l'autre sur 30 pixels, de 2 niveaux sur 255 au plus. Les styles calculés sont identiques dans les 100 captures. Une première série de 18 captures ne montrait la variante que du côté `prebuild` : elle était trop courte.

### Relevé à part

`demo-ssr` remonte des parties de page à l'hydratation : 1 sur `/`, 3 sur `/fallback`, 3 sur `/client-only`. Les nombres sont les mêmes sans `prebuild` ; non traité ici.

### Limites

- Des instructions CPU, pas des millisecondes ; deux routes mesurées sur 43.
- Un module qui garde un état caché, jamais exporté, n'est pas détecté.
- Une application sans feuille à elle n'y gagne rien : c'est le cas de l'application réelle examinée.

## Relevé des postes de chargement sur la sortie `prebuild` (production, 5 passes)

Règle écrite avant la mesure : une série, ou une page du relevé, est jetée si son témoin A/A dépasse 1 % dans une passe.

| Page                    | Témoin, passe par passe (%)      | Décision    |
| ----------------------- | -------------------------------- | ----------- |
| `/css-vars`             | −6,1 / −1,1 / +0,1 / +0,6 / +0,4 | série jetée |
| `/pixel-art`            | −2,3 / −1,1 / +0,1 / −1,3 / −0,2 | série jetée |
| `/counter`              | +0,5 / +0,1 / +0,1 / −0,6 / −0,1 | **retenue** |
| `/herbier`              | −0,6 / +1,0 / +0,2 / +0,1 / −1,3 | jetée       |
| accueil d'un projet CLI | −1,5 / −0,2 / −0,4 / −0,2 / −0,8 | jetée       |

Le critère de `prebuild` sur `/css-vars` et `/pixel-art` (+2 % au plus) reste donc **non vérifié**.

### `/counter` : 738,7 M d'instructions

| Poste                                  | Millions | Part   | Selon la passe |
| -------------------------------------- | -------- | ------ | -------------- |
| page seule (HTML, CSS, DOM final)      | 324,4    | 43,9 % | 42,4 à 44,3    |
| JS téléchargé et compilé               | 151,5    | 20,5 % | 20,1 à 21,7    |
| évaluation des modules                 | 79,2     | 10,7 % | 9,4 à 11,5     |
| démarrage de l'injection et du routeur | 110,4    | 15,0 % | 14,9 à 15,3    |
| premier rendu                          | 74,0     | 10,0 % | 9,1 à 11,3     |

Retraits directs, qui recoupent les postes ci-dessus : fichiers JS de la route réunis −8,1 % ; JS jamais exécuté −5,6 % ; options propres à la démo −3,4 % ; CSS inutilisé −2,6 % ; moteur de styles 0 (déjà absent).

**Solid, page équivalente : 350,6 M, soit −52,5 %.** C'est une borne basse, car son contenu est figé.

### Limites

- Une seule page retenue sur trois.
- L'injection et le routeur ne sont pas séparés : la variante sans routeur charge 30 fichiers JS au lieu de 36 pour son point de comparaison.
- Un profil d'échantillonnage, machine chargée, ne montre aucune fonction dominante : à titre indicatif, chacune reste sous 3 % du temps.

### Seconde fenêtre : règles écrites avant la mesure

Pages : `/css-vars`, `/pixel-art`, `/herbier` et l'accueil d'un projet CLI. `/counter` est retenue et n'est pas refaite.

- Une passe de chauffe, non comptée, puis 5 passes.
- Trois chargements par version et par passe ; seule leur médiane compte. **Cela vaut aussi pour le témoin A/A, avec la même alternance que les versions comparées.**
- Une page est jetée si son témoin dépasse 1 % dans une passe.
- Critère de `prebuild` sur `/css-vars` et `/pixel-art` : +2 % au plus au chargement, dans chaque passe.
- **Cette fenêtre est la dernière pour ces pages avec cette méthode.** Une page encore jetée est notée « non mesurable sur cette machine », sans troisième essai. Pour `/css-vars` et `/pixel-art`, les feuilles aux valeurs bien plus lourdes que leur code seraient alors gardées telles quelles, par prudence.

### Versions d'essai du démarrage : règles écrites avant la mesure

Copies jetables construites sur `2cf65ce5a`, avec `prebuild` ; aucun code produit n'est modifié.

| Version | Contenu                                                                                                                                |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `2s`    | corrections simples seules : routes contrôlées une fois, configuration de départ construite seulement si elle est lue                  |
| `2`     | `2s`, plus : liste des fournisseurs parcourue une fois, défauts racine non répétés, barrière de navigation créée au premier `block()`  |
| `3`     | fournisseurs automatiques des routes et métadonnées des services créés au premier usage ; noms et ordre du registre toujours immédiats |
| `2+3`   | les deux                                                                                                                               |

- Même méthode que la seconde fenêtre : chauffe non comptée, 5 passes, médiane de trois chargements, témoin A/A à 1 %.
- Une version est abandonnée si elle gagne moins de 5 % dans une seule passe sur `/counter`, ou si `/herbier` monte de plus de 2 %.
- Si `/herbier` est jeté, la version est notée « en attente », pas retenue.
- `2+3` peut compter même si `2` échoue seule, à condition que `3` apporte au moins 1 point mesuré.
- `2s` ne sert qu'à isoler le gain des corrections simples ; elle n'est pas soumise au seuil de 5 %.
- Les quatre pages de la seconde fenêtre passent d'abord. Si la charge dérive, les séries finies sont gardées et la mesure s'arrête là.

## Seconde fenêtre : résultats (25 décembre 2026, 0 h 41 à 0 h 51)

Toutes les séries sont allées au bout, sans relance. Charge entre 5,8 et 10,4, sans dérive. Les chiffres de Solid restent des bornes basses, car son contenu est figé.

| Page                    | Témoin, passe par passe (%)      | Décision                                |
| ----------------------- | -------------------------------- | --------------------------------------- |
| `/css-vars`             | +0,2 / +0,1 / +0,3 / −0,3 / −0,1 | **retenue**                             |
| `/pixel-art`            | −0,4 / +0,6 / 0,0 / −1,5 / −1,1  | jetée : non mesurable sur cette machine |
| `/herbier`              | 0,0 / −0,6 / −0,4 / +0,4 / +0,2  | **retenue**                             |
| accueil d'un projet CLI | +0,2 / −0,3 / +0,1 / −0,3 / +0,6 | **retenue**                             |

- **`prebuild` sur `/css-vars` : −8,0 / −7,8 / −7,5 / −7,8 / −7,7 %.** Critère (+2 % au plus) tenu.
- **`/pixel-art` : critère non vérifié, définitivement.** La règle de prudence écrite avant la mesure s'y applique.

### Postes, avec `prebuild`

| Poste                                  | `/counter` (1re fenêtre) | `/herbier`       | Accueil CLI      |
| -------------------------------------- | ------------------------ | ---------------- | ---------------- |
| total                                  | 738,7 M                  | 1 097 M          | 547 M            |
| page seule (HTML, CSS, DOM final)      | 324,4 M (43,9 %)         | 621,1 M (56,6 %) | 135,0 M (24,7 %) |
| JS téléchargé et compilé               | 151,5 M (20,5 %)         | 145,4 M (13,3 %) | 75,5 M (13,8 %)  |
| évaluation des modules                 | 79,2 M (10,7 %)          | 85,3 M (7,8 %)   | 68,3 M (12,5 %)  |
| démarrage de l'injection et du routeur | 110,4 M (15,0 %)         | 108,8 M (9,9 %)  | 90,7 M (16,6 %)  |
| premier rendu                          | 74,0 M (10,0 %)          | 134,5 M (12,2 %) | 177,5 M (32,4 %) |
| Solid, page équivalente                | −52,5 %                  | −40,4 %          | −51,7 %          |

### Versions d'essai du démarrage : abandonnées

Écart à la référence, passe par passe (%) :

| Version | `/counter`                       | `/herbier`                       |
| ------- | -------------------------------- | -------------------------------- |
| témoin  | −0,1 / 0,0 / +0,7 / −0,5 / −0,2  | +0,8 / +0,3 / −0,1 / −0,3 / +0,1 |
| `2s`    | +0,3 / 0,0 / +0,6 / −0,4 / −0,3  | +0,8 / 0,0 / −0,2 / −0,9 / +0,2  |
| `2`     | −0,1 / −0,1 / +0,1 / −0,2 / −0,1 | +0,2 / +0,3 / −0,1 / 0,0 / +0,4  |
| `3`     | −0,1 / +0,1 / +0,5 / −0,3 / −0,2 | +0,4 / +0,6 / 0,0 / −0,8 / −0,3  |
| `2+3`   | +0,2 / 0,0 / +0,6 / −0,5 / −0,1  | +0,7 / 0,0 / −0,2 / −0,9 / −0,2  |

Aucune version ne se distingue du témoin, alors qu'il fallait 5 % dans chaque passe. La présence du code modifié dans les fichiers servis a été vérifiée après coup.

**Leçon.** Les bornes de −15,0 % et −10,7 % retiraient tout un poste. Le travail en double repéré à la lecture du code en représente une part trop faible pour être mesurée. La lecture seule ne suffit donc pas à désigner la cause du coût de ces postes.

### `/pixel-art` : exception à la règle fixée d'avance

**Décidée par le chef du chantier après lecture des résultats.** La règle écrite avant la mesure retirait `prebuild` des feuilles alourdies si `/pixel-art` ne pouvait pas être jugée. Elle n'est pas appliquée : `prebuild` reste tel quel.

- **Raison**, vérifiée sur les constructions existantes, sans mesure : les cinq feuilles alourdies que charge `/pixel-art` sont toutes chargées aussi par `/css-vars`, avec le même contenu et le même surpoids (+31 313 caractères de JS au total sur chaque page). `/css-vars` gagne environ 7,8 % malgré lui.
- Feuilles : `seasons.style.ts` (+43 624), `example.style.ts` (+6 991), `badge` (+982), `menu` (+899), `button` (+801). D'autres fichiers allégés expliquent le total plus bas. Aucune feuille propre à `/pixel-art` n'est alourdie.
- `/pixel-art` reste **non mesurable sur cette machine**. Elle n'est pas validée.

## W2 : ce que coûte vraiment le premier rendu

Compte exact des appels de fonctions, sans chronométrage : page complète moins page vide, versions non minifiées avec `prebuild`.

| Famille d'appels             | Accueil CLI |  `/herbier` |
| ---------------------------- | ----------: | ----------: |
| balises, liaisons, attributs |       2 533 |      35 555 |
| injection et services        |       4 746 |      36 126 |
| signaux et générateurs       |       2 422 |      27 322 |
| reste                        |       1 612 |       6 027 |
| **total**                    |  **11 313** | **105 030** |
| premier rendu mesuré         |     177,5 M |     134,5 M |

L'accueil CLI fait neuf fois moins d'appels que `/herbier` et coûte pourtant plus cher. Le nombre de balises n'explique donc pas ses 32,4 %. La cause n'est pas encore établie.

### Règle de lecture, écrite avant la mesure

- Deux versions jetables de l'accueil CLI. `plafond` garde les textes, les services, la requête et les phases d'attente, mais passe de 18 à 3 éléments, sans lien, classe ni attribut : c'est une **borne haute** de ce qu'un compilateur de balises peut retirer. `sansintl` remplace le texte au montant, à la date et au nombre formatés par une constante, à DOM identique.
- 5 passes de 3 chargements, médiane par passe, plus une chauffe. Page jetée si le témoin dépasse 1 % dans une passe.
- **Gain médian de `plafond` sous 5 % : rien n'est écrit et W2 est clos pour le chargement.** À 5 % ou plus, le profil sert à en déduire ce qu'une sortie compilée ferait encore (création du DOM, liaisons, mise en page), et le seuil s'applique au reste.
- Le profil est en temps, pas en instructions : il répartit, il ne décide pas seul.
- Précisions du chef du chantier, ajoutées avant la mesure : `plafond` retire aussi du travail du navigateur (création, style, mise en page) qu'aucun compilateur ne supprime ; au-dessus de 5 %, cette part est chiffrée avec le profil avant de conclure. Si `sansintl` gagne au moins 5 %, rien n'est corrigé : c'est une autre décision que W2.

### Première fenêtre du premier rendu (25 décembre 2026, 1 h 04 à 1 h 05)

Charge de 7,1 à 5,7. Accueil CLI, écart à la référence, passe par passe :

| Version    | Écart (%)                             | Médiane               | En M  |
| ---------- | ------------------------------------- | --------------------- | ----- |
| témoin     | −0,5 / +0,3 / +0,8 / −0,3 / +0,2      | +0,2 % : page retenue | +0,9  |
| `plafond`  | −11,5 / −12,0 / −12,3 / −12,1 / −11,7 | **−12,0 %**           | −65,3 |
| `sansintl` | −18,3 / −18,3 / −17,8 / −18,5 / −18,0 | **−18,3 %**           | −99,8 |

- **`plafond` dépasse 5 %. L'attente annoncée avant la mesure (moins de 5 %) était fausse.** Le nombre d'appels ne prédisait pas le coût.
- **Le profil ne suffit pas à trancher.** Balises, injection et signaux, supposés gratuits une fois compilés, valent de 2,7 à 6,9 % du chargement selon les passes comparées ; les balises seules, de 0,9 à 9,7 %. Trois passes, avec 2 à 26 ms d'écart total : trop de bruit.
- **`sansintl` : autre décision que W2, rien n'est corrigé.** `libs/i18n/src/lib/i18n.ts:563` et `:573` construisent un `Intl.NumberFormat` et un `Intl.DateTimeFormat` à chaque formatage. À l'accueil, trois formateurs sont construits, une seule fois chacun, sans doublon : le coût vient donc probablement du premier usage de `Intl` dans le navigateur (non vérifié). Le témoin Solid construit les mêmes.

### Seconde lecture proposée, règle écrite avant la mesure

Série ajoutée après lecture des résultats ci-dessus, faute d'un profil assez précis. Le seuil de 5 % ne change pas.

- `plafond2` : `plafond`, plus les six traductions demandées par les `aria-label`. L'application les garde, compilée ou non.
- `statique` et `statique2` : le DOM final de `ref` et de `plafond2`, sans JavaScript. Leur écart donne la part du navigateur, qu'aucun compilateur ne retire.
- **Borne = (`ref` − `plafond2`) − (`statique` − `statique2`), en part de `ref`, calculée par passe.** Médiane sous 5 % : W2 est clos pour le chargement. À 5 % ou plus : sortie écrite à la main.
- Cette borne reste haute : elle suppose gratuits le code compilé, les trois liens, les deux boutons et la création des éléments par JavaScript.
- Témoin à 1 % au plus dans chaque passe, sinon série jetée. Aucune autre série ne suivra pour cette question.

Précisions du chef du chantier, ajoutées avant la mesure :

- Les cinq versions sont mesurées dans les mêmes passes, en ordre alterné. La borne combine quatre mesures, donc leur bruit s'ajoute : la même différence est aussi donnée avec le témoin à la place de `ref`. La décision se lit sur `ref`.
- Au-dessus de 5 %, la sortie écrite à la main garde son propre seuil : au moins 5 % réels dans chaque passe. La borne n'est pas un gain.
- C'est la dernière série sur cette question, quel que soit le résultat.

### Résultat : W2 est clos pour le chargement (25 décembre 2026, 1 h 12 à 1 h 13)

Charge de 8,8 à 7,3. Cinq passes, aucune erreur de page. Témoin : −0,3 / −0,2 / −0,2 / 0,0 / −0,2 %, série retenue.

| Accueil CLI, médiane         |                M |
| ---------------------------- | ---------------: |
| `ref`                        |            546,9 |
| `plafond2`                   |            482,9 |
| `statique`, puis `statique2` | 134,8, puis 88,9 |

| Borne haute du compilateur | Par passe (%)               |   Médiane | En M |
| -------------------------- | --------------------------- | --------: | ---: |
| avec `ref` (décision)      | 3,2 / 3,2 / 2,7 / 3,5 / 4,2 | **3,2 %** | 17,5 |
| avec le témoin             | 3,0 / 3,0 / 2,5 / 3,5 / 4,0 |     3,0 % | 16,4 |

**Sous 5 % dans chaque passe, avec les deux références : aucune sortie n'est écrite.** Environ 46 M des 64 M retirés par `plafond2` sont du travail du navigateur. La borne porte sur les balises, liens, attributs et liaisons ; les deux composants, les services, la requête et les phases d'attente n'y sont pas.

### Ce qui reste pour les mises à jour et le remontage (mesures déjà faites)

- **Petites interactions : rien à gagner.** 1,1 fois Solid sur `/counter` ; sur la page de mesure, `toggle-one` 1,1 fois, `counter` et `sort` sous Solid.
- **Grosses mises à jour de la page de mesure** : `filter` 3,5 fois Solid et `tab` 5,5 fois, avant l'étape 1 de W1, qui les a réduits d'environ 16 et 15 %.
- **Remontage de la page de mesure** : 5,3 fois Solid. La fusion de composants le ramène à 1,53 fois, mais ne couvre que 13 % des composants d'`apps/demo` et 18 % d'une application réelle, pour 30 % exigés.
- **Aller-retour de route réelle** : 149 M sur `/counter`, 2,0 fois Solid, dont environ 14 % pour les transitions de vue. L'étape 1 de W1, −5,3 % sur la page de mesure, y est invisible.
- **Hôtes compilés sans fusion** : le critère de −30 % au remontage paraît hors d'atteinte. Balises (75 M), effets de liaison (21) et générateurs (23) font 119 M sur 430, soit 28 %, en supposant le code compilé gratuit. C'est une addition de différences, à quelques M près, pas une mesure.

## Fusion de composants : étude par lecture seule, règle écrite avant l'étude

Hôtes compilés sans fusion : clos (28 % même à coût nul, pour 30 % exigés). Pour la fusion, ni code, ni construction, ni mesure.

- Refus classés par **ensemble** de raisons : lever une raison ne suffit pas à un composant refusé pour deux.
- Moins de 30 % de composants fondables dans l'une des deux applications, sans changement de comportement ni réécriture : le chef du chantier propose à Romain de clore le compilateur.
- 30 % ou plus dans les deux : l'étape suivante est une borne sur un vrai parcours, pas sur la page de mesure. Rien n'est codé avant.
- Les instances sont comptées en plus des définitions, là où la lecture le permet.

### Résultat : 28,6 % sur `apps/demo`, sous le seuil

Relecture des comptages existants et du code du moteur. Rien n'a été construit ni mesuré. Un second passage de l'analyse statique a rendu les mêmes comptages et ajouté qui appelle qui.

**Ensembles de raisons les plus fréquents** (`heading` et `headingSection` réunis sous « titres »)

| `apps/demo`, 103 refus                           | Composants |
| ------------------------------------------------ | ---------: |
| sans parent + services + titres                  |         27 |
| services seuls                                   |         14 |
| sans parent + services + titres + enfant inconnu |          6 |
| sans parent + titres                             |          6 |
| services + titres                                |          4 |
| autres ensembles, 3 composants au plus chacun    |         46 |

| Application réelle, 49 refus                  | Composants |
| --------------------------------------------- | ---------: |
| sans parent + services                        |          8 |
| services seuls                                |          4 |
| sans parent + services + contenu projeté      |          4 |
| appel non prouvé seul                         |          3 |
| appel non prouvé + services                   |          3 |
| contenu projeté seul                          |          3 |
| sans parent + services + titres               |          3 |
| sans parent + services + plusieurs racines    |          3 |
| autres ensembles, 2 composants au plus chacun |         18 |

**Ce qui peut être levé, d'après le code du moteur**

| Raison                                                                | Sans changer le comportement ?            | Ce qu'il faudrait générer                                                                                                                    |
| --------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| services fournis                                                      | oui, en gardant un injecteur par instance | voir la liste ci-dessous                                                                                                                     |
| sans parent                                                           | **non**                                   | la sortie du routeur, un chargement différé ou une table reçoivent le composant comme une valeur ; il n'y a pas de modèle parent où l'écrire |
| titres                                                                | oui                                       | lire le niveau du contexte au montage, créer `h1` à `h6` ; garder les bornes de `headingSection`                                             |
| plusieurs racines                                                     | oui                                       | garder les deux commentaires de borne                                                                                                        |
| appel non prouvé                                                      | oui, pour les fonctions connues           | une liste de fonctions pures (`deepYieldable`, lecture d'un objet) ; tout autre appel reste refusé                                           |
| contenu projeté, enfant inconnu, nœud asynchrone, `.pipe` sur un nœud | seulement avec un « trou »                | rendre cette partie au moteur actuel, avec le contexte du parent qui la déclare : le composant n'est alors fondu qu'en partie                |
| lecture ou branchement dans le corps                                  | non                                       | le corps se rejoue à chaque changement et son contenu est comparé au précédent : c'est le travail du moteur                                  |

Pour un composant qui fournit des services, le code généré doit suivre l'ordre actuel :

1. **Création** : objet des entrées, liste des services calculée une fois hors suivi, injecteur enfant, numéro d'instance, inscription au registre, puis résolution immédiate des seuls services abstraits. Les autres naissent à leur première lecture.
2. **Portée** : même parent d'injection, élément hôte et identité propres à l'instance. Un parent fondu sans injecteur doit transmettre son nom, sinon les étiquettes des services enfants changent.
3. **`onDestroy`** : liaisons, puis vue, puis injecteur, comme aujourd'hui ; toutes les libérations passent même si l'une échoue.
4. **Registre et rejeu** : numéro tiré au même moment et segments d'adresse inchangés. Le prototype le fait déjà pour les composants sans service, pas pour ceux-ci.
5. **Hydratation** : retour au moteur actuel, déjà prévu par la règle 6. Aucun gain au premier affichage d'une page rendue par le serveur.

L'injecteur, l'inscription et l'objet des entrées restent donc à payer. Le gain mesuré par le prototype (5,0 à 1,53 fois Solid) ne vaut pas pour ces composants.

**Couverture, raison par raison puis cumulée (définitions)**

| Raison levée                   | `apps/demo` seule |  `apps/demo` cumulé | Application réelle seule | Application réelle cumulé |
| ------------------------------ | ----------------: | ------------------: | -----------------------: | ------------------------: |
| aucune                         |                16 |     16/119 (13,4 %) |                       11 |            11/60 (18,3 %) |
| services fournis               |                30 |     30/119 (25,2 %) |                       15 |            15/60 (25,0 %) |
| titres                         |                16 |     34/119 (28,6 %) |                       11 |            15/60 (25,0 %) |
| plusieurs racines              |                16 |     34/119 (28,6 %) |                       12 |            16/60 (26,7 %) |
| appel non prouvé               |                16 | **34/119 (28,6 %)** |                       14 |        **22/60 (36,7 %)** |
| _avec trous_ : contenu projeté |                18 |     36/119 (30,3 %) |                       14 |            25/60 (41,7 %) |
| _avec trous_ : tout le reste   |                 — |     48/119 (40,3 %) |                        — |            25/60 (41,7 %) |

- Plafond absolu, si tout était levable sauf « sans parent » : 49 sur 119 (41 %) et 31 sur 60 (52 %).
- Un composant n'est fondu que si le modèle de son parent est écrit lui aussi. En exigeant un parent écrit en entier, il reste 18 sur 119 (15 %) et 12 sur 60 (20 %). La valeur vraie est entre les deux bornes : un parent écrit en partie peut fondre certains de ses enfants.

**Instances montées au chargement des 42 routes d'`apps/demo`**

| Instances                          | Total | Aujourd'hui | Services et titres levés |
| ---------------------------------- | ----: | ----------: | -----------------------: |
| toutes                             |   780 |  416 (53 %) |               490 (63 %) |
| hors cadre commun de l'application |   234 |   80 (34 %) |               154 (66 %) |
| `/herbier`                         |    75 |   55 (73 %) |                55 (73 %) |
| `/counter`                         |    14 |    8 (57 %) |                 8 (57 %) |

- Les composants de bibliothèque appelés par la démo sont ici comptés avec leur parent ; le premier comptage les disait « sans parent ».
- Sur `/herbier`, 41 des 55 instances fondables sont des icônes, et lever les services n'ajoute rien.
- Application réelle : instances inconnues sans l'exécuter. Emplois écrits dans la source : 48 sur 86 (56 %), puis 68 (79 %).

**Lecture de la règle.** `apps/demo` reste à 28,6 %, sous 30 % : la règle conduit à proposer la clôture. L'écart est de deux composants, et deux composants à contenu projeté suffiraient à passer si un composant fondu en partie comptait. La règle de fusion écrite avant le comptage les refuse ; elle n'est pas changée après lecture. Les instances disent l'inverse des définitions, mais la règle porte sur les définitions.

**Statut : clôture proposée, en attente de Romain.** Rien d'autre n'est engagé sur le compilateur.

- Pour continuer : l'écart au seuil est mince, et les instances de la démo sont à 53 % aujourd'hui, 63 % une fois les services et les titres levés.
- Pour arrêter : les composants sans parent restent impossibles à fondre, ceux qui fournissent des services auraient un gain plus faible et non mesuré, et le premier rendu ne pèse que 10 à 12 % du chargement de `/counter` et `/herbier`.

## Étude annexe : un moteur réécrit, à écriture inchangée (25 décembre 2026)

Hors des chantiers W0 à W6, sans décision. Un prototype remplace les bibliothèques à la construction et laisse les sources de la page de mesure telles quelles : même DOM sur les 47 états, montage et remontage au niveau de Solid, en millisecondes dans un conteneur Linux. Remettre une lecture cédée à un pilote, un injecteur par instance et une cellule par entrée coûte environ 40 % ensemble. À confirmer en instructions sur la machine de référence.

Rapport et limites : [runtime direct](../../benchmarks/2026-12-25-runtime-direct.md). Sources : `apps/framework-benchmark/research/runtime-direct`.
