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
- `mesures/n0.json` : navigation interne (étape N0) : séries brutes, agrégats, témoin, transitions, répartition par la trace, contrôles.

# Navigation interne (étape N0)

Passage, **sans recharger la page**, d'une route de départ vers `/counter` puis `/herbier`, et retour. Série du 26 décembre 2026 (07:23 à 08:39 UTC), commit `00d5b9b0`, Chromium 159.0.8154.112, Node 24.24.0. Cette étape ne compare aucune variante : elle rend une référence, un bruit et une répartition. Données : `mesures/n0.json`.

**En bref.** Aller-retour, médiane des 9 passes : `/counter` 12,0 ms, `/herbier` 24,1 ms de fil principal à la deuxième image. Le témoin A/A s'écarte jusqu'à **11,4 %** (`/counter`) et **17,4 %** (`/herbier`) sur une passe : bien plus qu'au chargement. Le JavaScript, appels DOM compris, pèse environ 37 à 41 % d'un aller-retour de `/counter` et 45 à 49 % de `/herbier` : c'est un plafond, pas un gain.

## Geste et route de départ

- **La première visite** de la route cible se fait par son vrai lien dans le panneau de navigation, hors mesure.
- **Le geste mesuré** est Précédent (retour) et Avancer (aller) du navigateur, par `history.go(-1)` et `history.go(1)`. La route change par le même routeur.
- **Pourquoi pas un lien** : les seuls liens vers ces routes sont dans le panneau (`apps/demo/src/app/app.ts:70`, `:96`, `:334-377`), et le clic le ferme toujours (`app.ts:362`). La fenêtre mesurerait aussi le démontage d'une cinquantaine de liens.
- **Départ** : `/craft-service/counter` (titre « craftService Counter · provideFnWrapper »). Page légère (56 éléments au total), stable, sans animation ni requête. Le journal partait de `/state-machine` : ses chiffres ne se comparent pas à ceux-ci.

## Commandes

```sh
# après la préparation des deux copies (voir plus haut)
L=apps/framework-benchmark/research/chargement/route-lab.mjs
V=ref=tmp/chargement/ref,aa=tmp/chargement/aa
node $L --mode navigation --variantes $V --essai --passes 1 --ecartes 3 --allers 3 \
  --sans-transitions --repartition --sortie tmp/chargement/n0-essai.json    # vérifier
setsid nohup node $L --mode navigation --variantes $V --sans-transitions --repartition \
  --reprise --sortie tmp/chargement/n0.json > tmp/chargement/n0.log 2>&1 < /dev/null &
```

La série dure environ 1 h 25, trace comprise. Après chaque passe finie, `<sortie>.partiel` est écrit de façon atomique (options, empreintes, valeurs brutes, heure et charge). Relancer **la même commande** avec `--reprise` garde les passes finies, refait une chauffe non comptée et continue ; des options ou des empreintes différentes sont refusées. Si la série est complète et que seule la trace manque, seule la trace est faite. Le `setsid` peut créer un nouveau processus : prendre le PID de `node` avec `pgrep -af route-lab`, pas `$!`.

**Coupures.** Deux séries antérieures ont été coupées (redémarrage du conteneur, puis arrêt de l'agent après 8 passes), à une époque où rien n'était gardé avant la fin : elles n'ont produit aucun chiffre (seuls les journaux d'avancement existent). La série publiée ici a été lancée après l'ajout de la reprise, s'est déroulée d'un seul tenant (`reprises` : liste vide) et n'a pas été relancée. La reprise a été essayée à part : processus tué pendant la passe 2, passe 1 inchangée après `--reprise`, ordre en miroir conservé.

## Protocole

- Une **séance** : un contexte neuf, la route de départ chargée une fois, la première visite par le lien, **20 allers-retours écartés** (lecture et compilation des fichiers, chauffe), puis **20 comptés**. Pauses après le geste : 250 ms au retour et à l'aller de `/counter`, 1 000 ms à l'aller de `/herbier` (ses animations d'entrée finissent à 900 ms).
- **Fin d'une fenêtre** : titre exact de la route visée dans `main h1`, puis deux images. **Grandeur de décision : `ThreadTime`**, en différence entre avant le geste et la fin.
- Une passe de chauffe, puis 9 passes, un navigateur par passe. Par route, l'ordre est en miroir : `ref aa sansVT sansVT aa ref`, inversé une passe sur deux. Valeur d'une passe : médiane des 40 tours comptés de ses deux séances. Résultat : médiane des passes [min ; max].
- `Performance.enable` est réglé sur `timeDomain: 'threadTicks'` : script, style et mise en page ont la même horloge que `ThreadTime`. **Le mode chargement garde l'ancien réglage** : ces trois colonnes ne se comparent pas d'un mode à l'autre.
- Socle du protocole (fenêtre vide, deux images sans navigation) : 1,02 ms en séance `/counter`, 1,13 ms en séance `/herbier`. **Il n'est pas soustrait** ; il est compris deux fois dans un aller-retour.

## Référence (variante `ref`)

Les médianes de colonnes différentes ne s'additionnent pas exactement. « reste » = `ThreadTime` moins script, style et mise en page. « repos » = `ThreadTime` du geste à la fin de la pause.

| `/counter`, ms       | aller              | retour             | aller-retour       |
| -------------------- | ------------------ | ------------------ | ------------------ |
| **`ThreadTime`**     | 6,4 [5,8 ; 7,0]    | 5,5 [4,9 ; 6,3]    | 12,0 [10,6 ; 13,5] |
| `ScriptDuration`     | 2,7 [2,3 ; 3,1]    | 1,7 [1,4 ; 1,9]    | 4,5 [3,9 ; 5,3]    |
| style                | 1,5 [1,4 ; 1,6]    | 1,6 [1,4 ; 1,6]    | 3,1 [2,9 ; 3,7]    |
| mise en page         | 0,4 [0,3 ; 0,4]    | 0,4 [0,3 ; 0,4]    | 0,8 [0,7 ; 0,9]    |
| reste                | 1,7 [1,5 ; 1,9]    | 1,7 [1,5 ; 2,1]    | 3,5 [3,0 ; 4,0]    |
| `TaskDuration`       | 6,3 [5,7 ; 6,9]    | 5,4 [4,8 ; 6,2]    | 11,8 [10,4 ; 13,3] |
| processus            | 10,6 [9,9 ; 12,1]  | 8,8 [7,7 ; 10,1]   | 19,5 [18,9 ; 21,8] |
| horloge              | 7,5 [7,0 ; 8,3]    | 7,5 [6,3 ; 8,3]    | 16,4 [13,7 ; 23,1] |
| repos                | 7,2 [6,4 ; 7,9]    | 6,3 [5,3 ; 7,0]    | 13,6 [11,7 ; 15,3] |
| part script, %       | 42,7 [40,7 ; 43,7] | 30,5 [29,5 ; 31,6] | 37,3 [36,8 ; 38,2] |
| part style, %        | 24,2 [22,8 ; 24,8] | 28,9 [27,6 ; 30,0] | 26,4 [25,4 ; 27,2] |
| part mise en page, % | 5,7 [5,6 ; 5,9]    | 7,1 [6,9 ; 7,3]    | 6,3 [6,1 ; 6,5]    |
| part reste, %        | 26,9 [26,3 ; 28,0] | 32,6 [31,8 ; 33,6] | 29,3 [28,6 ; 29,8] |

| `/herbier`, ms       | aller                | retour             | aller-retour         |
| -------------------- | -------------------- | ------------------ | -------------------- |
| **`ThreadTime`**     | 17,0 [15,1 ; 19,6]   | 6,6 [5,6 ; 7,2]    | 24,1 [20,9 ; 28,2]   |
| `ScriptDuration`     | 8,5 [7,8 ; 9,7]      | 2,2 [2,0 ; 2,5]    | 11,0 [9,8 ; 12,5]    |
| style                | 3,1 [2,9 ; 3,5]      | 1,5 [1,4 ; 1,7]    | 4,7 [4,3 ; 5,4]      |
| mise en page         | 1,2 [1,1 ; 1,4]      | 0,4 [0,3 ; 0,4]    | 1,6 [1,5 ; 1,8]      |
| reste                | 3,9 [3,3 ; 4,6]      | 2,3 [1,8 ; 2,6]    | 6,3 [5,1 ; 7,4]      |
| `TaskDuration`       | 16,8 [15,0 ; 19,5]   | 6,5 [5,5 ; 7,1]    | 23,9 [20,7 ; 27,9]   |
| processus            | 22,1 [18,7 ; 25,8]   | 9,5 [8,0 ; 10,6]   | 32,0 [27,5 ; 37,8]   |
| horloge              | 17,1 [15,0 ; 20,2]   | 25,2 [23,4 ; 29,1] | 43,5 [41,4 ; 47,4]   |
| repos                | 111,4 [76,5 ; 135,1] | 7,7 [6,3 ; 8,4]    | 119,7 [82,6 ; 145,0] |
| part script, %       | 49,0 [48,4 ; 50,8]   | 34,7 [33,9 ; 35,8] | 45,4 [44,3 ; 46,8]   |
| part style, %        | 18,9 [18,5 ; 19,5]   | 23,8 [23,4 ; 25,2] | 20,1 [19,5 ; 20,8]   |
| part mise en page, % | 7,3 [7,1 ; 7,5]      | 5,8 [5,6 ; 6,1]    | 6,8 [6,7 ; 7,0]      |
| part reste, %        | 24,1 [22,9 ; 24,7]   | 34,8 [32,0 ; 36,0] | 27,1 [25,2 ; 27,8]   |

**La fin tombe avant le travail tardif.** Sur l'aller de `/herbier`, le fil principal a dépensé 111 ms à la fin de la pause d'une seconde, contre 17,0 ms à la deuxième image. Ce « repos » contient les animations d'entrée et `herbierSpin`, infinie ; la part due à du travail différé de la route n'en est pas séparée. La grandeur de décision ne voit pas ce temps.

## Témoin A/A, passe par passe (`ThreadTime`, %, `aa` / `ref` − 1)

| Route, trajet           | 1    | 2    | 3    | 4     | 5     | 6    | 7    | 8     | 9    | maximum  | des médianes |
| ----------------------- | ---- | ---- | ---- | ----- | ----- | ---- | ---- | ----- | ---- | -------- | ------------ |
| `/counter` aller        | +2,7 | +5,6 | +2,1 | −5,4  | +9,9  | +0,8 | −0,8 | +5,4  | −2,2 | **9,9**  | +2,5         |
| `/counter` retour       | +4,3 | +1,0 | −3,9 | −3,3  | +5,8  | −1,9 | −3,4 | +9,8  | −1,9 | **9,8**  | +0,7         |
| `/counter` aller-retour | +0,8 | +8,0 | −1,2 | −2,0  | +11,4 | +3,0 | +1,4 | +10,9 | −2,0 | **11,4** | +3,7         |
| `/herbier` aller        | −0,2 | +1,9 | +1,0 | −15,8 | +2,4  | −2,8 | −0,9 | +8,5  | −4,5 | **15,8** | −2,4         |
| `/herbier` retour       | +2,0 | +4,0 | −2,1 | −7,5  | +1,2  | +3,9 | +0,1 | +10,2 | −2,3 | **10,2** | +1,6         |
| `/herbier` aller-retour | +1,8 | +2,7 | −0,7 | −17,4 | +4,4  | −2,7 | +1,4 | +6,0  | −1,8 | **17,4** | −2,3         |

Le niveau change d'une séance à l'autre pour une même cible : la médiane d'une séance `ref` ou `aa` va d'environ 10,5 à 14,3 ms sur `/counter` et de 20,5 à 28,5 ms sur `/herbier` (aller-retour), et les passes 1 et 2 sont parmi les plus basses (valeurs brutes dans `mesures/n0.json`). La passe 4 de `/herbier` porte le maximum. **La cause n'est pas établie.** Aucune règle de N0 ne porte sur ce témoin, et la série n'a pas été relancée. Conséquence pratique : sur cette machine, un écart de navigation de l'ordre de 10 % entre deux variantes ne se lit pas sur une passe.

## Part du JavaScript

| Part du JavaScript, variante `ref`                       | `/counter` aller | retour | aller-retour | `/herbier` aller | retour | aller-retour |
| -------------------------------------------------------- | ---------------- | ------ | ------------ | ---------------- | ------ | ------------ |
| compteurs : `ScriptDuration` / `ThreadTime`, % (minimum) | 42,7             | 30,5   | 37,3         | 49,0             | 34,7   | 45,4         |
| trace : JavaScript / somme de la trace, %                | 47,0             | 34,9   | 41,4         | 51,0             | 42,5   | 48,6         |
| trace : JavaScript, ms                                   | 3,33             | 2,30   | 5,70         | 8,57             | 2,62   | 11,16        |
| trace : somme / `ThreadTime` des mêmes fenêtres          | 0,88             | 0,85   | 0,87         | 0,91             | 0,85   | 0,89         |
| trace : `ThreadTime` sous trace, ms                      | 8,1              | 7,7    | 16,1         | 18,5             | 7,2    | 25,7         |
| série : `ThreadTime` sans trace, ms                      | 6,4              | 5,5    | 12,0         | 17,0             | 6,6    | 24,1         |

| Trace, % de la somme [min ; max] de 5 séances | `/counter` aller-retour | `/herbier` aller-retour |
| --------------------------------------------- | ----------------------- | ----------------------- |
| JavaScript                                    | 41,4 [40,7 ; 43,2]      | 48,6 [48,2 ; 49,5]      |
| compilation                                   | 0,0 [0,0 ; 0,0]         | 0,0 [0,0 ; 0,0]         |
| ramasse-miettes                               | 3,9 [1,7 ; 5,7]         | 2,2 [1,4 ; 2,2]         |
| style                                         | 26,5 [25,6 ; 26,8]      | 20,8 [20,5 ; 21,3]      |
| mise en page                                  | 7,2 [7,2 ; 7,4]         | 7,9 [7,8 ; 7,9]         |
| dessin                                        | 7,5 [7,3 ; 7,8]         | 10,9 [10,9 ; 11,2]      |
| reste                                         | 13,3 [12,5 ; 13,5]      | 9,6 [9,3 ; 9,7]         |

- **Compteurs** : `ScriptDuration` compte les minuteurs, images, `popstate`, `MutationObserver` et les appels DOM faits depuis eux. Il **ne compte pas** les suites de promesse, de `import()` et de `fetch`, ni le ramasse-miettes hors script, ni le style et la mise en page forcés depuis le JavaScript (comptés dans leurs durées). C'est un minimum. Cette liste vient d'une sonde jetable faite avant la série, non rejouée par ce banc.
- **Trace** : 5 séances de `ref` par route, après la série, hors décision. Temps propre du fil principal entre les marques ; un événement non classé prend le poste de son parent (comme `compilateur-fusion/demo-trace.mjs`). La somme ne couvre que **85 à 91 %** du `ThreadTime` des mêmes fenêtres (**sous 0,9** presque partout) : ce qui manque n'est pas attribué. La trace pèse aussi sur ce qu'elle mesure (`ThreadTime` sous trace plus élevé que dans la série, surtout sur `/counter`). Rapporté au `ThreadTime` sous trace, le JavaScript vaut 35 % (`/counter`) et 43 % (`/herbier`) d'un aller-retour.
- Cette part compte les appels DOM faits depuis le JavaScript (création, attributs, insertion, retrait). Un runtime plus léger ne les supprime pas tous : la part est donc un **plafond**, pas un gain.
- Ne sont pas séparables ici : le code de CraftTS et celui de la démo, le JS pur et le DOM natif, le routeur et le rendu.
- Le style causé par l'appel de transition n'est pas dans la part du JS.
- En regard, le journal (`docs/plans/root/perf-web-decisions.md:375-379`) donne pour l'aller-retour 45 % (`/counter`) et 25 % (`/herbier`) de « JS exécuté ». La machine, la route de départ et la fenêtre diffèrent (le journal attendait 250 ms après `popstate`, animations comprises). Une fenêtre plus longue ferait baisser la part du JS ; l'écart sur `/herbier` peut venir de là : **non vérifié**.

## Transitions de vue

Elles sont activées par la démo (`apps/demo/src/app/app.config.ts:139`) et **appelées à chaque navigation, mais toujours sautées** : `libs/core/src/lib/craft-view-transition.ts:222-228` valide le DOM puis appelle `skipTransition()`. Aux contrôles, `ready` est rejetée en `AbortError` à tous les appels. On pèse donc l'appel et son saut, pas une animation. La démo n'est pas modifiée : `sansVT` sert la même construction avec `document.startViewTransition = undefined`, condition d'observation et non variante. Poids = 1 − `sansVT` / `ref` par passe.

| Route, trajet           | poids, médiane [min ; max], % | témoin maximal, % | style, ms (`ref` − `sansVT`) | `ThreadTime`, ms | lecture                    |
| ----------------------- | ----------------------------- | ----------------- | ---------------------------- | ---------------- | -------------------------- |
| `/counter` aller        | 23,2 [16,2 ; 27,0]            | 9,9               | 1,30                         | 1,49             | distingué du bruit         |
| `/counter` retour       | 26,6 [23,5 ; 28,5]            | 9,8               | 1,35                         | 1,37             | distingué du bruit         |
| `/counter` aller-retour | 23,0 [20,0 ; 28,1]            | 11,4              | 2,66                         | 2,71             | distingué du bruit         |
| `/herbier` aller        | 8,7 [1,8 ; 13,7]              | 15,8              | 1,57                         | 1,56             | **non distingué du bruit** |
| `/herbier` retour       | 21,6 [15,6 ; 28,7]            | 10,2              | 1,33                         | 1,42             | distingué du bruit         |
| `/herbier` aller-retour | 12,5 [7,6 ; 18,4]             | 17,4              | 2,99                         | 2,60             | **non distingué du bruit** |

L'écart est presque entièrement du style. Sur l'aller-retour de `/counter` il dépasse l'écart maximal du témoin ; sur celui de `/herbier` il ne le dépasse pas, bien que les 9 passes soient positives. Le journal attribuait environ 14 % de l'aller-retour de `/counter` aux transitions, en instructions CPU sur une autre machine et une autre fenêtre.

## Contrôles et fuites

- `ref` et `aa` identiques à l'octet. Avant de chronométrer, une séance de 3 allers-retours par cible et par route : état après le lien égal à l'état au chargement à froid (corps et nombre d'éléments : 57 pour `/counter`, 269 pour `/herbier`, 56 au départ), puis après chaque aller et chaque retour.
- Pendant la série, après chaque pause : corps, nombre d'éléments, titre et URL exacts, nombre d'éléments identique à la fin et après la pause, aucune erreur de page, aucun 404, même processus de rendu. Aucun arrêt.
- Fuites : après ramassage, mêmes compteurs au début et à la fin de toutes les séances (`/counter` : 485 nœuds et 53 écouteurs ; `/herbier` : 882 nœuds et 82 écouteurs). Aucun avertissement. Le tas monte un peu (`/counter` 5,21 à 5,36 Mo, `/herbier` 6,12 à 6,23 Mo, médianes) : donné pour information, ce n'est pas une fuite établie.
- Vérifié : dans une copie sans `counter-*.js`, le mode navigation s'arrête au contrôle à froid, avec code 1, avant toute mesure.
- Dérive entre tours (`ref`, `ThreadTime`, médiane des séances par rang de tour) : aller de `/herbier` de 22,7 à 26,8 ms sur les 3 premiers tours écartés, puis 13,1 à 23,1 ms sur les tours comptés ; aller de `/counter` de 5,4 à 8,1 ms. Les valeurs brutes sont dans l'ordre dans le JSON.

## Limites de N0

- Non couverts : `navigateByUrl`, `pushState`, le clic sur un lien, la préparation au survol, la première visite d'une route.
- Les fenêtres durent quelques millisecondes à quelques dizaines : le socle y pèse, surtout sur `/counter`.
- `herbierSpin` tourne aussi dans la fenêtre de retour jusqu'au démontage.
- Des ms CPU d'un conteneur partagé, navigateur sans affichage. Pas de témoin Solid.
- Cause de la dispersion du témoin : non établie.
