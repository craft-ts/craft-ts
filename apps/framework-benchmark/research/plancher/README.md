# Sonde P0 : le plancher d'un mode très rapide

Statut : recherche. Rien ne change sous `libs/`. Les temps de référence sont
ceux du coordinateur, en fin de page ; ailleurs, les temps sont indicatifs.

## But

Mesurer le plancher d'un « mode très rapide » sur la page à lignes
« Commandes », à 200 lignes. La sonde croise deux leviers : le rendu rapide de
E1 et des états nus. C'est un plancher, pas un mode. Il ne dit rien du rejeu, de
l'hydratation ni des outils.

## Variantes

| Variante   | Rendu                 | États de la page |
| ---------- | --------------------- | ---------------- |
| `main`     | le moteur actuel      | les vrais        |
| `temoin`   | seconde construction  | les vrais        |
| `solid`    | la jumelle de C0      | signaux Solid    |
| `rapide`   | la variante rapide E1 | les vrais        |
| `nus`      | le moteur actuel      | de simples       |
| `plancher` | la variante rapide E1 | de simples       |

Le moteur est le `main` du jour (`bdd4c812`), copié sous
`tmp/plancher/racines/main/`. Le `libs/` de la branche n'est jamais construit :
`commun.mjs` lève si un de ses modules entre dans un paquet.

## Règles, écrites avant de lancer

1. Rien dans libs/. Tout va sous
   apps/framework-benchmark/research/plancher/ et tmp/plancher/.
2. Même page avant de mesurer. Chaque variante affiche le même DOM que main à
   chaque moment du parcours (démarrage, seconde page, retour), ses clics et sa
   saisie refusée font la même chose, et un témoin négatif montre que le
   contrôle voit une différence.
3. Les états nus le sont vraiment : les comptes montrent zéro entrée de registre
   et zéro injecteur étiqueté par ligne dans nus et plancher. Et ils restent
   réactifs : un clic met la ligne à jour.
4. Un relecteur adverse cherche ce qui fausserait le plancher, dans les deux
   sens : un état nu qui saute un travail dont la page a besoin, ou qui en garde
   un qu'un mode très rapide n'aurait pas ; une jumelle Solid avantagée ou
   désavantagée. Un seul tour de correction.
5. Mesure par le coordinateur seul : deux séries de 15 passes à cinq
   chargements, main, sa copie, Solid et les trois variantes.
6. La réponse est le rapport du plancher à Solid aux trois moments.
7. On dit aussi ce que vaut chaque levier seul (rapide et nus face à main).

## Comment la page reste la même

La source de la page est celle de E1, octet pour octet
(`../enregistrement/e1/page/main.ts.txt`). Un greffon Vite regarde qui importe.
Pour la page seule :

- `@craft-ts/core` devient `etat-nu.ts` (`nus`, `plancher`) ;
- `@craft-ts/component` devient `composant-rapide.ts` (`rapide`, `plancher`).

Les bibliothèques gardent le vrai cœur. Le même `etat-nu.ts` sert aux deux
rendus.

## L'état nu

`etat-nu.ts` réexporte `@craft-ts/core` et remplace trois noms.

- `state` : un signal d'alien-signals, un lecteur, l'insertion exécutée une
  fois avec `{ update }`.
- `craftMethod` : la fonction de la page, posée sur le lecteur. Rien d'autre.
- `craftService` : le vrai. Pendant le corps d'un service, `state` et
  `craftMethod` restent les vrais.

Ce qu'il garde, et pourquoi :

| Gardé                              | Pourquoi                                          |
| ---------------------------------- | ------------------------------------------------- |
| un signal d'alien-signals, brut    | sans lui, un clic ne met rien à jour              |
| un lecteur qui rend un générateur  | la page écrit `yield*`, et `ifNode` reçoit l'état |
| l'objet `Fini`                     | `yield* state(…)`, `yield* quantite.plus()`       |
| les méthodes posées sur le lecteur | la page écrit `quantite.plus`                     |
| `update`, seul membre du contexte  | les lignes n'emploient que lui                    |

Restent vrais : les deux services fournis par un composant, leurs états et leurs
méthodes, la `query`, `craftComputed`, `CraftHttpClient`, le routeur,
`withProviders`, et les entrées de composant.

## Ce qu'un état nu abandonne

| Abandonné                                          | La page s'en sert ?                            |
| -------------------------------------------------- | ---------------------------------------------- |
| registre, adresse, rejeu des méthodes              | non                                            |
| instantané de l'application, hydratation           | non                                            |
| nom, identité et observateurs de lecture, outils   | non                                            |
| injecteurs `state:`, `method:`, d'insertion        | non                                            |
| injection et enveloppes de fonctions dans méthodes | non, les méthodes de ligne sont des flèches    |
| `withProviders` sur un état, `.pipe`               | non                                            |
| schéma, exceptions                                 | non, le refus de saisie est dans un service    |
| `set`, `patch`, `state`, `insertions`              | pas dans les lignes ; les appeler lève         |
| `source$`, `onChange`, état dérivé                 | non                                            |
| lecture seule marquée                              | non                                            |
| création paresseuse au `yield*`                    | non, la page écrit toujours `yield* state`     |
| résultat de `yield* craftMethod(…)`                | non                                            |
| compte de cycle à l'écriture brute                 | les clics passent par un lot (lu dans le code) |

Le rendu rapide abandonne en plus `data-craft-root`, des commentaires `craft-…`,
et tout ce que liste « Non couvert » du [README de E1](../enregistrement/e1/README.md).

## Fichiers

| Fichier                   | Rôle                                             |
| ------------------------- | ------------------------------------------------ |
| `etat-nu.ts.txt`          | remplace `@craft-ts/core` pour la page           |
| `composant-rapide.ts.txt` | remplace `@craft-ts/component` pour la page      |
| `commun.mjs`              | les six constructions                            |
| `verif.mjs`               | les règles 2 et 3 ; code 1 au premier bilan raté |
| `mesure.mjs`              | la règle 5 ; `etat/mesure-page.mjs`, autre ordre |
| `part-lignes.mjs`         | part fixe et part des lignes, de N=200 et N=1    |
| `mesures/verif.json`      | résultats de `verif.mjs`                         |

La page, `rt-e1.ts.txt`, la jumelle Solid, le parcours et le greffon des comptes
sont lus sur place dans `../enregistrement/e1`, `../coeur` et `../etat`.

`mesure.mjs` diffère de `etat/mesure-page.mjs` sur l'ordre de passage. La
rotation renversée d'avant ne donnait que trois rangs sur six à chaque variante.
Le carré de Williams donne les six : exactement sur 6 passes, à un près sur 15
(2 ou 3 fois chaque rang). La sortie note aussi la version de Vite.

## Contrôles et résultats relevés

`verif.mjs` sort « Aucun raté. » (`mesures/verif.json`).

| Contrôle                            | Résultat                                                 |
| ----------------------------------- | -------------------------------------------------------- |
| C1, parcours et moments, N=0 et 200 | 21 et 3 lectures, 0 différence pour les cinq             |
| C1, moments à N=1                   | 3 lectures, 0 différence pour les cinq                   |
| C2, « vu » avant « retirer »        | 0 différence (`temoin`, `rapide`, `nus`, `plancher`)     |
| C3, états d'attente                 | 3 lectures, 0 différence pour les cinq                   |
| C4, un clic met à jour              | les six variantes, N=0 et 200                            |
| C5, saisie refusée                  | `CMDA` inchangé, puis `CMDABC`, dans les six             |
| C6, comptes                         | voir ci-dessous                                          |
| C7, 1 puis 20 allers et retours     | nœuds et écouteurs stables, tas sous `main` + 10 %       |
| C8, témoins négatifs                | tous vus                                                 |
| C9, modules                         | une copie d'alien-signals et de solid-js, page identique |

Comptes par ligne, de 100 à 200 lignes, au démarrage :

| Compte               | `main` | `rapide` | `nus` | `plancher` |
| -------------------- | -----: | -------: | ----: | ---------: |
| états                |      2 |        2 |     0 |          0 |
| méthodes             |      3 |        3 |     0 |          0 |
| entrées de registre  |      2 |        2 |     0 |          0 |
| injecteurs étiquetés |      5 |        5 |     0 |          0 |
| façades              |      2 |        2 |     0 |          0 |
| injecteurs           |      9 |        9 |     2 |          2 |
| effets créés         |      8 |        7 |     6 |          5 |

Dans `nus` et `plancher`, les huit comptes de la règle 3 ne croissent à aucun des
trois moments. Les deux injecteurs par ligne qui restent viennent du rendu.

Nœuds après vingt tours : 6055 (`main`, `nus`), 5650 (`rapide`, `plancher`). Le
rendu rapide pose moins de commentaires. Écouteurs : 832 partout.

Témoins : `sans-aria` diffère dès « départ » ; `fige` (états nus qui ne lisent
plus le signal) dès « + ligne 1 » ; `refus` et `sans-resync` sur « saisie
refusée » et « saisie longue » seulement ; `loupe` (règle 3 posée sur `rapide`)
échoue comme attendu.

## Commandes

Depuis la racine du dépôt. Il faut `tmp/plancher/racines/main/` et les modules
Solid sous `tmp/coeur/solid/` (voir [C0](../coeur/README.md)).

```bash
export PATH=/opt/node24/bin:$PATH NX_DAEMON=false NX_NO_CLOUD=true
export PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers NODE_ENV=production
P=apps/framework-benchmark/research/plancher

node $P/verif.mjs

# La mesure de référence : le coordinateur seul, machine calme. N=200 répond à
# la règle 5. N=1, en plus, donne la part fixe.
for S in 1 2; do
  for N in 200 1; do
    VARIANTES=main,temoin,solid,rapide,nus,plancher N=$N PASSES=15 CHARGES=5 \
      NOM=ref-$S node $P/mesure.mjs
  done
  NOM=ref-$S node $P/part-lignes.mjs
done
```

Lancer les scripts depuis leur place. Une copie hors de
`apps/framework-benchmark/` prend le Vite de la racine (8.2.2, pas 8.3.1) et
des paquets un peu différents.

## Ce qui penche dans un sens ou dans l'autre

Tous les temps de cette section sont indicatifs : un à deux chargements par
variante. Ils donnent un ordre de grandeur, pas un résultat.

### La part fixe

Au démarrage, la plus grande part du temps de `plancher` ne dépend pas des
lignes : 63 et 65 % dans les séries de référence (39,6 et 37,1 ms à N=1, contre
63,1 et 57,0 à N=200 ; Solid : 13,3 et 12,4 contre 24,6 et 22,7). Ni le rendu
rapide ni les états nus ne touchent cette part : compilation du paquet, puis
montage, routeur, services et `query`. Les premiers essais, indicatifs, la
lisaient entre 58 et 75 %.

Le rapport brut du démarrage ne dit donc pas ce que coûtent les lignes.
`part-lignes.mjs` publie les deux ; voir « Résultats ». La réponse de la sonde
(règle 6) reste le rapport brut.

À l'aller et au retour, la part fixe est plus petite : environ un quart des
temps chauds de `plancher` (3,4 et 4,8 ms à N=1 ; Solid 1,4 et 2,7).

### Ce qui reste et pèse sur `plancher` (rapport trop haut)

| Biais                                                  | Poids estimé                                            |
| ------------------------------------------------------ | ------------------------------------------------------- |
| part fixe du démarrage                                 | voir ci-dessus                                          |
| paquet : 419 Ko, contre 410 (`main`) et 35 (Solid)     | démarrage : au plus 10 ms, l'écart de charge avec Solid |
| `rapide` et `plancher` embarquent aussi l'interpréteur | non isolé ; il ne monte rien, mais il est chargé        |
| charges de rejeu de `rt-e1` (adresse, deux injecteurs) | aller 0 à 5 %, retour 0 à 15 %, au niveau du bruit      |
| un générateur par lecture, imposé par `yield*`         | compris dans la ligne du dessus (essai « strict »)      |

Le poids des charges de rejeu vient d'un essai qui les retire d'une copie de
`rt-e1`, à même DOM. Le relecteur lit 5 % à l'aller et 15 % au retour. Ma
reprise ne voit aucun gain à N=200. La sonde garde `rt-e1` sans retouche : ce
plancher est celui de ce rendu, pas de toute conception.

### Ce qui flatte `plancher` (rapport trop bas)

| Biais                                                                    | Poids estimé                                   |
| ------------------------------------------------------------------------ | ---------------------------------------------- |
| la mise en page forcée est dans le temps, commune à tous                 | fort sur le rapport : voir ci-dessous          |
| pas de `compositionstart` ni `compositionend`                            | négligeable en temps : par page, pas par ligne |
| pas de second écouteur `input` sur le champ contrôlé                     | idem                                           |
| pas de `data-craft-root`, moins de commentaires (3441 nœuds contre 3645) | nul face à Solid, qui n'en pose aucun          |
| signal brut dans l'état nu                                               | aucun surcoût vu avec `ɵcraftPrivateCell`      |
| ni adresse, ni registre, ni nettoyage dans l'état nu                     | voulu ; aucun geste de la page ne le montre    |

La mise en page est du travail réel et visible. Mais elle est la même partout.
Au profil, la fonction qui la force prend environ 5 ms à l'aller, pour Solid
comme pour les autres : près de la moitié du temps de Solid (un tiers dans ma
reprise). Le rapport des scripts seuls est donc plus grand que le rapport
publié.

Le champ des variantes `rapide` et `plancher` ne gère pas la saisie par méthode
d'entrée (IME) : la resynchronisation peut couper une composition en cours (lu
dans le code, non essayé). `main` et `nus` la gèrent. Le parcours ne le voit
pas. Le [README de E1](../enregistrement/e1/README.md) le liste déjà.

Aucun travail n'est remis après le repère : au repère, le DOM est le DOM final,
les effets de l'ancienne page sont arrêtés et la dernière ligne répond à un
clic (essayé à N=1 et 200).

### La jumelle Solid

Elle fait le même travail visible : même DOM, mêmes routes, mêmes requêtes. Elle
ne change pas : les rapports restent comparables avec C0 et S0.

| Choix de la jumelle                                 | Poids estimé, à chaud                                        |
| --------------------------------------------------- | ------------------------------------------------------------ |
| clics délégués (9 écouteurs vivants contre 806)     | 0 à 9 %                                                      |
| `For` par valeur sur les articles, pas par position | 0 % chez le relecteur, 18 à 29 % dans ma reprise : mal connu |
| `fetch` simple, sans client HTTP ni test du statut  | non chiffré ; dans la part fixe                              |
| aucun attribut de repérage                          | non chiffré                                                  |
| freins : transition du routeur, un contexte lu      | non chiffrés (lu dans le code)                               |

Sur le premier aller et le premier retour, ceux que la mesure chronomètre, ma
reprise ne voit pas de différence pour les deux premiers choix.

## Limites

- Une seule page, 200 lignes.
- C'est un rendu existant croisé avec des états nus, pas une borne théorique.
- L'état nu ne vaut que pour cette page.
- Le parcours mesuré ne clique dans aucune ligne.
- « Même DOM » s'entend hors repères `data-craft-*` et commentaires.
- Le tas croît entre un et vingt tours dans toutes les variantes CraftTS, `main`
  compris. La cause n'est pas cherchée.

## Résultats

Séries du coordinateur, seul sur la machine, après avoir relancé `verif.mjs`
(« Aucun raté. »). 15 passes à cinq chargements, deux séries à N=200 et deux à
N=1. Brut allégé : `mesures/page-n200-ref-*.json`, `mesures/page-n1-ref-*.json`,
`mesures/part-lignes-ref-*.json`. Un écart est lisible s'il dépasse 10 % et
trois fois l'écart médian de `main` à sa copie (3,7 à 7,0 % à N=200), dans les
deux séries : tous ceux du premier tableau le sont.

### 200 lignes

Médianes en ms pour `main` et Solid ; écart à `main` et rapport à Solid pour les
variantes.

| Variante   | Démarrage                       | Aller                           | Retour                          |
| ---------- | ------------------------------- | ------------------------------- | ------------------------------- |
| `main`     | 133,4 et 121,5 (5,4 et 5,4 ×)   | 50,6 et 50,0 (4,6 et 5,6 ×)     | 63,3 et 62,0 (4,7 et 5,5 ×)     |
| `rapide`   | −20 et −24 % (4,3 et 4,1 ×)     | −27 et −35 % (3,4 et 3,6 ×)     | −19 et −24 % (3,8 et 4,2 ×)     |
| `nus`      | −35 et −33 % (3,5 et 3,6 ×)     | −34 et −38 % (3,0 et 3,4 ×)     | −35 et −40 % (3,0 et 3,3 ×)     |
| `plancher` | −53 et −53 % (**2,6 et 2,5 ×**) | −59 et −62 % (**1,9 et 2,1 ×**) | −62 et −64 % (**1,8 et 2,0 ×**) |
| Solid      | 24,6 et 22,7                    | 11,0 et 9,0                     | 13,6 et 11,3                    |

- **Règle 6 : entre 2 et 3 fois Solid.** Le plancher est à 2,5 à 2,6 fois au
  démarrage, 1,9 à 2,1 à l'aller, 1,8 à 2,0 au retour. Un gain réel, pas un mode
  proche de Solid : pause, Romain décide.
- **Règle 7 : les deux leviers pèsent et se cumulent.** Le rendu rapide seul
  gagne 19 à 35 %, les états nus seuls 33 à 40 %, sans second rendu à écrire. Les
  deux ensemble gagnent un peu plus que leur produit.
- Depuis `E1`, le rendu rapide a pris du poids : 11 à 21 % alors, 19 à 35 % ici.
  Les PR 270 et 272 ont allégé le cœur entre-temps.

### Une ligne, et la part des lignes

À N=1, tout est part fixe : script, routeur, services, `query`.

| Variante   | Démarrage, N=1              | Part des lignes au démarrage (N=200 moins N=1) |
| ---------- | --------------------------- | ---------------------------------------------- |
| `main`     | 45,9 et 41,8 (3,5 et 3,4 ×) | 87,5 et 79,7, soit 7,7 fois Solid              |
| `nus`      | 44,9 et 42,6 (3,4 et 3,4 ×) | 42,2 et 39,1, soit 3,7 et 3,8 fois             |
| `rapide`   | 40,7 et 39,6 (3,1 et 3,2 ×) | 65,5 et 52,5, soit 5,8 et 5,1 fois             |
| `plancher` | 39,6 et 37,1 (3,0 et 3,0 ×) | 23,5 et 19,9, soit **2,1 et 1,9 fois**         |
| Solid      | 13,3 et 12,4                | 11,3 et 10,3                                   |

- **La part fixe reste à 3 fois Solid dans toutes les variantes** : aucun des
  deux leviers ne la touche. Elle fait 63 à 65 % du démarrage de `plancher`.
- **Pour les lignes seules, `plancher` est à 1,9 à 2,1 fois Solid au démarrage**,
  1,9 et 2,2 à l'aller, 1,6 et 1,8 au retour. C'est une différence de deux
  séries, plus bruitée que le brut : l'écart du témoin va jusqu'à 9,5 % à N=1.
- Le script pèse 419 Ko contre 35 pour Solid.

### Ce que la sonde dit

- **Environ 2 fois Solid est le plancher pour passer d'une page à l'autre**, avec
  ce rendu et des états réduits au strict besoin de cette page.
- **Le premier affichage reste plus loin, à 2,5 fois**, à cause de la part fixe.
  S'en approcher demanderait un troisième chantier : le poids du script et le
  démarrage du routeur, des services et de la requête.
- **Un vrai mode serait au-dessus de ce plancher** : l'état nu ne sait faire que
  ce que les lignes de cette page demandent, et le rendu rapide ne couvre que 7
  sortes de nœuds sur 19.
- **Dans ce mode, pas de rejeu, d'outils ni d'hydratation** pour les états
  concernés : ils n'ont ni nom, ni adresse, ni registre.
