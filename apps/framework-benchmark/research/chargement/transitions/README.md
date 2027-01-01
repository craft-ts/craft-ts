# Transitions de vue du routeur (étape T0)

26 décembre 2026, commit `6a53fa8`, Chromium 159.0.8154.112, Node 24.24.0, conteneur Linux partagé. Règles : `docs/plans/2026-12-25-moteur-2.md`, « Suite demandée par Romain ». Données : `../mesures/t0.json`.

**En bref.** Dans les trois modes de Chromium observés, la transition du routeur est toujours sautée. Le repli en microtâche (`libs/core/src/lib/craft-view-transition.ts:222-228`) passe avant que le navigateur appelle la fonction de mise à jour. **Défaut confirmé.** Aucune animation n'est jouée, et la demander puis la sauter coûte 20,9 % puis 22,2 % de l'aller-retour de `/counter` (deux séries, toutes deux au-dessus de leur témoin) et 10,9 % de `/herbier` (une seule série), en Chromium complet avec affichage. Proposition, non appliquée : [correctif.md](./correctif.md).

## Méthode

- `sonde-transitions.mjs` sert `tmp/chargement/ref` (démo en production, identique à `aa`) et observe par `addInitScript`. Rien n'est modifié sous `libs/` ni `apps/demo`.
- Espion passif : `startViewTransition` et `ViewTransition.prototype.skipTransition` sont enveloppés, rien d'autre (`queueMicrotask` n'est pas touché). Seul le repli appelle `skipTransition` : un saut enregistré est le repli.
- Geste de N0 : départ `/craft-service/counter`, première visite par le lien du panneau, puis 20 allers-retours `history.go`, soit 40 navigations par route, avec 600 ms au moins après chacune.
- Qui a changé le DOM : titre et taille de `<main>` lus à l'appel, au saut, au début et à la fin de la fonction appelée par le navigateur.
- Animation visible : à chaque image jusqu'à `finished`, et à `ready`, `document.getAnimations()` filtré sur les pseudo-éléments `::view-transition*`.
- Témoin positif, dans chaque mode, sur chaque page : une transition native sans repli. La sonde doit y voir des animations, sinon le mode est irrecevable. Il a réussi partout.

```sh
node sonde-transitions.mjs --mode a --sortie tmp/chargement/t0-sonde-a.json   # puis b
xvfb-run -a -s "-screen 0 1280x1024x24" node sonde-transitions.mjs --mode c --sortie …
xvfb-run … node sonde-transitions.mjs --mode c --contre-epreuve --sortie …
```

## Les trois modes

`browser.version()` rend `159.0.8154.112` dans les trois : la version ne prouve pas le mode. La preuve est l'exécutable du processus `browser` (`SystemInfo.getProcessInfo`, puis `/proc/<pid>/exe`).

| Mode    | Exécutable (sous `/opt/pw-browsers/`)                                                   | Affichage                               | Agent utilisateur               |
| ------- | --------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------- |
| a, banc | `chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell.real` | `--headless`                            | `HeadlessChrome/159.0.8154.112` |
| b       | `chromium-1243/real/chrome-linux64/chrome`                                              | `--headless`                            | `HeadlessChrome/159.0.0.0`      |
| c       | le même que b                                                                           | sans `--headless`, `DISPLAY=:99` (Xvfb) | `Chrome/159.0.0.0`              |

Les dossiers `-1217` de `tmp/pw-browsers` sont des liens vers ces `-1243`. Page `visible` et `prefers-reduced-motion` faux partout. Aucune erreur de page.

## Résultats par mode

« Navigateur d'abord » : la fonction de mise à jour est appelée par le navigateur avant le repli. Délai de `finished` : médiane et [min ; max], en ms depuis l'appel. `finished` est tenue même quand la transition est sautée : ce n'est pas la preuve d'une animation.

### Mode a : headless shell

| Parcours                                                   | Appels | Navigateur d'abord | `ready`         | Avec animation | `finished`, ms    |
| ---------------------------------------------------------- | -----: | -----------------: | --------------- | -------------: | ----------------- |
| `/counter`, 40 `history.go`                                |     40 |                  0 | 40 `AbortError` |              0 | 6,9 [2,2 ; 13]    |
| `/herbier`, 40 `history.go`                                |     40 |                  0 | 40 `AbortError` |              0 | 15,5 [2,8 ; 31,9] |
| chargement, première visite (2 routes)                     |      4 |                  0 | 4 `AbortError`  |              0 | 11,2 à 74,7       |
| `/view-transitions` (lente, retour, revisite, lien retour) |      5 |                  0 | 5 `AbortError`  |              0 | 8 à 13,7          |

### Mode b : Chromium complet sans affichage

| Parcours                    | Appels | Navigateur d'abord | `ready`         | Avec animation | `finished`, ms   |
| --------------------------- | -----: | -----------------: | --------------- | -------------: | ---------------- |
| `/counter`, 40 `history.go` |     40 |                  0 | 40 `AbortError` |              0 | 6,9 [4,3 ; 10,7] |
| `/herbier`, 40 `history.go` |     40 |                  0 | 40 `AbortError` |              0 | 15,6 [2,6 ; 40]  |
| chargement, première visite |      4 |                  0 | 4 `AbortError`  |              0 | 11,7 à 68,5      |
| `/view-transitions`         |      5 |                  0 | 5 `AbortError`  |              0 | 9,8 à 11,9       |

### Mode c : Chromium complet avec affichage

| Parcours                    | Appels | Navigateur d'abord | `ready`         | Avec animation | `finished`, ms    |
| --------------------------- | -----: | -----------------: | --------------- | -------------: | ----------------- |
| `/counter`, 40 `history.go` |     40 |                  0 | 40 `AbortError` |              0 | 7,5 [4,8 ; 11,6]  |
| `/herbier`, 40 `history.go` |     40 |                  0 | 40 `AbortError` |              0 | 17,3 [3,4 ; 41,6] |
| chargement, première visite |      4 |                  0 | 4 `AbortError`  |              0 | 9,8 à 71,7        |
| `/view-transitions`         |      5 |                  0 | 5 `AbortError`  |              0 | 6,3 à 11,7        |

Dans les trois modes : un appel par navigation (40 sur 40), deux pour la première visite lente de `/view-transitions/aurora` (squelette puis page). Le message est `AbortError: Transition was skipped. skipTransition() called`. À chaque saut, le DOM était déjà changé, et la fonction appelée ensuite par le navigateur n'a plus rien modifié.

Témoins positifs : `ready` tenue, animations `::view-transition-*` de 250 ms, `finished` entre 275 et 317 ms. Ces navigateurs savent donc jouer une transition, et la sonde la voit.

## L'ordre réel

Exemple relevé en mode c sur `/counter` (ms depuis l'appel) : appel 0, saut 2,6, `ready` rejetée 2,9, première image 3,0, fonction appelée par le navigateur 6,7, `finished` 6,9.

1. `defaultStartViewTransition` appelle `doc.startViewTransition(runOnce)` (`craft-view-transition.ts:207`) puis met le repli en microtâche (`:222`).
2. La microtâche passe à la fin de la tâche en cours : `runOnce()` change le DOM, puis `skipTransition()`.
3. Le navigateur appelle **ensuite** la fonction de mise à jour (une transition sautée l'appelle quand même). `callbackCalled` est vrai : elle ne fait rien.

L'hypothèse tient, avec une précision : le navigateur appelle bien la fonction, dans 100 % des cas, mais trop tard. La première image tombe tantôt avant cet appel, tantôt après (mode c, `/herbier` : 24 et 16 sur 40) : seul l'ordre entre saut et appel compte, et il ne varie pas.

### Contre-épreuve (mode c)

La microtâche du repli, interceptée dans la page, est remplacée par un délai de 500 ms. **C'est une observation de comportement, pas une mesure de la voie 2.** Sur 40 `history.go` par route : 0 saut, `ready` tenue 40 fois, 40 navigations animées, `finished` à 298,9 ms (`/counter`) et 311,5 ms (`/herbier`) en médiane. L'ordre est alors : appel, première image, fonction appelée par le navigateur, `ready`, `finished`. Sur `/view-transitions`, tout s'anime, élément partagé `photo-aurora` compris. La microtâche est donc bien la cause.

## Ce que le dépôt promet

Une transition est censée s'animer :

- `apps/docs/guide/routing/pending-ui.md:125-137` : l'élément partagé « survives even a slow chain » ;
- `apps/demo/src/app/app.config.ts:133-139` : la démo active `withCraftViewTransitions()` pour cela ;
- `apps/demo/src/app/examples/routes/view-transitions/view-transitions.routes.ts:71` (`withLoaderViewTransitionImage`), `:81` (`holdUntil`).

**Aucun cas animé trouvé** avec `defaultStartViewTransition`, route à chargeur lent comprise. Le seul autre chemin est `provideCraftStartViewTransition`, que je n'ai vu fourni que dans des tests (`libs/component/src/lib/craft-router-route-release.spec.ts:388`) et par le défaut du routeur.

Les tests ne voient rien : `craft-view-transition.spec.ts:132-143` simule une API qui appelle la fonction **de façon synchrone**, ce qu'aucun des trois modes ne fait ; `:166-183` vérifie seulement que le repli part.

## Poids (mode c)

Mode c choisi parce que Xvfb fonctionne et que c'est le plus proche d'un utilisateur. `route-lab.mjs --mode navigation --navigateur complet-affiche --serie-courte --passes 5 --sans-transitions`, une seule série, 13:16 à 14:09 UTC, charge 0,07 avant et 0,09 après (0,10 à 0,45 au fil de la série). Grandeur `ThreadTime` du fil principal. Poids = 1 - `sansVT`/`ref`, médiane des 5 passes ; témoin = écart maximal A/A de la même série.

| Route      | Trajet           | `ref`, ms | `sansVT`, ms | Poids, % [min ; max]   | Témoin, % | Lecture     |
| ---------- | ---------------- | --------: | -----------: | ---------------------- | --------: | ----------- |
| `/counter` | **aller-retour** |      17,7 |         14,3 | **20,9** [18,4 ; 24,6] |       6,3 | lisible     |
| `/herbier` | **aller-retour** |      32,1 |         28,9 | **10,9** [7,7 ; 19,3]  |       4,1 | lisible     |
| `/counter` | aller            |       9,0 |          7,3 | 21,6 [15,8 ; 24,6]     |      14,9 | lisible     |
| `/counter` | retour           |       8,4 |          6,6 | 22,4 [19,9 ; 28,5]     |      11,6 | lisible     |
| `/herbier` | aller            |      21,9 |         20,7 | 6,8 [2,6 ; 14,8]       |       8,0 | non lisible |
| `/herbier` | retour           |       9,4 |          7,7 | 18,4 [14,7 ; 24,2]     |       5,2 | lisible     |

La règle du plan porte sur l'aller-retour. La différence est presque entièrement du calcul de style : 3,3 ms sur 3,4 pour `/counter`, et plus que la différence totale pour `/herbier` (3,6 sur 3,2). La mise en page ne bouge pas.

Série du relecteur (`/counter` seul, mêmes options, 14:20 à 14:36 UTC, dans `mesures/t0.json`) : aller-retour 18,6 ms contre 14,8 ms, soit **22,2 %** [17,2 ; 23,9], témoin 4,0 %. Le poids de `/counter` dépasse donc le témoin dans les deux séries, comme la règle le demande ; là encore la différence est du calcul de style (3,5 ms sur 3,9). Celui de `/herbier` ne repose que sur la série de l'exécuteur.

Contrôles de la même série (espion `espionVT`, plus léger que la sonde) : 10 appels par séance avec `ref` et `aa`, tous `AbortError` ; 0 avec `sansVT`.

## Décision

Règle du plan : « défaut confirmé » si b **et** c sont toujours sautés. Sur 40 navigations par route dans chacun, jamais d'appel par le navigateur avant le repli et `ready` toujours rejetée : **défaut confirmé**. Il n'est pas propre au navigateur de mesure (a donne la même chose).

Choisir un correctif est une décision de Romain.

## Limites

- Le poids de `/herbier` (10,9 %) n'a qu'une série : il dépasse son témoin, mais sans seconde série pour le confirmer.
- Ce poids est celui d'un appel suivi d'un saut, **pas d'une animation**. Le coût d'une transition jouée n'est pas mesuré.
- Ne pas comparer les millisecondes à N0 : autre navigateur, autre mode.
- `ThreadTime` ne voit que le fil principal ; compositeur et processus graphique ne sont pas comptés.
- Xvfb, sans carte graphique ni écran réel. Firefox et Safari : **non vérifié**.
- La boucle d'images et `getAnimations()` de la sonde ajoutent du travail ; les délais en ms de la sonde sont indicatifs. Le saut est confirmé sans eux par `espionVT`.
- « Visible par l'utilisateur » est déduit des animations du document, pas de captures d'écran.
- **Motif d'origine du repli non vérifié** : le clone est superficiel, `git blame` s'arrête à `6df0972`, inscrit dans `.git/shallow`.

# Coût d'une transition jouée (étape T1)

Mesure faite après le correctif ([craft-ts/craft-ts#202](https://github.com/craft-ts/craft-ts/pull/202), fusionnée dans `main`). Série du 26 décembre 2026, 19:38 à 21:25 UTC, par le coordinateur, une seule série. Charge à une minute : 0,16 avant, 0,29 après. Données : `mesures/t1.json`.

## Ce qui est comparé

Trois constructions de production de la démo, servies par le banc :

- `ref` : `main` sans le correctif (`bca1af7e`). La transition est demandée, puis sautée.
- `aa` : une copie de `ref`, pour le témoin.
- `fix` : la même base avec le correctif (`03b717c3`). La transition est jouée. Le commit de suivi `bde95d1e` n'y est pas ; il ne change que la lecture de `reportError`.
- `sansVT` : `ref`, avec `document.startViewTransition` retiré de la page. Aucune transition n'est demandée.

Protocole de N0 : Chromium complet avec affichage sous Xvfb, 5 passes, 20 allers-retours écartés puis 20 comptés par séance.

Le banc a reçu une option, `--pause-en-plus <ms>`. Sans elle, la pause de 250 ms après un trajet finit au moment où l'animation se termine (275 à 328 ms après la demande, relevé par l'espion), et le trajet suivant peut partir pendant l'animation. Un essai sans cette option relevait 5 nœuds de plus en fin de séance : les pseudo-éléments de la transition encore en vie. Avec 250 ms de plus, aucun avertissement.

Deux fenêtres :

- **courte** : du geste à la deuxième image après l'affichage de la route. C'est la grandeur de N0.
- **longue** : jusqu'à la fin de la pause qui suit, animation comprise.

## Résultat

Fil principal sur un aller-retour (`ThreadTime`), médiane des 5 passes, en ms. « Jouée / sautée » et « Écart » : médiane [min ; max] des passes.

| Route      | Fenêtre | Sans transition | Sautée (`ref`) | Jouée (`fix`) | Jouée / sautée       | Écart, ms           | Témoin, % |
| ---------- | ------- | --------------: | -------------: | ------------: | -------------------- | ------------------- | --------: |
| `/counter` | courte  |            15,2 |           18,8 |          42,0 | +124 % [+96 ; +127]  | +23,2 [20,3 ; 23,5] |       7,2 |
| `/counter` | longue  |            19,6 |           23,1 |          78,0 | +238 % [+201 ; +249] | +54,9 [51,0 ; 56,3] |       4,0 |
| `/herbier` | courte  |            30,6 |           34,6 |          69,7 | +105 % [+83 ; +114]  | +36,7 [30,4 ; 39,3] |       8,9 |
| `/herbier` | longue  |           163,5 |          160,8 |         225,8 | +40 % [+40 ; +45]    | +65,9 [63,7 ; 67,7] |      10,5 |

- **Une transition jouée coûte plus cher que la transition sautée d'avant** : sur une navigation, environ 11 à 19 ms de fil principal de plus dans la fenêtre courte, et 25 à 35 ms de plus animation comprise. L'écart dépasse trois fois le témoin à chaque passe.
- **C'est surtout du calcul de style** : 4,1 puis 19,3 ms sur `/counter`, 6,1 puis 29,9 ms sur `/herbier` (aller-retour, fenêtre courte). Le JavaScript bouge peu : 6,7 puis 7,7 ms, et 14,8 puis 16,4 ms.
- **La nouvelle page s'affiche environ deux images plus tard** : sur l'horloge, de la demande à la deuxième image après l'affichage, une navigation passe de 17 à 28 ms à 48 à 61 ms. Le navigateur capture d'abord l'ancienne page, puis appelle la mise à jour.
- **Pendant l'animation, le fil principal travaille à chaque image** : environ 16 ms de plus par animation sur `/counter` entre les deux fenêtres.
- Processus de rendu entier, fenêtre courte : 34,3 puis 73,8 ms sur `/counter`, 44,9 puis 96,1 ms sur `/herbier`.
- La transition sautée pèse ici 21,1 % [17,6 ; 28,0] de l'aller-retour de `/counter` (témoin 7,2 %), comme dans T0. Sur `/herbier`, 8,8 % pour un témoin de 8,9 % : non lisible.

Contrôles de la série : 9 appels par séance avec `fix`, tous joués, finis en 275 à 328 ms ; 10 avec `ref` et `aa`, tous `AbortError` ; aucun avec `sansVT`. Le premier affichage n'est plus une transition, d'où 9 appels au lieu de 10.

## Commande

```sh
cd /home/user/craft-ts
export PATH=/opt/node24/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/home/user/craft-ts/tmp/pw-browsers
D=apps/framework-benchmark/research/chargement
# tmp/vt/ref-main, tmp/vt/aa-main (copie) et tmp/vt/fix : dist/apps/demo de chaque base
xvfb-run -a -s "-screen 0 1280x1024x24" node $D/route-lab.mjs --mode navigation \
  --navigateur complet-affiche --serie-courte --passes 5 --pause-en-plus 250 --sans-transitions \
  --variantes ref=tmp/vt/ref-main,aa=tmp/vt/aa-main,fix=tmp/vt/fix --sortie tmp/vt/cout/serie.json
```

## Limites de T1

- Une seule série, sans relecteur.
- Xvfb n'a pas de carte graphique : le dessin et la composition sont logiciels, et ne sont pas dans `ThreadTime`. Sur un écran réel, le coût peut être différent. Non vérifié.
- La durée de l'animation est celle du navigateur par défaut (250 ms). Une application qui la change déplace le coût de la fenêtre longue.
- Firefox et Safari : non vérifiés.
- Ne pas comparer ces millisecondes à N0 : autre navigateur, autre mode, pauses plus longues.
