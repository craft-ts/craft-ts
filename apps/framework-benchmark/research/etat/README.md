# Sonde S0 : le coût d'un état

> **Lire d'abord [`RESULTATS.md`](./RESULTATS.md).** Ce fichier est celui de
> l'exécuteur : il classe les dix allègements « garde le comportement » parce que
> les suites passent. Le relecteur adverse a trouvé des écarts hors des suites
> pour sept d'entre eux. Le verdict et les mesures sont dans `RESULTATS.md`.

## But et règles

On cherche ce qui s'allège dans la création d'un état **en gardant tout** le
comportement. Moteur : `main` à `5bf92059` (PR 224 et 270 comprises). Un
allègement est un correctif, `correctifs/<nom>.diff`, qui s'applique seul sur ce
commit par `git apply`. Il « garde le comportement » si les suites et les types
passent sans test modifié, et si la page à lignes affiche le même DOM.

Tous les temps cités ici sont **indicatifs** : machine partagée. Les seuils et
le verdict reviennent au coordinateur.

## La carte, en bref

Un `state` nommé avec une méthode crée trois injecteurs (état, insertion,
méthode), six façades, un effet `changeWatch` et normalise trois fois son
adresse. La page à 200 lignes crée 1 846 injecteurs au démarrage.

## Les allègements

Chacun, seul : core 3 418 tests (1 échec attendu, 3 à écrire), component 2 515
(1 échec attendu), ai 522, `typecheck` et `typecheck-spec` de core et de
component, lint de core, même DOM que `main` (N=0 et N=200), mêmes nœuds,
écouteurs et tas après vingt allers et retours. **Tous passent. Aucune borne,
aucun abandon.**

Comptes par état au banc (cas « une méthode » : avant, après). « Page » :
démarrage à 200 lignes.

| Allègement     | Ce qui change, ce qui est reporté                               | Pourquoi le comportement tient                       | Comptes, `main` puis correctif                                        |
| -------------- | --------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------- |
| `1-adresses`   | Pas de normalisation d'adresse sans instantané ni amorçage      | Rien à comparer dans ces cas                         | normalisations 3 → 0 ; page 1 209 → 0                                 |
| `7-generateur` | Un générateur au lieu de deux par primitive nommée              | Même requête d'exposition, même moment               | `Object.assign` 7 → 5                                                 |
| `2-membres`    | `state` ne nomme plus ses membres à la création                 | La façade les nomme à la lecture                     | façades 6 → 1 ; octets 11 390 → 8 160 ; page 2 626 → 416              |
| `9-nommes`     | Les registres internes ne sont plus parcourus                   | Ils n'ont aucun membre réactif                       | aucun compte ne bouge                                                 |
| `4-statuts`    | `hasSchema`, `exceptions`, `hasException` à la première lecture | Accesseurs, toujours inscriptibles                   | **seul, aucun gain** : octets 11 390 → 11 949. Utile avec `2-membres` |
| `3-veille`     | `changeWatch` au premier `onChange`, état écrit seulement       | Un état dérivé garde son effet (voir écarts)         | effets 1 → 0 (dérivé : 1) ; page 1 616 → 1 214                        |
| `5-etiquette`  | Injecteur étiqueté préparé, `DestroyRef` à la demande           | Lien au parent gardé hors des descendants            | `onDestroy` 8 → 4 et 2 → 0 ; page 3 886 → 1 820                       |
| `8-insertion`  | **Contient `5-etiquette`.** L'état porte son unique insertion   | Ancien chemin s'il y en a plusieurs                  | injecteurs 3 → 2 ; page 1 846 → 1 444                                 |
| `6-methode`    | Injecteur de méthode au premier appel                           | Créé tout de suite s'il y a enveloppe ou fournisseur | injecteurs 3 → 2 ; page 1 846 → 1 244. Premier appel : +1 injecteur   |
| `10-lecture`   | Lecture seule sans nœud `computed`, état écrit                  | Le signal filtre déjà les valeurs égales             | octets 11 390 → 10 975                                                |

Changements faits aux ébauches de départ : `4-statuts` a un accesseur en
écriture ; `8-insertion` cache le contexte de l'état à ce que l'état enveloppe à
la main (`source$`, fonction exposée par `craftExpose`), sinon une
`craftMethod` créée là recevait un autre contexte.

## L'ensemble

`correctifs/ensemble.diff` (les dix, `5` par `8`) et
`correctifs/ensemble-sans-lecture.diff`. Les deux passent les mêmes contrôles.

| Par état, une méthode | `main` | ensemble |
| --------------------- | -----: | -------: |
| injecteurs            |      3 |        1 |
| façades               |      6 |        1 |
| `new Map`             |      9 |        1 |
| effets                |      1 |        0 |
| normalisations        |      3 |        0 |
| `onDestroy` (ref)     |      8 |        3 |
| octets vivants        | 11 390 |    4 719 |

Page, démarrage, 200 lignes : injecteurs 1 846 → 842, façades 2 626 → 416,
effets 1 616 → 1 214, normalisations 1 209 → 0.

Temps indicatifs sur la page (ensemble contre `main`), deux passages courts :
démarrage −17 à −22 %, aller −26 %, retour −23 %. Le script de la page passe de
405,4 à 407,5 Ko minifiés.

Coûts déplacés, pas supprimés : premier appel d'une méthode (banc, une méthode,
ms par millier : 3,9 → 4,3 ; second appel 3,2 → 1,9) et première lecture d'un
membre. La page n'appelle presque aucune méthode au démarrage.

## Écarts trouvés, que les suites ne voient pas

- `3-veille` : sans le garde `written: !isSignalState`, un état dérivé garde à
  tort sa valeur locale après un aller-retour de sa source. **Les trois suites
  passent quand même** : un test manque.
- `3-veille` : écrire puis appeler `onChange` **dans le même lot** ne notifie
  plus ce nouvel abonné (`main` le notifie).
- `8-insertion` : une `craftMethod` créée pendant l'exécution d'une méthode
  déclarée par la **fabrique** d'un état à insertion reçoit le contexte de cet
  état (`main` : aucun).

Les deux derniers se rejouent avec `tests/limites.spec.ts.txt`.
`tests/comportement.spec.ts.txt` (25 scénarios) donne la même sortie sur `main`
et sur chaque correctif.

## Pas essayé

Rendu serveur et hydratation sur une page (suites seulement) ; `query`,
`mutation`, `asyncProcess` hors des suites ; `CraftTestBed` et l'ordre de
destruction ; le budget de paquet (`tools/packed-app`) ; le drapeau « aucune
enveloppe » ; le regroupement des marques `defineProperty`.

## Commandes

Depuis la racine du dépôt :

```sh
export PATH=/opt/node24/bin:$PATH NX_DAEMON=false NX_NO_CLOUD=true NODE_ENV=production
export PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers
E=apps/framework-benchmark/research/etat

# Banc (environ 2 min).
VARIANTES=main,temoin,ensemble,ensemble-sans-lecture PASSES=9 NOM=ref node $E/banc.mjs

# Page : deux séries de référence (environ 10 min chacune), sur machine calme.
V=main,temoin,solid,1-adresses,7-generateur,2-membres,9-nommes,4-statuts,3-veille,5-etiquette,8-insertion,6-methode,10-lecture,ensemble,ensemble-sans-lecture
for S in 1 2; do VARIANTES=$V N=200 PASSES=15 CHARGES=5 NOM=ref-$S node $E/mesure-page.mjs; done

# Série courte pour la règle de l'ensemble seul (environ 3 min chacune).
for S in 1 2; do VARIANTES=main,temoin,solid,ensemble N=200 PASSES=15 CHARGES=5 NOM=ensemble-$S node $E/mesure-page.mjs; done

# DOM, fuites et comptes de la page.
VARIANTES=main,temoin,solid,ensemble node $E/verif-page.mjs
```

Les racines `tmp/etat/racines/<nom>/` sont des copies des sources de `main`
(`tmp/etat/racines/main`), avec `patch -p1 < correctifs/<nom>.diff`. `tmp/` est
ignoré par git : les refaire ainsi s'il a été vidé. La jumelle Solid demande
`tmp/coeur/solid/node_modules` (voir `../coeur/README.md`).

`mesures/banc-<nom>.json` et `mesures/verif-page-<nom>.json` sont les relevés de
chaque correctif. `mesures/banc-indicatif.json` porte les temps du banc.
