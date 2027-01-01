# Sonde C0 : retraits, variantes de page, profil

Tous les temps cités ici sont indicatifs. Les séries de référence sont celles de
`mesure.mjs`, lancé seul.

## Les fichiers

| Fichier              | Rôle                                                       |
| -------------------- | ---------------------------------------------------------- |
| `retraits.mjs`       | Les retraits (greffon Vite) et le greffon des comptes.     |
| `variantes-page.mjs` | Les variantes de la page « Commandes ».                    |
| `comptes.mjs`        | Les comptes au démarrage, à l'aller et au retour.          |
| `verif-retraits.mjs` | Même DOM, comptes annulés, témoins de sensibilité, fuites. |
| `profil.mjs`         | La décomposition par postes.                               |

## Les neuf retraits « rejeu et outils »

Le greffon remplace un motif exact dans la copie du moteur, à la construction.
Il échoue si le motif n'est pas trouvé une seule fois. Aucun fichier n'est
modifié. Le détail (où, quoi, ce que ça casse) est dans `RETRAITS`, dans
`retraits.mjs`.

| Nom           | Ce qui est retiré                             | Ce qui casse                                |
| ------------- | --------------------------------------------- | ------------------------------------------- |
| `registre`    | entrée et `changeWatch` par état et requête   | transfert serveur, points de reprise, rejeu |
| `methodes`    | inscription de chaque méthode pour le rejeu   | rejeu                                       |
| `instantanes` | lecteurs d'instantané, suivi des effets       | `takeAppSnapshot`, panneau des outils       |
| `liens`       | lien de rejeu par élément                     | capture et résolution de cible              |
| `contexte`    | contexte d'exécution des méthodes             | `injectStateMethodRuntimeContext`, publique |
| `etiquettes`  | étiquettes d'hôte, injecteurs qui les portent | adresses, noms des journaux, corrélation    |
| `identite`    | identité de rendu                             | hydratation, rendu serveur, `deferNode`     |
| `enveloppes`  | recherches d'enveloppes et d'observateurs     | rien, hors jeton posé à la main             |
| `noms`        | `data-craft-name`, noms de contenu            | localisateurs, scènes de test               |

`ɵwithActiveReactiveReader` n'est pas retiré.

## Les configurations

- `borne` : les neuf. La règle 6 lit celle-ci.
- `borne-stricte` : les neuf sauf `contexte` (le contexte d'exécution des méthodes,
  `injectStateMethodRuntimeContext`). Elle n'est pas « sans changement public » :
  le retrait `etiquettes` vide aussi `HostName`, `injectHostName` et
  `HOST_TAG_LIST`, exportés par le cœur, et change le champ `from` des journaux
  (relevé par le relecteur).
- `sans-<nom>` : un retrait seul.
- `borne-moins-<nom>` : les neuf sauf un. Les retraits se renforcent : le gain
  d'un retrait se lit des deux côtés (`sans-<nom>` contre `main`, `borne`
  contre `borne-moins-<nom>`).
- `hors-borne-membres` : `markMembers: false` dans `state()`. Ce n'est pas du
  rejeu. Ne s'ajoute jamais à la borne.

La borne n'est pas un gain promis : elle coupe des fonctions. Un mode paresseux
garderait des drapeaux et une part du travail. Elle ne touche pas la part fixe
du démarrage (chargement et analyse du script).

## Les variantes de page

Seuls `LigneCommande` et `LigneArticle` sont réécrits. Les sources s'écrivent
sous `tmp/coeur/pages/` avec `node .../variantes-page.mjs`.

Échelle : chaque barreau retire une brique au précédent. La différence entre
deux barreaux mesure la brique.

| Variante            | Retiré en plus              | Limite                                        |
| ------------------- | --------------------------- | --------------------------------------------- |
| `v0-reecrite`       | rien                        | doit valoir `main` (mêmes comptes)            |
| `v1-sans-methode`   | les `craftMethod`           | les boutons ne font plus rien                 |
| `v2-sans-insertion` | l'insertion vide            |                                               |
| `v3-sans-etat`      | les états locaux            | créer ET lire l'état : 600 lectures en moins  |
| `v4-corps-simple`   | le `function*` du composant | un générateur vide, pas un corps avec état    |
| `v5-sans-ifnode`    | l'`ifNode` fermé            |                                               |
| `v6-sans-ecouteur`  | les clics de ligne          |                                               |
| `v7-sans-liaison`   | les fonctions des liaisons  | la valeur se lit par `craftUse` dans le corps |
| `v8-sans-composant` | `craftComponent` par ligne  |                                               |

Une brique retirée tard ne porte que ce que les précédentes lui ont laissé.
L'aller démonte les lignes et monte les articles : la différence contient les
deux.

Ajouts à la page d'origine, un par ligne et par article : `p1-etat-en-plus`,
`p2-etat-et-methode-en-plus` (`p2 - p1` : insertion et méthode),
`p3-computed-en-plus` (jamais lu), `p4-service-en-plus` (fourni et lu).

## Ce qui est vérifié

`verif-retraits.mjs` (environ 4 minutes, indicatif) :

- R1 : les 21 configurations et un témoin, parcours entier et trois moments, à
  N=0 et N=200 : même DOM que `main`, aucune erreur de page.
- R2 : `borne` et `borne-stricte`, « vu » avant « retirer » : même DOM.
- R3 : les 13 variantes, trois moments à N=0 et N=200. Parcours entier pour
  `v0` et `p1` à `p4`, qui gardent leurs boutons.
- R4 : chaque retrait annule son compte.
- R5 : sans `aria-expanded`, 12 lectures diffèrent.
- R6 : vingt allers et retours, ramasse-miettes forcé. Voir ci-dessous.

## Comptes (N=200)

| Au démarrage                  | `main` | `borne` |
| ----------------------------- | -----: | ------: |
| composants                    |    203 |     203 |
| éléments                      |  1 413 |   1 413 |
| états                         |    402 |     402 |
| méthodes                      |    602 |     602 |
| injecteurs                    |  1 846 |     436 |
| effets créés                  |  1 616 |   1 213 |
| dont `changeWatch`            |    403 |       0 |
| entrées du registre           |    403 |       0 |
| `onDestroy` (les trois voies) |  5 123 |      91 |
| liens de rejeu                |  1 413 |       0 |
| identités de rendu            |  2 218 |       1 |

L'aller et le retour sont dans `mesures/verif-retraits.json`.

## Fuites : deux constats sur `main`, hors retraits

- `main` perd un effet par aller-retour : la veille de `preservedResource`
  (`createQueryRef`) n'est pas arrêtée. La borne aussi.
- Le tas de `main` croît : 12,55 Mo après un aller-retour, 16,11 Mo après
  vingt. La borne passe de 9,21 à 10,22 Mo et se tasse. La table `occurrences`
  du registre des primitives n'est jamais vidée : 1 008 clés après un
  aller-retour, 7 058 après onze.

Nœuds DOM et écouteurs sont stables des deux côtés. La borne n'ajoute pas de
fuite sur ce parcours. Les autres parcours ne sont pas couverts.

## Le profil

`profil.mjs` range chaque échantillon dans un poste : ramasse-miettes ; puis
mise en page forcée et script de mesure ; puis le premier « outil » reconnu au
nom dans la pile ; puis le fichier de la première fonction du moteur. Le temps
natif du DOM va à son appelant. `(program)` reste dans « analyse du script et
natif sans pile » : il contient l'analyse, et aussi du travail du navigateur
que le profil ne nomme pas. Le script contrôle que la somme des postes égale le
total et que « divers » reste sous 5 %.

Dernier profil : `mesures/profil-n200.json`.

## Commandes

```sh
export PATH=/opt/node24/bin:$PATH NX_DAEMON=false NX_NO_CLOUD=true NODE_ENV=production
export PLAYWRIGHT_BROWSERS_PATH=/home/user/craft-ts/tmp/pw-browsers
D=apps/framework-benchmark/research/coeur
node $D/verif-retraits.mjs
node $D/profil.mjs
node $D/comptes.mjs
# Références, N=200, deux fois, puis la part fixe.
V=main,temoin,borne,borne-stricte,solid
VARIANTES=$V N=200 PASSES=15 CHARGES=5 NOM=borne-1 node $D/mesure.mjs
VARIANTES=$V N=200 PASSES=15 CHARGES=5 NOM=borne-2 node $D/mesure.mjs
VARIANTES=$V N=1 PASSES=15 CHARGES=5 NOM=fixe node $D/mesure.mjs
# Échelle des briques.
E=main,temoin,page-v0-reecrite,page-v1-sans-methode,page-v2-sans-insertion
E=$E,page-v3-sans-etat,page-v4-corps-simple,page-v5-sans-ifnode
E=$E,page-v6-sans-ecouteur,page-v7-sans-liaison,page-v8-sans-composant
VARIANTES=$E NOM=echelle-1 node $D/mesure.mjs
# Classement des retraits.
C=main,temoin,borne
for r in registre methodes instantanes liens contexte etiquettes identite enveloppes noms
do C=$C,borne-moins-$r; done
VARIANTES=$C NOM=classement-1 node $D/mesure.mjs
```
