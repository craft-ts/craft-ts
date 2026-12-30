# Sonde E1 : la variante élargie à une page qui ressemble à un écran

Statut : recherche. Rien n'est publié, rien ne change sous `libs/`. Les temps
sont ceux du coordinateur, en fin de page. Suite de [la sonde E0](../README.md) ; les règles sont dans
[le plan du moteur 2](../../../../../docs/plans/2026-12-25-moteur-2.md).

## La page

« Commandes » (`page/main.ts.txt`), écrite pour l'essai, API publique seulement,
la même source pour les deux modes. Une route de démo n'a pas été prise : aucune
de celles lues ne réunit ligne à état propre, liste par position et saisie
refusée, et le catalogue de `demo-ecommerce` demande bien plus de sortes de
nœuds.

- Deux routes du vrai routeur : la liste (`''`) et `brouillon`.
- Une liste à clés `id` dont chaque ligne est un composant avec son état.
- Une liste dont les clés sont les positions, chaque ligne avec son état.
- Un champ contrôlé dont l'état refuse certaines saisies.
- Deux composants qui fournissent un service.
- Une requête (`query` et `CraftHttpClient`), servie par le script.

Le fichier porte `// @ts-nocheck` : ses types ne sont pas vérifiés.

## Fichiers

| Fichier                   | Rôle                                                              |
| ------------------------- | ----------------------------------------------------------------- |
| `page/`                   | la page, copiée sous `tmp/` sans son suffixe `.txt`               |
| `rt-e1.ts.txt`            | la variante rapide élargie                                        |
| `facade.ts.txt`           | celle de E0, plus la capture de `fetch` et les réponses rejouées  |
| `prepare.mjs`             | celui de E0, avec les témoins de E1                               |
| `commun.mjs`              | constructions, serveurs, données de la requête                    |
| `verif.mjs`               | les règles 2 à 6 ; code 1 au premier raté                         |
| `verif-banc.mjs`          | la règle 7 : les 18 contrôles de E0 avec la variante élargie      |
| `mesure.mjs`              | la règle 8, à lancer seul par le coordinateur                     |
| `mesures/verif.json`      | résultats de `verif.mjs`, sans session                            |
| `mesures/verif-banc.json` | résultats de `verif-banc.mjs`                                     |
| `registre.mjs`            | la page avec et sans le parcours du registre du cœur              |
| `mesures/mesure-n200*`    | règle 8 : médianes et brut, 15 passes, 200 lignes                 |
| `mesures/registre-n200*`  | la même page, parcours du registre retiré à la construction       |
| `mesures/decomposition-*` | script, style et mise en page par phase (compteurs du navigateur) |
| `mesures/profil-n200*`    | profil CPU de la navigation vers `brouillon`                      |
| `mesures/reference-banc*` | page du banc, 15 passes, avec la variante élargie                 |
| `registre-pr.mjs`         | la page construite sur `main` et sur la branche du correctif      |
| `mesures/registre-pr-*`   | trois séries de la page et deux du banc, pour la PR 270           |
| `coordinateur/`           | les deux scripts de décomposition et de profil                    |
| `relecture/`              | essais du relecteur : 22 marches, 7 scénarios, 17 petites pages   |

Les sessions vont sous `tmp/enregistrement/e1/sessions/`.

## Relancer

Depuis la racine du dépôt.

```bash
export PATH=/opt/node24/bin:$PATH NX_DAEMON=false NX_NO_CLOUD=true
export PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers NODE_ENV=production
E=apps/framework-benchmark/research/enregistrement/e1

node $E/verif.mjs
node $E/verif-banc.mjs
node $E/prepare.mjs tmp/enregistrement/e1/racines/m-rapide rapide
PAGE_VARIANTS="craft=craft-page,rapide=craft-page@tmp/enregistrement/e1/racines/m-rapide" \
  PAGE_SCALES=1,2 PAGE_CHECK=only PAGE_COUNT=false \
  PAGE_OUTPUT=tmp/enregistrement/e1/equivalence node apps/framework-benchmark/page-lab.mjs
PASSES=15 N=200 node $E/mesure.mjs
```

## Ce que la variante ajoute à celle de E0

Elle monte elle-même tous les nœuds. Aucun composant, ligne ou page routée ne
passe par l'interpréteur (contrôle R2 : aucun commentaire `craft-…`).

- `preparedFor`, `mountComponent` : un injecteur par instance de composant, avec
  le numéro tiré du compteur de l'application, avant les enfants. Les composants
  à fournisseurs sont pris en charge.
- `body`, `mountBody` : un corps s'exécute par l'adaptateur de fonctions du
  cœur. Un corps générateur est relancé quand ce qu'il a lu change, avec un
  injecteur de passe. La page routée est montée dans l'injecteur de sa route.
- `reconcile` : quand l'élément d'une ligne change, le gabarit est rejoué pour
  comparer les entrées ; un corps qui a lu une entrée changée repart.
- `mountSimpleInRow` : un corps simple qui crée un état dans une ligne est
  repéré ; si l'élément de la ligne change, la variante lève.
- `listen` : après `input` ou `change`, `value` et `checked` sont réappliquées.
- `mountElement` : `class` est liée après les autres attributs.

Appelé du cœur, en plus de E0 : `HOST_TAG_LIST`, `provideHostName`,
`provideCraftRenderIdentity`, `ɵcreatePreparedChildInjector`,
`ɵprepareChildInjectorProviders`, `ɵprovideCraftRenderIdentityReading`,
`ɵinjectorInstance`, `ɵinjectComponentRegister`. Appelé de `libs/component`, en
plus de E0 : `renderCraftComponentTemplate` (exécute un corps, ne monte rien),
`eagerlyResolveBrandedProviders`, `hostPropsFromComponentProps` (pour lever).

## Résultats

Parcours stable : 20 gestes, toutes les cibles adressables. Parcours entier :
25 gestes, dont quatre clics sur la liste par position.

| Règle                                | Résultat                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| R2, rien par l'interpréteur          | repères : au moins 10 en complet, 0 en rapide                                   |
| R3, même DOM                         | 21 et 26 lectures, 0 différence ; champ `CMDA` après les saisies refusées       |
| R4a, adresses, numéros compris       | stable : 711 d'éléments, 186 d'états ; entier : 835 et 214 ; 0 différence       |
| R4b, les deux enregistrements        | 0 différence, avec et sans corrélation, sur les deux parcours                   |
| R5 stable, les deux sessions         | 21 étapes sur 21, DOM égal après chaque geste, 0 alerte, 0 restauration         |
| R5 entier, les deux sessions         | 26 sur 26, même DOM, même journal de 12 entrées (8 alertes, 4 restaurations)    |
| R5, requête et route                 | 3 requêtes et 2 changements de route après le premier geste ; rejeu sans réseau |
| R5, rapide minifié rejoué en complet | 21 sur 21                                                                       |
| R6, `decale-lignes`                  | R4a et R4b échouent, rejeu arrêté à 0 sur 21                                    |
| R6, `sans-composant`                 | R4a et R4b échouent, R5 échoue sur quatre gestes du parcours entier             |
| R6, `sans-resync`                    | R3 échoue au premier geste refusé                                               |
| R7, page du banc                     | 18 contrôles de E0 ; 0 différence dans les quatre C1 ; 47 états identiques      |

Le témoin `sans-composant` **passe** le parcours stable, et son DOM final est
juste même sur le parcours entier : seule la comparaison geste par geste sur les
cibles instables le voit.

Le minifié diffère du complet non minifié sur trois champs :
`componentName` des événements de route (`craftComponent` contre `t`). C'est un
nom de fonction raccourci par la minification.

## Faits à connaître

- En mode `production`, le cœur ne trace ni la requête ni la navigation (lu dans
  `craft-http-trace.ts` et `craft-router-trace.ts`). La session contient les
  requêtes parce que la façade ajoute la capture de `fetch`.
- Une session de production avec requête n'est pas rejouable par le pont actuel
  (lu dans `debug-session-replay-bridge.ts` : il ne prend que la source
  `craft-http-client`). C'est un manque de l'enregistreur, quel que soit le mode
  de rendu. Le rejeu prouvé ici passe par la conversion de `facade.ts.txt`.
- L'état local d'une ligne est perdu quand son élément change, dans le moteur
  actuel aussi.

## Non couvert

La variante lève :

- directives de nœud, dont `CraftRouterLink` ;
- autres sortes de nœuds : `heading`, `headingSection`, raccourci de service en
  texte, `catchNode`, `pendingNode`, `asyncStateNode`, `fieldErrorNode`,
  `deferNode`, contenu projeté, portail, gabarit, directive de composant ;
- `forNode` avec `empty` ou `schedule` ; composition autre que des
  fournisseurs ; fournisseur en exception ; démarrage asynchrone ;
- `style`, `class` non textuelle, `asyncPhase`, `labelledBy` et propriétés
  voisines ; propriétés d'hôte posées sur un composant ;
- corps relancé qui contient un composant enfant ;
- corps simple à état local dans une ligne dont l'élément change (vérifié sur une
  page jetable, pas par `verif.mjs`) ;
- ligne à état local dont le gabarit ne rend pas directement le composant ;
- page routée dont les entrées changent sans changer de page. **La page de
  l'essai la déclenche** : avec un paramètre dans l'URL, cliquer « Commandes »
  en étant déjà sur la liste sort l'erreur « entrées de page relues » ;
  l'affichage reste juste. Le parcours scripté ne fait pas ce geste.

Elle ne lève **pas**, et diverge (trouvé par le relecteur, refait par le
coordinateur ; `relecture/pages.mjs.txt`, `relecture/branche.mjs.txt`) :

- un `ifNode` dont les deux branches rendent le même composant : le moteur
  actuel corrige la branche en place et garde l'instance, son numéro et son
  état ; la variante démonte et remonte. Après la bascule, le bouton vaut `s 1`
  en complet et `s 0` en rapide. Le rejeu de la session rapide joue 4 étapes sur
  4 **sans écart ni alerte**, avec un DOM faux sur 3 gestes ;
- une classe vide : `class: ''`, ou une liaison qui rend `''` ou `undefined`,
  donne `<p class="">` en rapide et `<p>` en complet. Le défaut vient de E0 ;

- corps simple qui lit un signal : il n'est jamais relancé ;
- entrées de composant passées telles quelles : une valeur primitive n'est pas
  appelable ;
- corps relancé : les éléments sont recréés, le focus et la sélection sont
  perdus ;
- saisie en cours de composition (IME), `HostElementRef`, `registerFor`,
  `data-craft-root`, exceptions et lectures suspendues dans une liaison.

Laissé de côté : le mode `development`, le mode de rejeu `invocation`, le pont
et le tableau de bord, l'hydratation et le rendu serveur, un geste fait avant la
fin d'un chargement.

## Coût (règle 8), relevé par le coordinateur

Page « Commandes » à 200 lignes et 200 articles, constructions minifiées, 15
passes en ordre alterné, réponse de la requête immédiate. Du clic à l'affichage,
mise en page forcée comprise. Médianes en ms (`mesures/mesure-n200.json`).

| Phase                         |        Moteur actuel |          Mode rapide | Sa copie |  Rapide / actuel |
| ----------------------------- | -------------------: | -------------------: | -------: | ---------------: |
| Démarrage jusqu'à la liste    |                109,7 |                 87,0 |     88,1 |             79 % |
| Navigation vers `brouillon`   |                128,4 |                114,5 |    114,4 |             89 % |
| Retour vers la liste          |                 58,8 |                 47,5 |     48,0 |             81 % |
| Les mêmes, enregistreur actif | 135,8 / 143,1 / 72,8 | 110,2 / 127,3 / 58,7 |          | 81 %, 89 %, 81 % |

**Règle 8 : on arrête.** Le seuil pour continuer était la moitié du temps du
moteur actuel, et l'arrêt au-dessus des deux tiers. Le mode rapide est à 79, 89
et 81 %.

Sur la page du banc (`mesures/reference-banc.json`, 15 passes, DOM égal sur 47
états), la variante élargie est à 2,29 fois Solid au montage et 2,08 au
remontage, sous le seuil d'arrêt de 2,5. Elle coûte 16 % de plus que la variante
de E0 au montage, 13 % au remontage et 18 % de tas : c'est l'injecteur par
instance.

| Page du banc        | Montage, ms | Remontage, ms | Face à Solid | Tas au montage, Mio |
| ------------------- | ----------: | ------------: | ------------ | ------------------: |
| moteur actuel       |        86,5 |         37,95 | 4,91 et 4,66 |               11,02 |
| `S3`                |        32,6 |          13,3 | 1,85 et 1,63 |                3,71 |
| rapide de E0        |        34,8 |         14,95 | 1,98 et 1,83 |                4,26 |
| rapide élargi de E1 |        40,3 |         16,95 | 2,29 et 2,08 |                5,03 |
| Solid               |        17,6 |          8,15 | 1            |                2,99 |

### Pourquoi l'écart est si mince sur cette page

Le profil de la navigation vers `brouillon` (`mesures/profil-n200.json`) : sur
154 ms de script en complet et 137 ms en rapide, **89 et 86 ms sont dans le
registre des états du cœur**, pas dans le rendu.

`register` (`libs/core/src/lib/craft-primitive-registry.ts`) parcourt, à chaque
état créé, les adresses de tous les états vivants et retire leurs numéros, pour
savoir si un état de même déclaration existe déjà. Le résultat ne sert que si un
instantané de rejeu existe. Quand la nouvelle page se monte, les 400 états de
l'ancienne sont encore vivants : chaque état de ligne les parcourt tous.

`registre.mjs` retire ce parcours à la construction quand aucun instantané
n'existe (le résultat de `register` est le même, le DOM final aussi), sans
toucher à `libs/` (`mesures/registre-n200.json`, 15 passes) :

| Navigation vers `brouillon`, ms | Tel quel | Parcours retiré |
| ------------------------------- | -------: | --------------: |
| moteur actuel                   |    139,7 |            46,3 |
| mode rapide                     |    120,4 |            37,6 |

- **Ce parcours coûte les deux tiers de cette navigation, dans les deux modes.**
  Le retirer fait gagner trois fois plus au moteur actuel que le mode rapide
  entier.
- Le démarrage et le retour ne bougent pas : un état de même déclaration y est
  trouvé tout de suite.
- Parcours retiré, le mode rapide prend encore 81 % du temps du moteur actuel.
  Chaque ligne est un composant à état et à corps générateur : ce que la
  variante a dû reprendre (injecteur par instance, effet et injecteur de passe
  par corps) et ce que le cœur fait pour créer un état pèsent dans les deux modes.

### Le correctif, dans la PR 270

Romain a demandé la PR : [craft-ts/craft-ts#270](https://github.com/craft-ts/craft-ts/pull/270).
Une condition dans `register` (`this.replaySnapshotValues.size > 0 &&`), dix
tests. Pendant un rejeu, le code exécuté est celui d'avant.

`registre-pr.mjs` construit la page sur les sources de `main` et sur celles de la
branche. Du clic à l'affichage de la seconde page, médianes de 15 passes en ms :

| Série                         | `main` | Sa copie | Branche | Écart |
| ----------------------------- | -----: | -------: | ------: | ----: |
| 1, machine encore chargée     |  142,1 |    140,1 |    51,4 | −64 % |
| 2                             |  146,6 |    143,3 |    50,6 | −65 % |
| 3, cinq chargements par passe |  159,0 |    165,1 |    61,4 | −61 % |

**La règle de lecture écrite d'avance n'est pas satisfaite** : au moins 50 % de
gain à chaque passe, le temps de la branche majoré de trois fois le plus grand
écart du témoin. Cet écart vaut 15, 86 et 27 % : la machine, relancée entre-temps,
est plus instable qu'au début de la journée. Sans majoration, chaque passe de la
série 1 gagne entre 58 et 67 %.

Page du banc : même DOM sur 47 états ; médiane du montage +0,3 % puis +3,4 % sur
deux séries, dans l'écart du témoin. Une passe isolée de la première série monte
à 258 ms et ne se reproduit pas.

## Ce qu'il resterait à écrire pour un mode rapide entier

Lecture du relecteur, pas une mesure. La variante fait 956 lignes et monte 7
sortes de nœuds ; `vnode.ts` en déclare 19, l'interpréteur pèse 9 039 lignes. Le
montage est la partie facile. Il manque surtout la **mise à jour en place** :
garder l'instance, le numéro, l'état et l'élément quand un corps, une branche ou
une ligne rend de nouveau la même chose. Quatre des écarts ci-dessus viennent de
là. Ordre de grandeur : 4 000 à 6 000 lignes, soit la plus grande partie de
l'interpréteur, avec une forte incertitude. Le coût mesuré ici est donc un
plancher.
