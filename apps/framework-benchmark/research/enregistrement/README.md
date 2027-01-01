# Sonde E0 : un mode rapide qui enregistre

Statut : recherche. Rien n'est publié, rien ne change sous `libs/`.

Question : une session enregistrée par un rendu allégé sur le vrai cœur (S3)
peut-elle être rejouée par le moteur actuel ? Sur la page du banc, oui pour les
27 gestes dont la cible est adressable. Les règles de la sonde sont dans
[le plan du moteur 2](../../../../docs/plans/2026-12-25-moteur-2.md).

## Fichiers

| Fichier                       | Rôle                                                                  |
| ----------------------------- | --------------------------------------------------------------------- |
| `rt-enregistre.ts.txt`        | la couche S3 qui enregistre : identités, liens, crochets              |
| `facade.ts.txt`               | démarrage des deux modes, et `globalThis.__sonde`                     |
| `prepare.mjs`                 | écrit une racine de libs (`complet` ou `rapide`), et les témoins      |
| `verif.mjs`                   | les contrôles C0 à C5 ; code 1 au premier raté                        |
| `mesures/reference.json`      | série de référence du coordinateur, 15 passes (règle 4)               |
| `relecture/`                  | essais du relecteur : marches au hasard, mini-page hors du banc       |
| `mesures/verif.json`          | résultats des contrôles                                               |
| `mesures/equivalence.json`    | égalité du DOM sur 47 états, échelles 1 et 2 (6 variantes distinctes) |
| `mesures/temps-7-passes.json` | série de temps, indicative                                            |

## Relancer

Depuis la racine du dépôt.

```bash
export PATH=/opt/node24/bin:$PATH NX_DAEMON=false NX_NO_CLOUD=true
export PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers NODE_ENV=production
E=apps/framework-benchmark/research/enregistrement
R=tmp/enregistrement/racines

node $E/verif.mjs
# réécrit mesures/verif.json ; les sessions vont sous tmp/enregistrement/sessions/

node $E/prepare.mjs $R/m-rapide rapide
node $E/prepare.mjs $R/m-rapide-actif rapide facade actif
node $E/prepare.mjs $R/m-complet-actif complet facade actif
node apps/framework-benchmark/research/runtime-direct/prepare.mjs $R/m-s3 coeur descriptions
V="craft=craft-page,craftactif=craft-page@$R/m-complet-actif,s3=craft-page@$R/m-s3,rapide=craft-page@$R/m-rapide,rapideaa=craft-page@$R/m-rapide,rapideactif=craft-page@$R/m-rapide-actif,solid=solid-page"

PAGE_VARIANTS="$V" PAGE_SCALES=1,2 PAGE_CHECK=only PAGE_COUNT=false \
  PAGE_OUTPUT=tmp/enregistrement/equivalence node apps/framework-benchmark/page-lab.mjs
PAGE_VARIANTS="$V" PAGE_SCALES=1 PAGE_RUNS=7 PAGE_CHECK=false PAGE_COUNT=false \
  PAGE_OUTPUT=tmp/enregistrement/mesure node apps/framework-benchmark/page-lab.mjs
```

## Ce que la variante reprend, et d'où

Elle monte elle-même ses éléments. L'interpréteur de `@craft-ts/component` n'en
monte aucun (contrôle : aucun commentaire `craft-…` dans `#mount`).

- Du cœur : `createCraftRenderIdentity`, `ɵchildCraftRenderIdentity`,
  `ɵcreateCraftReplayTargetTree`, `ɵlinkCraftReplayTarget`,
  `ɵunlinkCraftReplayTarget`, `ɵinjectCraftDomEventHooks`, `ɵcraftBatch`,
  `runInCraftContext`. Le chemin et son empreinte sont calculés par le cœur.
- De `@craft-ts/component` : `normalizeChildren`, `CRAFT_COMPONENT`,
  `executeDomEventHooks`, `interactionName`.
- Recopié à la main : les segments du chemin (`childNodeContext`), la règle
  « ligne instable si clé = position à la création », `data-craft-name`,
  l'objet d'interaction.

## « Rejouer en mode complet »

Page neuve montée par le moteur actuel, `createReplayController` avec
`mode: 'interaction'` et `stateSource: 'recomputed'`, pas à pas. Exigé : toutes
les étapes, aucun écart, aucune erreur, aucune alerte, aucune restauration, DOM
égal après chaque geste. Seule normalisation : `value="on"` des cases à cocher.

## Résultats

| Contrôle                               | Résultat                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| Adresses et DOM, 50 états, échelle 1   | 124 326 adresses comparées, 0 différence                                        |
| Idem, échelle 2                        | 230 015 adresses, 0 différence                                                  |
| Enregistrements, 27 et 32 gestes       | 0 geste différent ; voir ci-dessous                                             |
| Rejeu, session rapide, 27 gestes       | 37 étapes sur 37 ; 33 cibles résolues, 0 introuvable, 0 ambiguë ; 0 alerte      |
| Rejeu, 32 gestes (relevé)              | 43 sur 43 ; 6 cibles instables, 10 alertes, 5 restaurations ; pareil en complet |
| Enregistré minifié, rejoué non minifié | 37 sur 37, 0 différence                                                         |
| Témoin : clé de ligne + 1              | 50 états sur 50 différents, 22 gestes différents, rejeu arrêté à 6 sur 37       |
| Témoin : adresse du voisin             | rejeu arrêté à 6 sur 37                                                         |
| Témoin : adresse inconnue              | DOM juste ; vu seulement par 1 alerte                                           |
| Témoin : toutes les lignes stables     | 50 états sur 50 différents                                                      |

Différence d'enregistrement restante, dans `initialSnapshot` :
l'adresse d'un état porte un numéro d'instance, et il diffère
(`service:CurrentUser#31` en complet, `#17` en rapide ; `#32` et `#18` avec la
corrélation). Le moteur actuel tire des numéros pour des instances de composant
que le mode rapide ne numérote pas (lu dans le code). Le rejeu tolère l'écart tant qu'une seule
instance vivante porte ce nom (`resolveReplayEntry`, lu dans le code). Cet état
ne change jamais sur la page : sa restauration n'est pas essayée.

## Temps

Série de référence du coordinateur : échelle 1, 15 passes, DOM égal sur 47 états
pour les 8 variantes, charge de 0,5 à 0,9. Médianes en ms. Brut :
`mesures/reference.json`.

| Variante                          | Montage | Remontage | Montage / Solid | Remontage / Solid | Tas au montage, Mio |
| --------------------------------- | ------: | --------: | --------------: | ----------------: | ------------------: |
| Moteur actuel                     |    96,3 |     43,55 |            5,15 |              4,73 |               11,02 |
| Moteur actuel, sa copie           |    93,9 |     44,15 |            5,02 |              4,80 |               11,02 |
| Moteur actuel, enregistreur actif |   134,4 |     58,85 |            7,19 |              6,40 |               11,70 |
| S3                                |    35,6 |     14,85 |            1,90 |              1,61 |                3,71 |
| Rapide, sans enregistreur         |    38,7 |     17,25 |            2,07 |              1,87 |                4,26 |
| Rapide, sa copie                  |    38,3 |     17,15 |            2,05 |              1,86 |                4,26 |
| Rapide, enregistreur actif        |    54,7 |      22,9 |            2,93 |              2,49 |                4,67 |
| Solid                             |    18,7 |       9,2 |            1,00 |              1,00 |                2,99 |

- **Règle 4 : pause.** Le mode rapide sans enregistreur est à 2,07 et 1,87 fois
  Solid, entre 1,8 et 2,5. Passe par passe : 14 passes sur 15 au-dessus de 1,8 au
  montage, 11 sur 15 au remontage, 1 au-dessus de 2,5.
- **S3 seule est déjà à 1,90 au montage dans cette séance.** Les identités et les
  liens ajoutent 8 à 9 % au montage (l'écart entre les deux copies du mode rapide
  est de 5,9 % en médiane : c'est à la limite du lisible), 16 % au remontage
  (copies : 4,7 %) et 15 % de tas.
- **Enregistrer coûte environ 40 % au montage et 35 % au remontage, dans les deux
  modes** : c'est le coût du cœur et de `libs/ai`, pas du rendu. Les petites mises
  à jour triplent : `toggle-one` passe de 0,8 à 2,5 ms en rapide et de 1,2 à
  2,65 ms en complet, parce que chaque changement d'état copie l'état entier.
- **Le mode rapide qui enregistre reste 43 % sous le moteur actuel qui n'enregistre
  pas** au montage (54,7 contre 96,3 ms), et 47 % au remontage.
- Une session de 27 gestes pèse 715 Ko, dans les deux modes.

La série de 7 passes de l'exécuteur (`mesures/temps-7-passes.json`) et celle du
relecteur donnent les mêmes ordres : 2,01 à 2,17 au montage pour le mode rapide.

## Hors de la page du banc

Essais du relecteur sur une mini-page (`relecture/mini-page.ts.txt`), refaits par
le coordinateur. Trois composants dans un `forNode`, enregistrés dans chaque mode
puis rejoués par le moteur actuel.

| Essai                                           | Session du mode complet   | Session du mode rapide                                |
| ----------------------------------------------- | ------------------------- | ----------------------------------------------------- |
| État local à un composant, cible stable         | rejeu juste               | rejeu juste                                           |
| État local à un composant, cible instable       | rejeu juste, avec alertes | **rejeu faux** : `n=0;n=0;n=0`, attendu `n=0;n=2;n=1` |
| Saisie refusée par l'état (« c1d » dans « ab ») | champ `cabd`, rejeu juste | champ `c1dab` à l'origine, `cab` au rejeu             |

- **L'adresse d'un état local n'est pas la même dans les deux modes.** Le moteur
  actuel écrit `component:App#15 / component:Local#17 / state:n / state:n#1`, le
  mode rapide `state:n / state:n#2` : il n'a pas d'injecteur par instance, donc
  pas le nom du composant. Quand les gestionnaires tournent, cela ne se voit pas.
  Quand le rejeu doit restaurer l'état (cible instable), il ne le retrouve pas.
- **Le mode rapide n'a pas `resyncControlledProperties`** : après une saisie
  refusée, son champ garde le texte refusé. C'est un comportement de rendu qui
  manque, pas un défaut d'adresse.
- Sur la page du banc, ces deux écarts ne jouent pas : elle n'a ni état local ni
  saisie refusée.

Les scripts de `relecture/` gardent leurs chemins d'origine, sous
`tmp/enregistrement/relecture/`. Les racines de la mini-page se préparent par
`prepare.mjs <racine> complet facade` et `prepare.mjs <racine> rapide facade`.
`casser.json` porte le relevé des marches au hasard : 8 marches de 35 gestes à
cible stable, 7 avec cibles instables, 6 marches d'adresses de 40 étapes
(538 361 adresses), sans différence entre les modes.

## Ce que la sonde ne prouve pas

- La page n'a ni requête, ni route, ni persistance, ni geste (`gesture`), ni
  dialogue, ni composant composé, ni contenu projeté, ni asynchrone, ni
  hydratation. La variante lève sur un composant composé ou avec service,
  mais **pas** sur tout ce qu'elle rend autrement que le moteur actuel : voir
  « Hors de la page du banc ».
- Une cible instable n'est pas rejouable par adresse, dans les deux moteurs :
  592 éléments sur 2 579 au montage, car les clés valent les positions.
- Les différences connues et non couvertes : pas de
  `resyncControlledProperties` après une saisie refusée, pas de `data-craft-root`,
  pas d'injecteur par instance.
- « Sans enregistreur » veut dire aucun fournisseur. « Installé mais à l'arrêt »
  n'est pas mesuré.
- Le tableau de bord, son pont et le mode `invocation` ne sont pas essayés.
- Arguments de méthodes et réponses `fetch`/XHR brutes ne sont enregistrés
  qu'avec un WebSocket local (lu dans le code).
- Une adresse dépend des noms et des clés : l'application rejouée doit être la
  même que l'application enregistrée.
