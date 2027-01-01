# Sonde C0 : la jumelle Solid et la mesure commune

La page est « Commandes », celle de E1
(`../enregistrement/e1/page/`), sans changement. Le moteur mesuré est la copie
de `main` avec la PR 270, sous `tmp/coeur/racines/main`. Les retraits et les
variantes de page sont décrits à part.

## Les fichiers

- `solid/main.tsx.txt`, `solid/index.html.txt` : la jumelle.
- `solid/package.json.txt` : `solid-js` 1.9.18 et `@solidjs/router` 1.0.3.
- `commun.mjs` : construire une variante, la servir, la parcourir, la mesurer.
- `verif-jumelle.mjs` : la jumelle fait-elle la même page ?
- `mesure.mjs` : les trois temps, pour le coordinateur.
- `mesures/verif-jumelle.json` : le dernier relevé de la vérification.

## La jumelle

| Page CraftTS                                | Solid                                              |
| ------------------------------------------- | -------------------------------------------------- |
| service « commandes » et `provideCommandes` | `creerCommandes()` et un `createContext`           |
| `state` `filtre`, `expediees`               | `createSignal`                                     |
| `query` sur le filtre                       | `createResource(filtre, ...)`, `fetch` puis `json` |
| `ifNode` du chargement                      | `Show` sur `!liste.loading`, avec `fallback`       |
| `forNode` suivi par `id`                    | `For`                                              |
| `LigneCommande` et ses deux états           | un composant, deux `createSignal`, un `Show`       |
| service « brouillon »                       | `creerBrouillon()` et un `createContext`           |
| champ contrôlé qui refuse des saisies       | `onInput` : écrire, puis remettre la valeur        |
| `forNode` suivi par position                | `For` (voir plus bas)                              |
| `CraftRouterOutlet`, `CraftRouter.navigate` | `Router`, deux `Route`, `useNavigate`              |
| textes composés                             | un gabarit JS, pour un seul nœud texte             |

Le routeur est l'officiel, en 1.0.3. La version 2 demande Solid 2 et ne
s'installe pas avec la 1.9.18 du banc. `solid-js` et le routeur sont installés
sous `tmp/coeur/solid`, pour que la page et le routeur prennent la même copie.

La construction emploie le greffon `vite-plugin-solid` du banc, sans option.
`productionOnly()` et `minify: 'oxc'` sont les mêmes que pour CraftTS. La page
reçoit la même préparation : `fetch` remplacé, réponse immédiate.

## Une différence de sens

On clique « vu » sur une ligne, puis « Retirer le premier ». CraftTS remet les
lignes à « vu 0 » : la liste est suivie par position, et l'état d'une ligne se
perd quand son élément change. `For` suit la valeur : l'état reste avec
l'article. Quatre lectures diffèrent alors.

`For` reste la référence mesurée : c'est ce qu'on écrirait en Solid. La jumelle
de contrôle `solid-position` (`Index`, puis `Show keyed`) a le sens de CraftTS.
Elle n'est pas un second fichier : `commun.mjs` remplace le `For` des articles à
la construction.

Le parcours commun clique « vu » après « retirer » : les trois jumelles y donnent
le même DOM. Le parcours mesuré ne clique dans aucune ligne.

## Ce qui avantage Solid, ce qui le freine

Avantage : les clics sont délégués au document. Il n'y a ni client HTTP, ni
contrôle de sécurité des attributs. La requête est un simple `fetch`, sans test
du statut.

Frein : le routeur ouvre une transition à chaque navigation. Chaque ligne de
commande lit un contexte. Chaque état de ligne a son signal, même jamais écrit.

Rien n'est déplié à la main : pas de gabarit HTML écrit, pas de signal créé au
premier clic, pas de `batch` ajouté.

## Relancer

Depuis la racine du dépôt :

```sh
export PATH=/opt/node24/bin:$PATH NX_DAEMON=false NX_NO_CLOUD=true NODE_ENV=production
export PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers
# Une fois, si tmp/coeur/solid/node_modules manque.
mkdir -p tmp/coeur/solid
cp apps/framework-benchmark/research/coeur/solid/package.json.txt tmp/coeur/solid/package.json
(cd tmp/coeur/solid && npm install --ignore-scripts)

node apps/framework-benchmark/research/coeur/verif-jumelle.mjs
```

Les séries de référence, sur une machine qui ne fait rien d'autre :

```sh
M=apps/framework-benchmark/research/coeur/mesure.mjs
V=main,temoin,solid,borne,borne-stricte
for S in 1 2; do VARIANTES=$V N=200 PASSES=15 CHARGES=5 NOM=ref-$S node $M; done
VARIANTES=$V N=1 PASSES=15 CHARGES=5 NOM=ref node $M
```

## La mesure

- Trois temps : démarrage (fin de la réponse du script jusqu'aux N lignes),
  aller sur la seconde page, retour. La mise en page forcée est comprise.
- Chaque chargement a un contexte neuf. Une passe vaut la médiane de ses
  `CHARGES` chargements.
- L'ordre des variantes tourne d'un rang par passe, renversé une passe sur deux.
- Le DOM est lu aux trois moments, au dernier chargement de chaque passe, hors
  des temps. Deux DOM différents : code de sortie 1.
- `VARIANTES` : `main` (obligatoire), `temoin`, `solid`, `solid-position`,
  `page-<nom>`, ou un nom que `retraits.mjs` connaît.
- La sortie, `tmp/coeur/mesures/mesure-n<N>-<NOM>.json`, porte le brut, les
  médianes, les rapports, l'écart du témoin et les octets de chaque script.
- « lisible » applique la règle 5 à une série : écart des médianes à `main`
  au-delà de 10 % et de trois fois l'écart médian du témoin. « Dans les deux
  séries » et les seuils de la règle 6 ne sont pas lus par le script.
- Avec `N=1`, le démarrage donne surtout la part fixe (lecture et exécution du
  script). Cette série s'ajoute à `N=200`, elle ne la remplace pas.
