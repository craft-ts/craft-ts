# Banc de chargement des routes réelles (étape C0)

Chargement à froid de `/counter` et `/herbier` (`apps/demo`, production) dans Chromium, dans le conteneur Linux partagé (4 cœurs virtuels). Mesures du 25 décembre 2026, commit `b518921d1`, Chromium 159.0.8154.112 (`chromium_headless_shell`), Node 24.24.0.

## Verdict : non mesurable ici

Règle : le témoin A/A doit rester à 3 % ou moins **dans chaque passe**, sur les deux routes (lecture stricte, celle du journal).

| Série                      | Écart A/A maximal `/counter` | Écart A/A maximal `/herbier` | Verdict           |
| -------------------------- | ---------------------------- | ---------------------------- | ----------------- |
| 1 : 9 passes de 15         | 2,2 %                        | **6,0 %**                    | non mesurable ici |
| 2 : 9 passes de 31 (essai) | 2,4 %                        | **4,8 %**                    | non mesurable ici |

`/counter` tient la règle dans les deux séries, `/herbier` dans aucune. La règle porte sur les deux routes : le banc est rendu tel quel, sans troisième essai, et **rien n'est à conclure de lui au sens du plan**.

Le réglage du second essai a été écrit avant son lancement (`choixSecondEssai` dans `mesures/c0.json`) : 31 chargements, même grandeur, pas de ralentissement CPU. `--ralenti 4` n'a pas été essayé.

## Commandes

```sh
cd /home/user/craft-ts
export PATH=/opt/node24/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/home/user/craft-ts/tmp/pw-browsers
export NX_DAEMON=false NX_NO_CLOUD=true
npx nx run demo:build:production --skipSync
rm -rf tmp/chargement/ref tmp/chargement/aa && mkdir -p tmp/chargement
cp -a dist/apps/demo tmp/chargement/ref
cp -a dist/apps/demo tmp/chargement/aa
L=apps/framework-benchmark/research/chargement/route-lab.mjs
V=ref=tmp/chargement/ref,aa=tmp/chargement/aa
node $L --variantes $V --essai --passes 1 --chargements 3                 # vérifier le banc
node $L --variantes $V --postes --sortie tmp/chargement/serie-1.json      # série 1
node $L --variantes $V --chargements 31 --sortie tmp/chargement/serie-2.json  # série 2
```

Une série dépasse 10 minutes : la lancer en arrière-plan et ne rien exécuter d'autre pendant ce temps. Une variante de plus s'ajoute à `--variantes` (`c1=<dossier>`). `--dom-different <nom>` change un écart de DOM en avertissement écrit au rapport. Si `<dossier>/<route>/index.html` existe, il est servi pour la route.

## Méthode

- Un serveur par variante, fichiers en mémoire, `cache-control: no-store`, 404 pour un `/assets/…` absent.
- Un navigateur par passe, un contexte neuf par chargement. Les polices externes échouent aussitôt (`--host-resolver-rules`). `--js-flags=--single-threaded`.
- **Fin** : `document.readyState === 'complete'` et sélecteur de la route présent, puis deux images. Sélecteurs : `[data-testid=counter-page]` et `main h1`.
- Une passe de chauffe, puis 9 passes. Dans une passe, `ref` et `aa` alternent chargement par chargement (a b, b a), ordre de départ inversé une passe sur deux. Valeur d'une passe : médiane. Résultat : médiane des passes et étendue.
- Avant de chronométrer : titre exact, aucune erreur de page ni 404, même nombre d'éléments à la fin et 400 ms après, DOM égal à celui de `ref`, `ref` et `aa` identiques à l'octet. Pendant la série, sélecteur, titre, erreurs et nombre d'éléments sont revérifiés à chaque chargement ; un chargement fautif arrête la série.
- Vérifié : sans `counter-*.js`, le script s'arrête au contrôle, avec code 1, avant toute mesure.

### Grandeur de décision : `ThreadTime`

C'est le temps CPU du fil principal (`Performance.getMetrics`), lu en différence entre avant la navigation et la fin. Il a été comparé à `/proc/<pid>/task/<pid>/schedstat` sur 6 chargements (3 par route) : écart de 0,1 ms au plus. Il ne compte pas l'attente d'un cœur, au contraire de l'horloge. `TaskDuration` et `ScriptDuration` restent des colonnes d'information ; leur sensibilité à la charge n'a pas été mesurée ici.

Autres colonnes : `processus` (CPU de tous les fils du processus de rendu, pour voir un travail déplacé hors du fil principal ; un fil mort entre-temps n'est pas compté), `repos` (`ThreadTime` 400 ms après la fin, pour voir un travail repoussé), `horloge` (`performance.now()` à la fin).

## Référence (série 2, variante `ref`, ms)

Médiane des passes [min ; max].

| Grandeur              | `/counter`            | `/herbier`            |
| --------------------- | --------------------- | --------------------- |
| **`ThreadTime`**      | 73,4 [63,6 ; 78,4]    | 121,1 [98,6 ; 133,6]  |
| processus             | 138,4 [106,9 ; 150,4] | 183,3 [142,9 ; 202,0] |
| repos                 | 74,5 [65,3 ; 78,9]    | 143,9 [121,3 ; 161,3] |
| `ScriptDuration`      | 41,9 [38,3 ; 44,3]    | 57,0 [52,5 ; 66,4]    |
| `LayoutDuration`      | 7,3 [3,6 ; 7,8]       | 12,8 [6,4 ; 14,9]     |
| `RecalcStyleDuration` | 7,0 [6,2 ; 7,4]       | 24,4 [21,4 ; 26,9]    |
| `TaskDuration`        | 79,2 [67,5 ; 85,5]    | 129,5 [103,7 ; 143,3] |
| horloge               | 170,5 [120,8 ; 172,4] | 195,3 [143,2 ; 215,0] |
| éléments              | 57                    | 269                   |

**Les valeurs absolues ne se reportent pas d'une série à l'autre** : en série 1, `ThreadTime` valait 67,0 [66,0 ; 73,1] sur `/counter` et 107,3 [100,3 ; 119,4] sur `/herbier`, avec la même construction. Seule une comparaison alternée dans la même série a un sens.

## Témoin A/A, passe par passe (%, `aa` / `ref` − 1)

| Série, route, grandeur    | 1    | 2    | 3    | 4     | 5    | 6    | 7    | 8    | 9    | des médianes |
| ------------------------- | ---- | ---- | ---- | ----- | ---- | ---- | ---- | ---- | ---- | ------------ |
| 1 `/counter` `ThreadTime` | +1,1 | −1,1 | 0,0  | +0,2  | −0,2 | +1,0 | −1,5 | −0,6 | −2,2 | +0,5         |
| 1 `/herbier` `ThreadTime` | −0,8 | +0,8 | +0,2 | +3,1  | −3,6 | −6,0 | −1,8 | −0,8 | −1,9 | −3,3         |
| 2 `/counter` `ThreadTime` | +0,4 | +0,4 | +1,0 | +2,4  | +0,6 | +2,4 | −1,4 | +0,7 | +1,6 | +2,4         |
| 2 `/herbier` `ThreadTime` | +2,1 | −1,9 | +1,9 | +4,8  | +1,2 | +1,3 | +3,9 | −4,0 | +0,4 | +0,8         |
| 2 `/counter` processus    | −7,0 | +0,6 | −2,5 | −0,2  | +0,5 | +2,1 | −4,6 | +0,7 | +1,8 | +0,4         |
| 2 `/herbier` processus    | +4,8 | −2,0 | +3,1 | +12,1 | +1,5 | +1,5 | +3,4 | −8,6 | +5,9 | +5,9         |
| 2 `/herbier` repos        | +0,9 | −1,4 | +2,1 | +4,5  | +2,0 | −0,3 | +2,5 | −1,1 | +1,3 | +2,0         |

`/herbier` se disperse davantage d'un chargement à l'autre : coefficient de variation de `ref` 9,0 % (série 1) et 10,6 % (série 2), contre 6,1 % et 8,4 % sur `/counter`. La cause n'est pas établie. La page a des animations, dont une infinie, qui peuvent tomber avant ou après la fin : **non vérifié**. La colonne « repos » restait sous 2 % en série 1 mais monte à 4,5 % en série 2 : elle n'aurait pas sauvé le banc.

## Répartition par poste (série 1, `--postes`)

Quatre pages fabriquées en mémoire à partir de `ref` : `P0` (DOM final sans JavaScript), `P1` (`P0` et un `modulepreload` par JS chargé par la route), `P2` (`P1` et l'exécution de l'entrée sans `bootstrapCraft` et du fichier de la route), puis la route complète. Contrôles passés : même nombre d'éléments, même `main.scrollHeight`, même liste de JS (36 et 34 fichiers), tous arrivés à la fin.

Parts en % du total, médiane des 9 passes [min ; max]. La colonne « journal » vient de `docs/plans/root/perf-web-decisions.md` (« Postes, avec `prebuild` »).

| Poste                      | `/counter` ici     | journal            | `/herbier` ici       | journal           |
| -------------------------- | ------------------ | ------------------ | -------------------- | ----------------- |
| page seule (`P0`)          | 36,4 [34,3 ; 37,5] | 43,9               | 50,1 [48,7 ; 52,5]   | 56,6              |
| JS lu et compilé           | 10,6 [9,4 ; 11,3]  | 20,5               | 5,2 [4,8 ; 7,5]      | 13,3              |
| évaluation des modules     | 10,9 [9,5 ; 13,3]  | 10,7               | 7,6 [6,1 ; 11,3]     | 7,8               |
| démarrage et premier rendu | 43,0 [38,9 ; 44,5] | 25,0 (15,0 + 10,0) | 36,8 [32,2 ; 38,6]   | 22,1 (9,9 + 12,2) |
| total, ms                  | 72,5 [64,5 ; 78,4] |                    | 116,3 [99,3 ; 130,7] |                   |

En ms : `/counter` 25,7 / 7,6 / 7,9 / 30,2 ; `/herbier` 57,8 / 6,3 / 9,3 / 41,8. La série des postes n'a pas son propre témoin A/A, et le témoin de la même exécution a échoué : ces parts sont indicatives.

**Non séparable ici** : le démarrage de l'injection et du routeur d'avec le premier rendu. La compilation différée d'une fonction, faite à son premier appel, tombe dans l'évaluation ou dans le démarrage.

## Limites

- Des ms CPU d'un conteneur partagé, non comparables aux instructions du journal. Seules les parts se rapprochent, et le périmètre diffère : fil principal ici, processus de rendu entier là-bas. L'écart sur « JS lu et compilé » peut venir de là : **non vérifié**.
- L'effet complet de `--single-threaded` sur la compilation (ce qui reste hors du fil principal) n'est pas vérifié. La colonne `processus` vaut bien plus que `ThreadTime`.
- Navigateur sans affichage, réseau local, sans compression, polices externes absentes.
- Pas de témoin Solid.
- Un travail fait après la deuxième image n'est vu que par la colonne « repos ».

## Pour C1 et C2

Si un gain sur la grandeur de décision s'accompagne d'une hausse du CPU du processus ou du « repos », le signaler avec le gain.

## Fichiers

- `route-lab.mjs` : serveur, contrôles, mesure, postes, rapport.
- `mesures/c0.json` : les deux séries brutes (par route, variante, passe et chargement), agrégats, empreintes, charge, verdicts. La série 2 est celle de référence.
