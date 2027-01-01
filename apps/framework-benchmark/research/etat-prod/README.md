# Sonde P1 : l'état de production

Statut : recherche, terminée. Rien ne change sous `libs/`. Le verdict est dans
« Résultats », en bas : environ 12 % au démarrage, rien de lisible ailleurs. La
piste s'arrête là.

## But

La sonde P0 a mesuré un plancher : des états réduits à un signal gagnent 33 à
40 % sur la page à lignes. Mais cet état nu ne sait faire que ce que la page
demande. P1 demande : qu'en reste-t-il quand l'état garde toute son écriture ?
Il ne perd que ce qui sert au rejeu, aux outils, à l'instantané et à
l'hydratation.

Le cœur modifié est la version de production. Il n'y a pas d'option de
construction. Le correctif est `etat-prod.diff`, sur le `main` `bdd4c812`
(5 fichiers de `libs/core`, 96 lignes ajoutées, 105 retirées).
`libs/component` n'est pas touché.

## Règles, écrites avant de lancer

1. Rien dans le libs/ du dépôt de recherche. Le correctif vit dans l'arbre
   jetable et sous apps/framework-benchmark/research/etat-prod/ ; les
   constructions sous tmp/etat-prod/.
2. Chaque chose retirée est nommée, avec qui s'en sert. On ne retire que ce que
   seuls le rejeu, les outils, l'instantané et l'hydratation lisent. Tout le
   reste de l'écriture d'un état est gardé : schéma, exceptions, insertions,
   set, patch, update, méthodes à générateur, injection dans les méthodes, état
   dérivé, onChange, ordre de destruction.
3. La preuve que l'état est complet, ce sont les tests du dépôt. Les suites du
   cœur et des composants tournent sur la copie. Chaque test qui échoue est
   classé : il éprouve une chose retirée (laquelle), ou autre chose. Un échec
   « autre chose » est un comportement perdu : on le corrige, ou on le compte et
   on le dit.
4. Même page : même DOM que main aux trois moments et sur les gestes du
   parcours, avec les contrôles de P0.
5. Un relecteur adverse cherche un comportement perdu qui ne soit ni rejeu, ni
   outils, ni hydratation : ordre de destruction, injection, exceptions, ordre et
   nombre de relances des effets (tirage aléatoire, main contre la copie, zéro
   différence attendue). Un seul tour de correction.
6. Mesure par le coordinateur seul : main, sa copie, Solid, les états nus de P0
   et l'état de production.
7. Seuils du coordinateur sur le gain face à main : 25 % ou plus partout, entre
   10 et 25 %, moins de 10 %.
8. On dit d'où vient l'écart qui reste avec les états nus, si les comptes le
   permettent.

Le relecteur de la règle 5 est passé deux fois. L'unique tour de correction est
fait : voir « Ce que la correction a remis ». Sa seconde lecture a encore trouvé
trois comportements perdus, sous une machine : voir « Ce que la seconde relecture
a trouvé ». Ils sont comptés, pas corrigés.

## Ce qui est retiré

| Retrait                                                                                                            | Qui s'en servait                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| R1. Entrée de registre d'un état : adresse, occurrence, lien, publication `onChange`, compte de la garde de boucle | outils (crochet des outils, `libs/ai`), rejeu, transfert serveur et hydratation, garde de boucle de développement |
| R2. Entrée de rejeu d'une `craftMethod` et d'une fonction exposée par un état                                      | rejeu, outils                                                                                                     |
| R3. Lecteur d'instantané et registre d'instantané des insertions d'un état                                         | `takeAppSnapshot`, panneau des outils                                                                             |
| R6. Texte source d'une méthode (`originalSource`) lu à la création                                                 | outils. Il est maintenant lu à la demande                                                                         |

R2 touche toutes les `craftMethod`, aussi celles d'une `query` ou d'une
`mutation`.

R5 (une fusion d'injecteurs du premier jet) n'est pas dans le correctif. Voir
« La fusion écartée ».

## Ce que la correction a remis

R4 retirait les noms d'hôte et les étiquettes `state:`, `method:`, `source:`.
Le relecteur a montré qu'ils sont lus par autre chose que le rejeu et les
outils. R4 est remis en entier : les appels sont ceux de `main`.

| Comportement perdu avec R4                                                 | `main`              | Copie sans noms             | Essai                                                |
| -------------------------------------------------------------------------- | ------------------- | --------------------------- | ---------------------------------------------------- |
| Retour arrière d'une machine, deux états imbriqués de même nom, un détruit | droite = `d1`       | droite = `g1`, sans erreur  | `machine2`                                           |
| `craftRegisterFor` : un service encore employé sort du groupe              | `[method:retire]`   | `undefined`                 | `scenes`, `registre`                                 |
| `craftRegisterFor` : nombre d'entrées, visible dans le DOM                 | 3, total 5          | 2, total 4                  | `vue`, `registreBranches` ; `scenes`, `registreTout` |
| `injectHostName` dans une méthode ou un `provideFnWrapper`                 | `method:m`          | lève, ou rend l'hôte parent | `scenes`, `hote` et `enveloppe`                      |
| Champ `from` d'un journal de production                                    | `state:n, method:m` | `[]`                        | `scenes`, `journal`                                  |

Les cinq ont été reproduits sur la copie sans noms, puis rejoués sur le
correctif : tout est égal à `main`. Sur `main`, `craftRegisterFor` compte trois
fois un même service. La sonde n'y touche pas.

`historique.spec.ts.txt` compare aussi ce qu'un historique persisté écrit : clés
et contenu sont identiques.

**Conséquence pour la sonde.** L'état de production garde ses noms et ses
injecteurs étiquetés. Le cadre demandait de les retirer. La règle 2 ne le permet
pas.

## Ce que la seconde relecture a trouvé

Après la correction, le relecteur a relu le correctif et tiré des programmes avec
des machines (`mach.spec.ts.txt`). **La sonde ne tient pas à la lettre** : trois
comportements changent encore, tous par le chemin ajouté pour garder l'historique
d'une machine. Un état nommé par `include` n'entre plus au registre à sa
création, mais quand l'historique demande son adresse.

| Comportement perdu                                                                                                                  | `main`                     | État de production | Essai                           |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------ | ------------------------------- |
| Page rendue au serveur, transfert ouvert : un état nommé par `include`, écrit au navigateur avant que la machine naisse, est écrasé | affiche « saisi »          | affiche « defaut » | `hydrate2`, `passe2` (`amorce`) |
| Un état créé hors contexte d'injection et nommé par `include` : le retour arrière le touche                                         | reste à 2 (jamais capturé) | revient à 1        | `hors`                          |
| Un état créé dans un injecteur déjà détruit, sans insertion, nommé par `include`                                                    | capturé                    | pas capturé        | `mach`, 9 programmes sur 12 000 |

Le premier est le plus lourd : une saisie perdue, sans erreur. La règle 2 permet
de perdre le transfert, pas d'effacer une écriture. Le coordinateur a rejoué
`hydrate2` et `hors` : mêmes sorties.

La règle 5 ne prévoit qu'un tour de correction, et il est fait. Ces trois pertes
sont donc **comptées et dites, pas corrigées** (règle 3). Le relecteur propose
deux corrections courtes, non essayées : ne pas appliquer la valeur transférée
lors d'une inscription tardive, et ne pas poser `ɵRECORD_STATE` sur un état sans
injecteur.

La page mesurée n'a ni machine ni rendu serveur : ces pertes ne changent ni son
DOM ni ses comptes. Le reste de la seconde lecture est égal à `main` : tirage
`df3` (20 000 programmes), tirage `hasard` (12 000), 22 scènes de `passe2` sur
26, et les sondes relancées.

Vu en passant sur `main`, hors de la sonde : `include` ignore en silence un état
créé hors contexte et un état à racine `deepYieldable`.

## Ce qui reste

| Reste                                                                                                 | Raison                                                                                                                |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Un injecteur par méthode, créé à la déclaration                                                       | contexte d'injection, services de portée « function », `withProviders`, ordre de destruction                          |
| L'injecteur de l'état et l'injecteur d'insertion, distincts                                           | contexte de méthode (`injectStateMethodRuntimeContext`), ordre de destruction                                         |
| La veille, sur tous les états, réduite à une lecture                                                  | sans elle, un état dérivé non lu garde à tort une valeur, et un effet qui écrit l'état qu'il lit se relance autrement |
| Le registre, pour l'historique d'une machine                                                          | `withStateMachineHistory` lit et écrit les états par le registre. Ce n'est ni rejeu ni outil                          |
| Les enveloppes et observateurs de fonction                                                            | API publique                                                                                                          |
| Les noms d'hôte et les injecteurs étiquetés                                                           | journaux, `injectHostName`, `craftRegisterFor`, clés d'un historique de machine                                       |
| La façade, les identités de lecture                                                                   | `select`, membres, liaisons, observateurs de lecture                                                                  |
| `query`, `mutation`, `asyncProcess`, `craftComputed`, `craftEffect`, `source$`, formulaires, machines | hors de « `state` et `craftMethod` ». Ils gardent entrées et étiquettes                                               |

L'historique est gardé ainsi. Une machine fournit un jeton sur son injecteur. Un
état créé dessous s'inscrit comme sur `main`. Un état nommé par `include`
s'inscrit quand l'historique demande son adresse (symbole `ɵRECORD_STATE`). Sans
machine, le test est une comparaison à `undefined`.

## La preuve par les suites

Sur l'arbre corrigé, `typecheck` et `typecheck-spec` de `craft-ts-core` sortent à 0.

| Suite                   | Tests | Passent | Échecs | À écrire |
| ----------------------- | ----: | ------: | -----: | -------: |
| `libs/core`             |  3525 |    3507 |     15 |        3 |
| `libs/component`        |  2569 |    2556 |     13 |        0 |
| `libs/ai`               |   522 |     522 |      0 |        0 |
| `apps/demo-ssr`         |    54 |      53 |      1 |        0 |
| `libs/stream` (en plus) |   572 |     571 |      0 |        0 |

Les références sur `main` sont des rapports faits le même jour, avant le
correctif. Les 29 échecs passent sur `main`.

### Les tests en échec

Règle : un test éprouve une chose retirée s'il repasse quand on remet cette
chose par-dessus le correctif (`temoins.mjs`). **R** : le registre. **M** : le
rejeu. On retient la plus petite combinaison. **29 échecs, 29 choses retirées,
0 « autre chose ».** Les 10 échecs qui tenaient aux seuls noms ont disparu.

| Suite     | Fichier de tests                    | Nombre | Chose retirée      | Repasse avec | Ce qu’ils éprouvent                                               |
| --------- | ----------------------------------- | -----: | ------------------ | ------------ | ----------------------------------------------------------------- |
| core      | `craft-primitive-registry.spec.ts`  |      9 | entrée de registre | R            | le registre : adresses, lecture, écriture, restauration           |
| core      | `craft-state-machine.spec.ts`       |      1 | rejeu des méthodes | M            | le rejeu appelle une méthode d’insertion par son adresse          |
| core      | `dev-tools-hook.spec.ts`            |      1 | registre et rejeu  | RM           | le crochet des outils liste les états et publie leurs changements |
| core      | `dev-tools-hook.spec.ts`            |      1 | entrée de registre | R            | le crochet des outils liste les états et publie leurs changements |
| core      | `insert-typed-pipes.spec.ts`        |      1 | rejeu des méthodes | M            | les méthodes d’insertion sont inscrites au rejeu                  |
| core      | `named-primitive-work.spec.ts`      |      2 | entrée de registre | R            | une valeur rejouée ou hydratée retrouve son état par son adresse  |
| component | `generic-component-runtime.spec.ts` |      1 | entrée de registre | R            | les outils voient le composant propriétaire d’un état             |
| component | `server-render-node.spec.ts`        |      1 | entrée de registre | R            | le rendu serveur transfère les valeurs d’état                     |
| component | `ssr-hydration.spec.ts`             |      8 | entrée de registre | R            | transfert et hydratation des valeurs d’état                       |
| component | `ssr-route-snapshot.spec.ts`        |      3 | entrée de registre | R            | transfert des valeurs d’état d’une page sous route                |
| ssr       | `server.spec.ts`                    |      1 | entrée de registre | R            | la démo SSR transfère les données autorisées                      |

Aucun test en échec ne dépend de R3 ni de R6. **Aucune suite n'éprouve donc
l'instantané d'un état.** De même, aucune suite n'éprouvait le retour arrière à
états homonymes ni le groupe de `craftRegisterFor` : une suite verte ne les
aurait pas montrés. Les remises R, M et RM n'ont été relancées que sur les
fichiers en échec ; elles n'y créent aucun nouvel échec.

<details>
<summary>La liste des 29 tests</summary>

| Fichier                     | Test                                                                                                                                        | Avec |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `craft-primitive-registry`  | craft primitive registry addresses a primitive by its host chain and name                                                                   | R    |
| `craft-primitive-registry`  | craft primitive registry writes a value back through the address                                                                            | R    |
| `craft-primitive-registry`  | craft primitive registry notifies observers when a registered state value changes                                                           | R    |
| `craft-primitive-registry`  | craft primitive registry Craft exceptions captures an invalid Date in an exception payload as "Invalid Date" and keeps the other primitives | R    |
| `craft-primitive-registry`  | craft primitive registry captures and restores a snapshot                                                                                   | R    |
| `craft-primitive-registry`  | craft primitive registry restores a replay snapshot when a unique primitive has a different instance ordinal                                | R    |
| `craft-primitive-registry`  | craft primitive registry keeps two instances of the same host apart                                                                         | R    |
| `craft-primitive-registry`  | craft primitive registry leaves a singleton host unnumbered                                                                                 | R    |
| `craft-primitive-registry`  | craft primitive registry keeps a global service lazily defined under a host out of that host                                                | R    |
| `craft-state-machine`       | craftStateMachine registers insertion methods so replay can invoke them by address                                                          | M    |
| `dev-tools-hook`            | the CraftTS DevTools page hook lists the live primitives with their owner chain and current value                                           | RM   |
| `dev-tools-hook`            | the CraftTS DevTools page hook notifies a subscriber with the id of the primitive that changed                                              | R    |
| `insert-typed-pipes`        | typed insertion pipes registers methods from every stateful primitive insertion for replay                                                  | M    |
| `named-primitive-work`      | the work of creating a named primitive still finds a recorded value by its normalized address                                               | R    |
| `named-primitive-work`      | the work of creating a named primitive still hands a hydrated value to the primitive it was read from                                       | R    |
| `generic-component-runtime` | a generic component at run time gives its name to the devtools as the owner of its primitives                                               | R    |
| `server-render-node`        | Craft server renderer without browser globals keeps the values of list rows, even a lone one, and sends the rest                            | R    |
| `ssr-hydration`             | Craft SSR and hydration renders deterministic HTML, CSS and a serializable state snapshot                                                   | R    |
| `ssr-hydration`             | Craft SSR and hydration keeps concurrent request state isolated                                                                             | R    |
| `ssr-hydration`             | transferred values of repeated rows never gives the state of two rows to the rows that replaced them                                        | R    |
| `ssr-hydration`             | transferred values of repeated rows never gives the state of one row to the rows that replaced them                                         | R    |
| `ssr-hydration`             | transferred values of repeated rows sends no row value, and says so even for an identical list                                              | R    |
| `ssr-hydration`             | transferred values of repeated rows takes nothing for content projected into a list row                                                     | R    |
| `ssr-hydration`             | transferred values of repeated rows still hands a primitive declared once its server value                                                  | R    |
| `ssr-hydration`             | transferred values of repeated rows never shows a row the state of another one                                                              | R    |
| `ssr-route-snapshot`        | SSR snapshot of a page under a route transfers the state of profile/:id                                                                     | R    |
| `ssr-route-snapshot`        | SSR snapshot of a page under a route transfers the state of tab/:id?                                                                        | R    |
| `ssr-route-snapshot`        | SSR snapshot of a page under a route transfers the state of \*\*                                                                            | R    |
| `server`                    | CraftTS SSR demo transfers the data the allowlist names                                                                                     | R    |

</details>

Les mêmes données sont dans `mesures/classement.json`.

## Les contrôles hors des suites

### Tirage aléatoire (`relecture/df3.spec.ts.txt`)

Rejoué sur le correctif final.

| Comparaison                                           | Programmes | Différences | Ordre seul |
| ----------------------------------------------------- | ---------: | ----------: | ---------: |
| `main` / production, lectures                         |     20 000 |           0 |          0 |
| `main` / production, effets qui écrivent              |     20 000 |           0 |          0 |
| `main` / production, effets qui écrivent, lu aussitôt |     20 000 |           0 |          0 |
| `main` / `main` (témoin)                              |      3 000 |           0 |          0 |
| `main` / `sansveille` (sensibilité)                   |      6 000 |         166 |          7 |

Le tirage du relecteur (`hasard.spec.ts.txt`) ajoute les états imbriqués,
`withProviders`, les fabriques, les schémas et les destructions. `main` contre
production : 20 000 programmes, 0 différence. Contre `sansveille` (3 000) : 7.
Contre `fusion` (3 000) : 0, il ne voit donc pas l'écart d'ordre de la fusion.

### Sondes de comportement

Celles de S0 et de sa PR, plus `ordre.spec.ts.txt`, `machine.spec.ts.txt` et les
scènes du relecteur.

- À zéro différence : `adv` (39 cas), `adv2` (14), `adv3` (8 028), `metier`
  (10), `sonde-e` (2), `ordre` (20), `machine` (9), `machine2` (3), `scenes`
  (13), `vue` (2), `historique` (2).
- Différentes : `comportement`, `limites`, `sonde-a` à `sonde-d` (32 cas). Les
  écarts lus portent sur l'adresse du registre, son `onChange`, l'instantané, le
  rejeu, la restauration par le registre, la garde de boucle, un symbole de plus
  dans `Reflect.ownKeys` et un rappel d'injecteur en moins. Plus aucun ne porte
  sur un nom d'hôte ou une étiquette. Pour les cas longs, la sortie lue est
  tronquée.

Le premier essai de `machine` a montré un écart : un état à racine
`deepYieldable` nommé par `include` était capturé par la copie, pas par `main`.
Le correctif est corrigé : seul le ref que tient l'application reçoit l'adresse.
`main` ignore donc ce ref en silence. La sonde n'y touche pas.

`onChange` : le seul du dépôt est celui du registre, lu par les seuls outils. Il
part avec les entrées, sauf sous une machine. La règle 2 cite `onChange` parmi ce
qui est gardé. Le coordinateur confirme : un état n'a pas de `onChange` à lui
(`state.ts` n'en contient aucun). La règle nommait à tort une chose qui n'existe
pas ; elle n'est pas réécrite, et rien n'est perdu de ce côté.

## La fusion écartée

Le premier jet faisait tourner l'insertion unique dans l'injecteur de l'état. Il
gagne un injecteur par état. Il change un ordre de destruction : une
`craftMethod` créée après l'insertion, dans son injecteur capturé, est détruite
après les fonctions exposées et non avant (`a, f, tard` au lieu de
`a, tard, f`). La règle 2 garde l'ordre de destruction : la fusion n'est pas dans
`etat-prod.diff`.

Elle reste en annexe (`fusion.diff`, variante `fusion`), pour chiffrer son prix.
Essais sur elle : `ordre`, 2 cas différents sur 20 (cet écart) ; `typecheck` à 0. Les suites n'ont pas été relancées sur cette variante.

## La page

La page est « Commandes » de E1, octet pour octet. Les bibliothèques de
`main`, `temoin` et `nus` sont la copie de P0
(`tmp/plancher/racines/main/`). Celles de `prod` sont les sources corrigées,
copiées sous `tmp/etat-prod/racines/prod/`. `diff -rq` entre les deux ne montre
que les 5 fichiers du correctif.

`verif.mjs` sort « Aucun raté. » (`mesures/verif.json`) : même DOM que `main` à
N=0, 1 et 200, les 21 gestes, les états d'attente, la saisie refusée, des nœuds
et des écouteurs stables, les témoins négatifs vus. La loupe (le contrôle des
retraits posé sur `main`) échoue comme attendu. Script : 409 838 octets contre
410 159 pour `main`.

`commun.mjs`, `verif.mjs` et `mesure.mjs` sont des copies de ceux de P0. P0 écrit
sous `tmp/plancher/` : ses constructions ne sont pas importées. Seul `remplacer`
l'est.

### Comptes par ligne, au démarrage (de 100 à 200 lignes)

| Compte                       | `main` | `nus` | `prod` | `sansveille` | `fusion` |
| ---------------------------- | -----: | ----: | -----: | -----------: | -------: |
| états                        |      2 |     0 |      2 |            2 |        2 |
| méthodes                     |      3 |     0 |      3 |            3 |        3 |
| entrées de registre          |      2 |     0 |      0 |            0 |        0 |
| méthodes de rejeu            |      3 |     0 |      0 |            0 |        0 |
| lecteurs d'instantané        |      2 |     0 |      0 |            0 |        0 |
| injecteurs étiquetés         |      5 |     0 |      5 |            5 |        5 |
| injecteurs                   |      9 |     2 |      9 |            9 |        7 |
| `onDestroy` sur `DestroyRef` |      9 |     0 |      2 |            0 |        2 |
| effets créés                 |      8 |     6 |      8 |            6 |        8 |
| façades                      |      2 |     0 |      2 |            2 |        2 |
| recherches d'enveloppe       |      5 |     0 |      5 |            5 |        5 |
| générateurs pilotés          |      6 |     0 |      6 |            6 |        6 |

L'état de production retire des inscriptions. Il ne retire ni injecteur, ni
étiquette, ni effet.

### L'écart qui reste avec les états nus (règle 8)

Par ligne au démarrage, `prod` fait en plus de `nus` : 7 injecteurs (dont les
5 étiquetés), 2 effets de veille avec leurs 2 `onDestroy`, 2 façades,
5 recherches d'enveloppe, 6 générateurs pilotés, et la création des 2 états et
des 3 méthodes.

La veille se chiffre par `sansveille` contre `prod`. `sansveille` change un
comportement : il ne sert qu'à cette règle. La fusion chiffre 2 injecteurs sur 7.
Le reste ne se sépare pas par ces comptes.

## Commandes

Depuis la racine du dépôt. Il faut `tmp/plancher/racines/main/`, les modules
Solid sous `tmp/coeur/solid/` et les racines de cette sonde.

```bash
export PATH=/opt/node24/bin:$PATH NX_DAEMON=false NX_NO_CLOUD=true
E=apps/framework-benchmark/research/etat-prod
R=tmp/etat-prod/racines

# Les racines, à refaire dans des dossiers neufs si elles manquent.
for v in prod sansveille fusion; do
  mkdir -p $R/$v && cp -r tmp/plancher/racines/main/. $R/$v/
  patch -d $R/$v -p1 < $E/etat-prod.diff
done
patch -d $R/sansveille -p1 < $E/sansveille.diff
patch -d $R/fusion -p1 < $E/fusion.diff

export PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers NODE_ENV=production
node $E/verif.mjs

# La mesure de référence : le coordinateur seul, machine calme.
for S in 1 2; do
  VARIANTES=main,temoin,solid,nus,prod,sansveille,fusion N=200 PASSES=15 \
    CHARGES=5 NOM=ref-$S node $E/mesure.mjs
done
```

Les suites et le classement, dans un arbre jetable sur `bdd4c812`, sans
`NODE_ENV=production` :

```bash
git apply <dépôt>/$E/etat-prod.diff
(cd libs/core && npx vitest run)
(cd libs/component && npx vitest run)
node tools/run-lib-vitest.mjs libs/ai/vitest.config.ts
(cd apps/demo-ssr && npx vitest run)
# Sauver les fichiers modifiés, puis pour R, M, RM :
node <dépôt>/$E/temoins.mjs R   # relancer les fichiers en échec, recopier
```

Les fichiers de `relecture/` se copient en `.spec.ts` sous `libs/core/src/lib/`.
La variable `SORTIE` donne le fichier JSON. `vue.spec.ts.txt` va sous
`libs/component/src/lib/`. `df3.spec.ts.txt` et `hasard.spec.ts.txt` chargent
deux copies du cœur par un chemin écrit en dur : à adapter.

## Limites

- La sonde répond pour `state` et `craftMethod`. Un vrai mode de production irait
  plus loin.
- Elle retire, elle n'optimise pas. L'écart avec les états nus n'est donc pas
  tout entier « le prix de l'écriture ».
- Une seule page, 200 lignes au plus. Le parcours mesuré n'appelle aucune
  méthode de ligne.
- Le transfert des valeurs d'état au serveur est perdu. C'est voulu.
- Lu dans le code : un `insertSelect` dans un état imbriqué dans une autre
  primitive peut publier dans le registre d'instantané de celle-ci.
- Les tirages `df3` et `hasard` ne couvrent pas les machines. Le tirage `mach` de
  la seconde relecture les couvre (12 000 programmes).
- Trois comportements restent perdus sous une machine (voir plus haut). Un vrai
  mode de production devrait les corriger.

## Fichiers

| Fichier                                 | Rôle                                                                    |
| --------------------------------------- | ----------------------------------------------------------------------- |
| `etat-prod.diff`                        | le correctif                                                            |
| `sansveille.diff`, `fusion.diff`        | les deux variantes annexes, sur le correctif                            |
| `commun.mjs`, `verif.mjs`, `mesure.mjs` | la page : constructions, contrôles, mesure                              |
| `temoins.mjs`                           | les remises du classement                                               |
| `mesures/`                              | `verif.json`, `classement.json`, les deux séries `page-n200-ref-*.json` |
| `relecture/`                            | les tirages, les sondes et les scènes                                   |

## Résultats

Mesure du coordinateur, seul, machine calme : deux séries de 15 passes à
5 chargements, 200 lignes, sept variantes (`mesures/page-n200-ref-1.json` et
`-2.json`). Même DOM pour toutes aux trois moments. Avant de mesurer, il a
relancé les cinq suites sur l'arbre corrigé (les mêmes 29 échecs, un par un) et
`verif.mjs` (« Aucun raté. », mêmes comptes).

Lecture habituelle : un écart est lisible s'il dépasse 10 % et trois fois
l'écart médian du témoin, dans les deux séries.

### Écart à `main`, série 1 / série 2

| Variante                              | Démarrage           | Aller              | Retour            |
| ------------------------------------- | ------------------- | ------------------ | ----------------- |
| témoin (second `main`)                | -1,2 / -1,3 %       | -2,9 / +0,7 %      | -0,5 / -1,7 %     |
| écart médian du témoin                | 3,7 / 5,5 %         | 3,2 / 4,3 %        | 11,2 / 3,3 %      |
| **état de production**                | **-12,4 / -12,3 %** | **-8,1 / -13,6 %** | **-5,7 / -2,2 %** |
| lisible ?                             | oui / non           | non / oui          | non / non         |
| états nus de P0                       | -35,6 / -36,9 %     | -35,0 / -38,2 %    | -39,2 / -38,6 %   |
| `sansveille` (change un comportement) | -12,3 / -11,6 %     | -22,3 / -22,5 %    | -14,0 / -10,5 %   |
| `fusion` (change un ordre)            | -12,1 / -7,0 %      | -12,8 / -10,0 %    | -3,7 / -1,7 %     |

Les états nus sont lisibles partout, comme dans P0 (33 à 40 %).

### Temps médians (ms) et rapport à Solid

| Variante           | Démarrage     | Aller       | Retour      | Rapport à Solid                        |
| ------------------ | ------------- | ----------- | ----------- | -------------------------------------- |
| `main`             | 152,6 / 153,4 | 59,2 / 58,1 | 73,7 / 72,6 | 5,4 / 5,5, puis 5,1 / 5,0 et 5,2 / 5,1 |
| état de production | 133,7 / 134,5 | 54,4 / 50,2 | 69,5 / 71,0 | 4,7 / 4,8, puis 4,7 / 4,3 et 4,9 / 5,0 |
| états nus          | 98,3 / 96,8   | 38,5 / 35,9 | 44,8 / 44,6 | 3,5 / 3,5, puis 3,3 / 3,1 et 3,2 / 3,1 |
| Solid              | 28,2 / 27,9   | 11,5 / 11,6 | 14,1 / 14,3 | 1                                      |

### Verdict (règle 7)

**Le gain de l'état de production n'est lisible dans les deux séries à aucun des
trois moments.** Il vaut environ 12 % au démarrage, 8 à 14 % à l'aller, 2 à 6 %
au retour. C'est le troisième cas de la règle : moins de 10 %, ou pas lisible.

**Le gain du plancher venait de ce qu'un état complet ne peut pas retirer.** La
piste s'arrête là.

La raison est dans les comptes. Ce que seuls le rejeu, les outils, l'instantané
et l'hydratation lisent, ce sont des inscriptions : 2 entrées de registre,
3 méthodes de rejeu, 2 lecteurs d'instantané et 7 `onDestroy` par ligne. Les
retirer ne retire ni injecteur, ni effet. Les noms d'hôte et les injecteurs
étiquetés, que le cadre voulait retirer, sont lus par les journaux,
`injectHostName`, `craftRegisterFor` et l'historique d'une machine : la règle 2
les garde.

### D'où vient l'écart qui reste avec les états nus (règle 8)

L'écart entre l'état de production et les états nus est d'environ 24 points au
démarrage, 22 à 30 à l'aller et 33 à 36 au retour.

- **La veille** (un effet par état, qui suit sa valeur) : rien au démarrage,
  9 à 14 points à l'aller, 5 à 8 au retour (`sansveille` contre l'état de
  production). On ne peut pas la retirer : sans elle, 536 programmes sur 20 000
  se comportent autrement.
- **Deux injecteurs sur neuf** (`fusion`) : rien de lisible.
- **Le reste ne se sépare pas** par ces comptes : 7 injecteurs dont 5 étiquetés,
  2 façades, 5 recherches d'enveloppe, 6 générateurs pilotés, et la création
  même de 2 états et 3 méthodes par ligne.

### Ce que la sonde ne dit pas

- Elle retire, elle n'allège pas. Rendre ces injecteurs moins chers sans rien
  perdre reste possible ; c'est le travail de la PR 272, pas un mode à part.
- Elle ne tient pas à la lettre : trois comportements restent perdus sous une
  machine. La page mesurée n'en dépend pas.
- Une seule page, 200 lignes, aucun appel de méthode de ligne.

### Suite : des scènes portées en tests

Sept des huit comportements perdus en chemin n'étaient vus par aucun test du
dépôt. Six tests les protègent maintenant, dans une PR de tests seuls
(craft-ts/craft-ts#287) : le retour arrière d'une machine avec deux états de
même nom, le groupe de `craftRegisterFor`, `injectHostName` dans une méthode et
vu par une enveloppe, l'instantané d'un état, et la saisie gardée après
l'hydratation. Chacun passe sur `main` et échoue sur la copie où le comportement
était perdu.
