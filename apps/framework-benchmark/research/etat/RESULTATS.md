# Sonde S0 : résultats du coordinateur

Moteur : `main` à `5bf92059` (PR 224 et 270 comprises), dans un arbre jetable.
Rien n'est porté dans `libs/`. Règles : `docs/plans/2026-12-25-moteur-2.md`.

## Les dix allègements, après la relecture adverse

Tous passent les suites de `libs/core` (3 418 tests), `libs/component` (2 515) et
`libs/ai` (522), les types et les tests de types, sans test modifié, et la page à
lignes affiche le même DOM. Le relecteur a cherché ce que les suites ne voient
pas (`relecture/sonde-*.spec.ts.txt`).

| Allègement     | Ce qu'il fait                                                         | Verdict du relecteur                                                                                |
| -------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `1-adresses`   | pas de normalisation d'adresse sans instantané ni amorçage            | **tient**                                                                                           |
| `7-generateur` | un générateur au lieu de deux par primitive nommée                    | **tient**                                                                                           |
| `9-nommes`     | trois registres internes ne sont plus parcourus à chaque résolution   | **tient**                                                                                           |
| `4-statuts`    | `hasSchema`, `exceptions`, `hasException` créés à la première lecture | tient, à la forme près : ces membres deviennent des accesseurs. Seul, il ne gagne rien              |
| `2-membres`    | les façades des membres créées au premier accès                       | l'ordre de relance des effets change quand un effet lit `exceptions` et un autre la valeur          |
| `10-lecture`   | lecture seule sans nœud calculé                                       | le même écart d'ordre, un peu plus souvent                                                          |
| `5-etiquette`  | déclarations de l'injecteur étiqueté préparées une fois               | l'ordre de nettoyage change sous `CraftTestBed` seulement ; un effet y tourne une fois de plus      |
| `6-methode`    | injecteur de méthode créé au premier appel                            | **ne tient pas** : l'ordre de destruction suit le premier appel, plus la déclaration                |
| `3-veille`     | la veille du registre démarrée au premier abonné                      | **ne tient pas** : notification perdue si l'on écrit puis s'abonne dans le même lot ; ordre changé  |
| `8-insertion`  | l'injecteur de l'état porte le contexte de son insertion              | **ne tient pas** : un service fourni sur l'état peut écrire dans l'état (7 sur `main`, 99 avec lui) |

Trois ensembles, chacun un correctif unique sous `correctifs/` :

- `ensemble-strict.diff` : 1, 7, 9. Les seuls qui gardent tout.
- `ensemble-elargi.diff` : les mêmes, plus 4, 2, 10 et 5. Seuls des ordres changent,
  dans des cas étroits. Suites et types relancés par le coordinateur : tout passe.
- `ensemble.diff` : les dix. Une borne, puisque trois changent un comportement.

## La page à lignes

200 lignes, deux séries de 15 passes à cinq chargements, ordre alterné. Médianes
en ms, écart à `main`. Lecture d'un écart : lisible s'il dépasse 10 % et trois
fois l'écart médian du témoin (2,9 à 10,9 % ici), dans les deux séries. Brut
allégé : `mesures/reference-page-n200-*.json`.

| Variante              | Démarrage        | Aller sur la seconde page | Retour           |
| --------------------- | ---------------- | ------------------------- | ---------------- |
| `main`                | 142,7 et 145,7   | 59,3 et 62,8              | 81,1 et 81,4     |
| strict (1, 7, 9)      | −2,2 et −3,9 %   | +3,0 et −4,9 %            | −9,1 et −7,2 %   |
| élargi (+4, 2, 10, 5) | −15,8 et −15,8 % | −19,4 et −23,4 %          | −25,2 et −27,1 % |
| les dix               | −21,3 et −17,4 % | −31,2 et −31,4 %          | −27,7 et −28,1 % |
| Solid                 | 22,7 et 23,9     | 9,7 et 10,2               | 11,4 et 11,3     |

- **Règle 5 : on arrête.** Le seuil se lit sur les allègements qui gardent le
  comportement : l'ensemble strict gagne 2 à 4 % au démarrage et rien de lisible à
  l'aller, sous les 10 %.
- **L'ensemble élargi gagne 16 % au démarrage**, lisible dans les deux séries, et
  19 à 23 % à l'aller (lisible dans une). Il vaudrait « pause » s'il comptait.
- **Les dix gagnent 17 à 21 % au démarrage et 31 % à l'aller.** Le moteur reste
  alors à 5,0 fois Solid au démarrage et 4,2 fois à l'aller.

## Le banc étroit

Mille états créés à la suite, propriétaire soustrait, neuf passes. Millisecondes
par millier (`mesures/banc-ref.json`).

| Cas                      | `main` | strict | élargi | les dix |
| ------------------------ | -----: | -----: | -----: | ------: |
| état nu, création        |   38,0 |   30,3 |   15,1 |    12,7 |
| avec une insertion       |   38,0 |   34,3 |   12,0 |    10,6 |
| avec une méthode         |   50,9 |   43,5 |   21,6 |    13,1 |
| avec deux méthodes       |   53,1 |   50,5 |   26,6 |    21,7 |
| état dérivé              |   49,6 |   38,4 |   22,1 |    20,8 |
| une méthode, destruction |    2,9 |    1,9 |    1,3 |     0,9 |

Le témoin (seconde construction de `main`) s'écarte de `main` de 1 à 14 % selon
le cas. Créer un état avec une méthode coûte 2,4 fois moins avec l'ensemble
élargi, 3,9 fois moins avec les dix. La lecture et l'appel ne bougent pas.

En comptes, par état à une méthode, `main` puis les dix : injecteurs 3 puis 1,
façades 6 puis 1, tables 9 puis 1, effets 1 puis 0, normalisations 3 puis 0. Sur
la page au démarrage : injecteurs 1 846 puis 842, façades 2 626 puis 416.

## Ce que la sonde dit

- **Ce qui s'allège sans rien changer ne se voit pas sur la page.**
- **La création d'un état peut coûter deux à quatre fois moins**, mais au prix
  d'ordres qui changent (effets, nettoyage) ou de comportements qui changent.
- **Même deux à quatre fois moins chère, la création ne fait gagner que 16 à
  31 % à la page.** Le reste est la lecture, le rendu, les composants et la part
  fixe du démarrage. Le moteur reste à plus de 4 fois Solid.

## Ce qui n'est pas vérifié

Rendu serveur et hydratation hors des suites ; `query`, `mutation` et
`asyncProcess` hors des suites, alors que 5, 6 et 9 les touchent ; le budget de
taille (l'ensemble ajoute 2,1 Ko minifiés au script de la page) ; l'ordre de
relance des effets avec l'ensemble élargi entier (la sonde du relecteur l'a joué
sur 2 et 10 séparément).
