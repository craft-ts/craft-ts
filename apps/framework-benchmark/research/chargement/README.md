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
- `transitions/` : transitions de vue du routeur (étape T0), sonde, résultats et correctif proposé ([transitions/README.md](./transitions/README.md)) ; données : `mesures/t0.json`.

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

# Page dormante (étape C2)

La construction rend `/counter` et `/herbier` en HTML par le vrai `renderCraft` ; le navigateur ne reçoit qu'un écouteur en ligne. Au premier geste, il charge l'application, hydrate, puis rejoue l'événement. Rien n'est modifié dans `libs/` ni `apps/demo`. Séries du 26 décembre 2026, commit `40fe96e`, Chromium 159.0.8154.112, Node 24.24.0, conteneur partagé. Données : `mesures/c2.json`.

**Décision, selon ma série : aucun des quatre cas d'abandon n'est atteint.** Le gain au chargement est de 61 à 63 % sur `/counter` et de 43 à 49 % sur `/herbier` (CPU du fil principal). Le coût est différé, pas supprimé : le premier clic passe de 4 à 6 ms à 71 à 94 ms en médiane. L'adoption est une décision de Romain.

## Les quatre cas d'abandon

| Cas                                          | Seuil d'abandon      | `/counter`     | `/herbier`      | Atteint |
| -------------------------------------------- | -------------------- | -------------- | --------------- | ------- |
| Gain au chargement, passe la moins favorable | moins de 35 %        | 60,7 %         | 42,8 %          | non     |
| Écouteur compressé (gzip 9)                  | plus de 5 000 octets | 1 319          | 1 297           | non     |
| Premier clic, **pire cas** de 31 (médiane)   | plus de 200 ms       | 83,8 (70,6) ms | 125,0 (93,7) ms | non     |
| Divergence d'hydratation inévitable          | une seule            | aucune         | aucune          | non     |

Le plan ne dit pas si 200 ms porte sur la médiane ou sur le pire cas. La lecture stricte (pire cas) a été fixée avant la mesure ; ici les deux lectures concluent de même.

## Chargement (série 1 : 9 passes de 31 chargements)

Grandeur de décision : `ThreadTime`, à la même fin que la référence (même contenu visible). Médiane des passes [min ; max], ms.

| Route, grandeur         | référence             | dormante              | écart des médianes |
| ----------------------- | --------------------- | --------------------- | ------------------ |
| `/counter` `ThreadTime` | 75,1 [70,1 ; 85,2]    | 29,0 [26,5 ; 32,2]    | −61,4 %            |
| `/counter` processus    | 127,0 [117,0 ; 156,8] | 63,4 [57,2 ; 72,0]    | −50,1 %            |
| `/counter` repos        | 77,3 [72,5 ; 85,9]    | 29,5 [26,9 ; 32,7]    | −61,9 %            |
| `/counter` horloge      | 143,7 [130,9 ; 182,9] | 125,7 [121,3 ; 129,2] | −12,5 %            |
| `/herbier` `ThreadTime` | 124,8 [103,2 ; 133,9] | 66,8 [56,9 ; 73,1]    | −46,5 %            |
| `/herbier` processus    | 189,2 [150,0 ; 208,8] | 105,1 [88,7 ; 116,0]  | −44,4 %            |
| `/herbier` repos        | 161,7 [131,7 ; 176,5] | 103,7 [80,4 ; 115,3]  | −35,9 %            |
| `/herbier` horloge      | 189,7 [153,4 ; 221,7] | 162,8 [149,0 ; 175,0] | −14,2 %            |

Témoin A/A et gain, passe par passe (`ThreadTime`, %) :

| Passe             | 1    | 2    | 3    | 4    | 5    | 6    | 7    | 8    | 9    |
| ----------------- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| `/counter` témoin | −0,1 | +1,4 | +0,4 | −0,6 | +4,0 | −0,1 | +0,5 | −2,6 | +1,8 |
| `/counter` gain   | 62,9 | 62,7 | 60,9 | 62,0 | 60,7 | 61,6 | 61,8 | 62,8 | 61,8 |
| `/herbier` témoin | +0,8 | +1,9 | −0,5 | +1,1 | +0,9 | +3,0 | +2,7 | +0,6 | +4,9 |
| `/herbier` gain   | 48,6 | 43,8 | 45,4 | 46,2 | 44,7 | 47,6 | 42,8 | 44,9 | 47,4 |

- Règle de lecture : écart maximal du témoin E = 4,0 % (`/counter`) et 4,9 % (`/herbier`), soit un seuil 3 × E de 12,1 % et 14,6 %. Le gain de chaque passe le dépasse.
- Le champ `verdict` de `route-lab.mjs` (« non mesurable ici ») applique le seuil de 3 % de C0 : ignoré ici.
- **Sur l'horloge, rien n'est conclu** : la médiane des passes ne baisse que de 12,5 % et 14,2 %, alors que le témoin A/A de cette colonne s'écarte jusqu'à 29,1 % (`/counter`) et 11,5 % (`/herbier`). Le gain montré ici est du CPU ; qu'il fasse arriver l'écran plus tôt n'est pas établi.
- La colonne « repos » (400 ms après la fin) de `/herbier` descend à 34,4 % et 34,7 % de gain sur deux passes. Ce n'est pas la grandeur de décision : l'animation de la page tourne aussi sans JavaScript et pèse dans les deux variantes.
- Le témoin de la colonne « processus » monte à 14,1 % sur une passe de `/counter`.

## Premier clic (série 2 : 31 répétitions, fichiers en cache, CPU non ralenti)

Du `pointerdown` à la première mutation où l'état attendu est vrai (`counter-value` à « 1 », message « Saved to the herbarium. »). Médiane [min ; max], ms.

| Route      | référence démarrée | dormante            | dormante, deux images après | dont réveil        |
| ---------- | ------------------ | ------------------- | --------------------------- | ------------------ |
| `/counter` | 3,6 [3,2 ; 5,8]    | 70,6 [57,5 ; 83,8]  | 75,3 [71,3 ; 88,4]          | 32,9 [28,3 ; 40,6] |
| `/herbier` | 5,8 [5,1 ; 9,8]    | 93,7 [83,8 ; 125,0] | 102,0 [89,5 ; 130,9]        | 52,2 [45,0 ; 75,9] |

Deux images après, la référence vaut 5,5 ms (`/counter`) et 19,8 ms (`/herbier`). « Réveil » va de l'appel de `reveiller()` à la fin de l'hydratation : le reste comprend le chargement des modules depuis le cache et leur évaluation. L'appui et le relâchement de la souris sont sans délai : cas défavorable, un humain laisse quelques dizaines de ms entre les deux.

## Poids (octets, gzip 9)

| Route      | écouteur (brut / gzip) | page dormante (brut / gzip) | surcoût des clés et marqueurs (brut / gzip) | JS chargé au réveil (fichiers, brut / gzip) | JS de la référence    |
| ---------- | ---------------------- | --------------------------- | ------------------------------------------- | ------------------------------------------- | --------------------- |
| `/counter` | 2 668 / 1 319          | 71 098 / 9 635              | 7 414 / 766                                 | 52, 459 225 / 156 041                       | 36, 448 374 / 147 549 |
| `/herbier` | 2 622 / 1 297          | 259 831 / 19 050            | 54 150 / 3 735                              | 50, 473 548 / 158 381                       | 34, 462 654 / 149 840 |

Le document de référence pèse 4 648 octets (1 367 gzip). La liste de préchargement est comprise dans l'écouteur. Les deux dernières colonnes sont compressées fichier par fichier, et ont été calculées après les séries : elles ne sont pas dans `c2.json`. Les bancs servent sans compression.

## Équivalence

`controle.mjs` : 119 contrôles, aucun échec (détail dans `mesures/c2.json`).

- DOM normalisé identique à la référence avant le clic et 600 ms après (57 éléments ; 269 puis 274).
- **Seule différence admise**, sur `/herbier` : `value=""` sur `#gallery-name` et `value="x"` sur `#gallery-invalid`. Le HTML ne porte la valeur que par l'attribut, le client écrit la propriété. Les propriétés sont égales.
- Aucune divergence d'hydratation, aucune erreur de page, aucun 404 ; aucun JavaScript chargé avant le geste.
- DOM repris et non recréé : une propriété posée sur le bouton et sur `main` avant le clic se retrouve après.
- Contrôle négatif : un texte rendu modifié donne une divergence sur les deux routes. Sans le fichier d'entrée, l'échec de l'import apparaît en erreur de page.
- Même état final (DOM, URL, focus, nombre d'éléments) pour : trois clics rapides sur `+1` (3) ; Entrée sur `+1` (1, pas 2) ; bouton de navigation (132 éléments) ; flèche bas sur ce bouton (focus sur le premier lien) ; onglet « Query » ; bascule clair/sombre ; lien d'évitement ; lien externe `target="_blank"`. Un témoin posé avant l'écouteur confirme que ces gestes ont été faits application endormie.

## `preventDefault` synchrone

| Cas                                      | Ce qui se passe                                                                                                                                                       | Vérifié                                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Bouton                                   | action native annulée, refaite au rejeu                                                                                                                               | oui                                                                                                                           |
| Lien sans `target`                       | retenu ; au rejeu, le routeur peut appeler `preventDefault` à temps (`libs/core/src/lib/craft-router.ts:756`), sinon le clic rejoué suit le lien. Il attend le réveil | suivi d'un lien vérifié (évitement) ; lien interne du routeur **non vérifié** (aucun n'est visible sans ouvrir la navigation) |
| Lien d'évitement                         | mène à `/#main` dans les deux variantes, à cause de `<base href="/">` : pas un effet de la page dormante                                                              | oui                                                                                                                           |
| Lien `a[target]`, clic avec modification | natif                                                                                                                                                                 | `a[target]` oui ; modification non vérifiée                                                                                   |
| Formulaire                               | retenu, rejoué par `requestSubmit`                                                                                                                                    | **non vérifié** : aucun formulaire sur ces routes (ailleurs, par exemple `login-form.ts:94`)                                  |
| `keydown`                                | jamais annulé : une flèche peut faire défiler la page avant le rejeu, alors que `apps/demo/src/app/app.ts:161`, `179`, `199`, `213` l'auraient empêché                | lu dans le code, défilement non mesuré                                                                                        |

Non couverts : glisser, molette, tactile, saisie pendant le réveil (l'événement `input` n'est pas rejoué), API qui exigent une activation utilisateur récente.

## Ce que voit l'utilisateur

Le même écran avec moins de travail au chargement, puis un premier geste plus lent que sur la référence : environ 70 ms sur `/counter` et 95 ms sur `/herbier` en médiane, fichiers en cache. Les gestes suivants sont ceux de l'application ordinaire. Le coût est **différé, pas supprimé**, et la page charge au réveil un peu plus de JavaScript que la référence.

## Limites

- **La première visite au réseau réel n'est pas mesurée** : au premier geste, le JavaScript n'est pas en cache, et le délai dépendra du réseau (environ 156 ko compressés en une cinquantaine de fichiers).
- L'état du cache de code compilé de V8 pendant la série 2 n'est pas vérifié.
- Deux routes sans requête, sans minuterie au départ et sans paramètre.
- Une page qui agit seule devrait se réveiller sans geste.
- L'instantané est vide : le transfert d'état n'est pas éprouvé.
- Un `pointerdown` suffit à réveiller : un défilement tactile le ferait sans doute (déduit, non vérifié).
- Pas de comparaison à Solid. Des ms d'un conteneur partagé, navigateur sans affichage.

## Commandes

```sh
cd /home/user/craft-ts
export PATH=/opt/node24/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/home/user/craft-ts/tmp/pw-browsers
export NX_DAEMON=false NX_NO_CLOUD=true
npx nx run demo:build:production --skipSync
rm -rf tmp/chargement/ref tmp/chargement/aa tmp/chargement/dormante && mkdir -p tmp/chargement
cp -a dist/apps/demo tmp/chargement/ref
cp -a dist/apps/demo tmp/chargement/aa
D=apps/framework-benchmark/research/chargement
node $D/dormante/preparer.mjs
node $D/dormante/controle.mjs          # doit passer avant toute série
V=ref=tmp/chargement/ref,aa=tmp/chargement/aa,dormante=tmp/chargement/dormante
# série 1, seule
cat /proc/loadavg > tmp/chargement/c2-serie1.charge
node $D/route-lab.mjs --variantes $V --dom-different dormante --chargements 31 --sortie tmp/chargement/c2-chargement.json
cat /proc/loadavg >> tmp/chargement/c2-serie1.charge
# série 2, seule
cat /proc/loadavg > tmp/chargement/c2-serie2.charge
node $D/dormante/premier-clic.mjs --sortie tmp/chargement/c2-clic.json
cat /proc/loadavg >> tmp/chargement/c2-serie2.charge
node $D/dormante/rapport.mjs
```

Chaque série a été lancée une fois, sans coupure. Charge à une minute : 0,41 puis 0,73 (série 1), 0,73 puis 0,58 (série 2).

## Fichiers

- `dormante/ecouteur.js.txt`, `reveil.ts.txt`, `serveur.ts.txt` : écouteur, entrée de réveil, rendu serveur.
- `dormante/vite.client.ts.txt`, `vite.serveur.ts.txt` : constructions dérivées de celle de la démo.
- `dormante/preparer.mjs`, `controle.mjs`, `premier-clic.mjs`, `rapport.mjs`, `commun.mjs`.
- `mesures/c2.json` : empreintes, charge, décision, poids, contrôles, les deux séries brutes.

# Page dormante, suite (étape D1)

La variante candidate est la page dormante **avec téléchargement au repos** : après `load`, puis `requestIdleCallback`, si aucun geste n'a commencé, un Worker en ligne fait `fetch` (priorité basse) des fichiers de l'application, sans les exécuter. La page dormante de `C2`, sans ce téléchargement, est mesurée à côté. Rien n'est modifié dans `libs/` ni `apps/demo`. Séries du 26 décembre 2026, commit `9d12436` plus les fichiers de recherche non commités, Chromium 159.0.8154.112, Node 24.24.0, conteneur partagé. Données : `mesures/d1.json`.

**Décision selon la règle du plan, sur les deux séries : abandon.** Sur `/herbier`, le gain au chargement, compté jusqu'à la fin du téléchargement, tombe sous le seuil de 35 % : **33,9 % sur une passe de l'exécuteur, puis 32,9 %, 33,9 % et 34,0 % sur trois passes du relecteur**. Les autres passes vont de 36,0 à 41,9 % chez l'exécuteur. `/counter` reste au-dessus de 51 %. Aucun autre cas d'abandon n'est atteint, et la réserve est signalée dans les deux séries.

Les tableaux ci-dessous sont ceux de l'exécuteur, sauf mention. La série du relecteur est résumée dans « Série du relecteur », et ses données sont dans `mesures/d1.json`, clé `relecteur`.

## Les cas d'abandon et la réserve

| Cas                                                                             | Seuil          | `/counter`                 | `/herbier`       | Atteint               |
| ------------------------------------------------------------------------------- | -------------- | -------------------------- | ---------------- | --------------------- |
| Gain au chargement, passe la moins favorable                                    | moins de 35 %  | 53,2 %                     | **33,9 %**       | **oui, `/herbier`**   |
| Clic 5 s après l'affichage, pire cas (médiane)                                  | plus de 200 ms | 119,4 (84,5) ms            | 157,4 (105,6) ms | non                   |
| Geste perdu ou qui change de sens, sans correctif                               | un seul        | aucun sans correctif       | aucun            | non (voir les gestes) |
| Divergence sur la route avec requête, sans correctif                            | une seule      | (`/slow-page`, `/query/1`) |                  | non                   |
| Réserve : clic immédiat, début → DOM, écart à la référence (médiane / pire cas) | plus de 20 %   | +45,6 / +45,8 %            | +47,9 / +47,3 %  | **signalée**          |

## Gestes faits application endormie

`dormante/gestes.mjs` compare à la référence, après le même geste : URL, titre, DOM normalisé, propriétés des champs, focus, `history.length`, documents chargés, divergences, erreurs. Passe rejouée avant les séries : aucun écart non prévu pour la candidate. Les différences avec `controle.mjs` : classes CSS triées avant comparaison, marge de 20 px sur le défilement, fichiers `.js` retenus 1 à 1,5 s pour que le geste tombe application endormie.

| Geste                                                                        | Dormante `C2`                                    | Candidate                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| A1 liens internes `/css-vars`, `/view-transitions`, `/slow-page` ; Précédent | identique                                        | identique                                                  |
| A2 formulaire vide soumis                                                    | identique                                        | identique                                                  |
| A2 `/login-form` rempli, clic ou Entrée                                      | **perdu** : champs vidés                         | identique, corrigé dans l'écouteur                         |
| A2 tâche ajoutée par Entrée (`/full-demo`)                                   | **perdu**                                        | identique, corrigé                                         |
| A3 texte posé sans focus, puis clic ailleurs                                 | **perdu** : effacé                               | identique, corrigé                                         |
| A3 frappe pendant le réveil (deux retards)                                   | **tronqué** (10 ou 9 lettres sur 20)             | identique, corrigé                                         |
| A3 `selectOption` (`/list-with-pagination`)                                  | **perdu**, page restée endormie                  | identique, corrigé                                         |
| A4 tap sur `+1`, tap sur un lien interne                                     | identique                                        | identique                                                  |
| A4 défilement tactile `/herbier`                                             | identique ; le défilement **réveille**           | identique ; réveille aussi                                 |
| A5 `/slow-page`                                                              | identique, 0 divergence, heure du serveur gardée | identique                                                  |
| A5 `/query/1` sans geste                                                     | **reste « Loading »**                            | identique (réveil au repos)                                |
| A5 `/query/1`, clic « Next user »                                            | identique                                        | identique (page déjà réveillée seule)                      |
| A5 `/query/1`, deuxième visite (cache localStorage)                          | 1 divergence, DOM final identique                | 1 divergence, DOM final identique ; correctif dans `libs/` |

**Route avec requête.** Aucune route de la démo ne fait de requête HTTP au départ avec transfert d'état : **une requête HTTP n'est donc pas vérifiée**. `/slow-page` (garde et requête `craftSleep` de 1,5 s) est la plus proche. La référence les exécute dans le navigateur ; la dormante affiche le résultat du serveur, transféré grâce à la liste ajoutée dans `serveur.ts.txt`, et ne le recalcule pas. Contrôle négatif, instantané vidé : 3 divergences et heure changée, sur les deux dormantes. `/query/1` a un instantané vide : le client exécute la requête au réveil.

**Rien n'est évalué avant le geste** (`Debugger.scriptParsed` sur `/assets/`) :

| Route      | `.js` livrés avant le geste | Modules analysés avant | Analysés après le clic | Nouvelles demandes `.js` après le clic |
| ---------- | --------------------------: | ---------------------: | ---------------------: | -------------------------------------: |
| `/counter` |                          52 |                      0 |                     52 |                                      0 |
| `/herbier` |                          50 |                      0 |                     50 |                                      0 |

## B1 : gain au chargement (9 passes de 31 chargements, réseau non ralenti)

Même mesure que `C2` (`route-lab.mjs`, `ThreadTime`), avec `--telechargement dormante-repos`. Médiane des passes [min ; max], ms. Pour la candidate, « fin du téléchargement » est la valeur qui décide.

| Route, grandeur                      | référence             | dormante              | candidate                |
| ------------------------------------ | --------------------- | --------------------- | ------------------------ |
| `/counter` à l'affichage             | 97,3 [93,5 ; 106,7]   | 38,6 [35,9 ; 40,4]    | 42,1 [40,0 ; 42,8]       |
| `/counter` fin du téléchargement     | (affichage)           | (affichage)           | **45,1 [42,4 ; 45,8]**   |
| `/counter` processus, fin du téléch. | 173,7 [165,4 ; 190,1] | 78,6 [74,5 ; 83,7]    | 90,4 [87,7 ; 92,2]       |
| `/herbier` à l'affichage             | 158,7 [153,3 ; 164,6] | 88,6 [83,7 ; 94,4]    | 90,8 [83,5 ; 92,3]       |
| `/herbier` fin du téléchargement     | (affichage)           | (affichage)           | **101,4 [91,4 ; 103,6]** |
| `/herbier` processus, fin du téléch. | 234,7 [226,5 ; 251,8] | 139,3 [131,6 ; 145,4] | 159,4 [144,9 ; 163,5]    |

L'attente du téléchargement vaut 43 ms (`/counter`) et 47 ms (`/herbier`) en médiane.

Gain par passe (%), référence prise à son affichage :

| Passe                    | 1    | 2    | 3        | 4    | 5    | 6    | 7    | 8    | 9    |
| ------------------------ | ---- | ---- | -------- | ---- | ---- | ---- | ---- | ---- | ---- |
| `/counter` témoin A/A    | +5,1 | −0,3 | −1,2     | +2,9 | −1,2 | −1,7 | −3,7 | +1,3 | +3,0 |
| `/counter` gain (décide) | 54,7 | 55,0 | 54,7     | 55,3 | 54,3 | 54,1 | 57,6 | 53,5 | 53,2 |
| `/herbier` témoin A/A    | +1,5 | +1,5 | +0,1     | −3,3 | −3,4 | +3,3 | −3,5 | −0,7 | −4,2 |
| `/herbier` gain (décide) | 36,9 | 36,6 | **33,9** | 41,9 | 38,9 | 36,0 | 37,2 | 36,1 | 37,1 |

- Seuil de lecture (3 × écart maximal du témoin) : 15,4 % (`/counter`) et 12,6 % (`/herbier`). Toutes les passes le dépassent.
- À côté, médiane [min ; max] du gain sur `/herbier` : à l'affichage 43,2 % [40,3 ; 46,9] ; dormante sans téléchargement 44,7 % [41,8 ; 45,8] ; fenêtre égale de 400 ms 32,6 % [30,5 ; 35,1] ; processus entier 30,8 % [29,7 ; 38,8].
- Le travail du Worker n'entre pas dans `ThreadTime` : il apparaît dans « processus ». Le téléchargement n'est pas gratuit.
- `/herbier` est animée : une part du coût compté pendant l'attente est probablement de l'animation. Elle n'est pas isolée, et la règle compte le tout.
- Le champ `verdict` de `route-lab.mjs` (seuil de 3 % de `C0`) est ignoré.

## B2 : première visite (15 répétitions par cas, cache vide, gzip 9, réseau ralenti)

`dormante/premiere-visite.mjs` : contexte neuf et cache vidé à chaque visite, `Network.emulateNetworkConditions` (150 ms, 200 000 et 93 750 octets/s), même gzip pour les quatre variantes. Temps depuis le début de la navigation ; le « contenu visible » est le bouton présent, puis deux images. 240 visites, aucun geste perdu, aucune divergence, erreur ni 404. Médiane [pire cas], ms.

| Route, grandeur                       | référence   | témoin `aa` | dormante    | candidate     |
| ------------------------------------- | ----------- | ----------- | ----------- | ------------- |
| `/counter` contenu visible            | 2056 [2080] | 2056 [2071] | 932 [936]   | 928 [938]     |
| `/counter` clic immédiat, début → DOM | 2082 [2104] | 2081 [2096] | 3039 [3061] | 3031 [3068]   |
| `/counter` clic immédiat, geste → DOM | 4 [4]       | 4 [6]       | 2098 [2108] | 2092 [2118]   |
| `/counter` clic à 5 s, geste → DOM    | 4 [9]       | 4 [5]       | 1787 [1794] | **85 [119]**  |
| `/herbier` contenu visible            | 2115 [2135] | 2127 [2143] | 966 [975]   | 966 [982]     |
| `/herbier` clic immédiat, début → DOM | 2132 [2152] | 2147 [2167] | 3148 [3168] | 3153 [3171]   |
| `/herbier` clic immédiat, geste → DOM | 6 [7]       | 6 [8]       | 2174 [2185] | 2174 [2197]   |
| `/herbier` clic à 5 s, geste → DOM    | 7 [9]       | 7 [9]       | 1741 [1753] | **106 [157]** |

Témoin (plus grand écart `aa`/`ref` des 3 blocs) : contenu visible et début → DOM, moins de 0,7 % ; geste → DOM, 4,6 à 11,1 %. Les écarts des deux dormantes à la référence, sur ces grandeurs, se lisent tous.

Demandes et octets de corps compressés, comptés par le serveur et coupés au geste :

| Cas                             | référence    | dormante     | candidate    |
| ------------------------------- | ------------ | ------------ | ------------ |
| `/counter` clic immédiat, avant | 38 / 260 176 | 2 / 120 895  | 2 / 121 717  |
| `/counter` clic immédiat, après | 0            | 52 / 155 876 | 52 / 155 876 |
| `/counter` clic à 5 s, avant    | 38 / 260 176 | 2 / 120 895  | 54 / 277 593 |
| `/counter` clic à 5 s, après    | 0            | 52 / 155 876 | 0            |
| `/herbier` clic immédiat, avant | 36 / 262 467 | 2 / 130 310  | 2 / 131 159  |
| `/herbier` clic immédiat, après | 0            | 50 / 158 223 | 50 / 158 223 |
| `/herbier` clic à 5 s, avant    | 36 / 262 467 | 2 / 130 310  | 52 / 289 382 |
| `/herbier` clic à 5 s, après    | 0            | 50 / 158 223 | 0            |

- **Le contenu arrive environ 1,1 s plus tôt ; le premier geste fait tout de suite aboutit environ 1 s plus tard que sur la référence.** Un clic immédiat précède le téléchargement au repos : la candidate se comporte alors comme la dormante.
- 5 s après, les fichiers viennent du cache (0 demande) : 85 et 106 ms contre 4 et 7 ms.
- Le ralentissement atteint bien le Worker : ses demandes s'étalent sur environ 1,6 s vues du serveur.
- La dormante demande 52 et 50 fichiers, la référence 36 et 34. Que cela explique la réserve n'est pas isolé.

## Série du relecteur

Mêmes commandes, mêmes fichiers servis, lancées seules et sans coupure (charge à une minute : 0,15 puis 0,85 pour B1, 0,31 puis 0,11 pour B2). `E` est la série de l'exécuteur, `R` celle du relecteur.

| Grandeur                                              | `/counter` E | `/counter` R | `/herbier` E | `/herbier` R |
| ----------------------------------------------------- | -----------: | -----------: | -----------: | -----------: |
| Gain, fin du téléchargement, pire passe (décide), %   |         53,2 |         51,5 |     **33,9** |     **32,9** |
| Gain à l'affichage, pire passe, %                     |         55,9 |         56,2 |         40,3 |         38,5 |
| Gain de la dormante de `C2`, pire passe, %            |         59,9 |         58,6 |         41,8 |         40,7 |
| Écart maximal du témoin, %                            |          5,1 |         11,0 |          4,2 |          6,5 |
| Référence, médiane, ms                                |         97,3 |         90,7 |        158,7 |        144,7 |
| Dormante de `C2`, médiane, ms                         |         38,6 |         35,6 |         88,6 |         81,9 |
| Candidate, fin du téléchargement, médiane, ms         |         45,1 |         41,9 |        101,4 |         92,4 |
| Clic à 5 s, geste → DOM, candidate, médiane [pire]    |     85 [119] |      74 [90] |    106 [157] |    103 [142] |
| Clic à 5 s, geste → DOM, dormante de `C2`             |  1787 [1794] |  1784 [1789] |  1741 [1753] |  1738 [1744] |
| Clic immédiat, début → DOM, référence                 |  2082 [2104] |  2080 [2098] |  2132 [2152] |  2137 [2167] |
| Clic immédiat, début → DOM, candidate                 |  3031 [3068] |  3038 [3061] |  3153 [3171] |  3138 [3169] |
| Réserve : écart à la référence, médiane / pire cas, % |  45,6 / 45,8 |  46,1 / 45,9 |  47,9 / 47,3 |  46,9 / 46,3 |
| Contenu visible, référence puis candidate, ms         |   2056 → 928 |   2055 → 933 |   2115 → 966 |   2117 → 962 |

- Le relecteur a recalculé les gains depuis les échantillons bruts : ils concordent avec `mesures/d1.json`.
- Trois fois l'écart maximal du témoin est dépassé à chaque passe, dans les deux séries (seuil de lecture de 32,9 % sur `/counter` chez le relecteur, pour un gain minimal de 51,5 %).
- Demandes et octets : identiques dans les deux séries.

## Gestes trouvés par le relecteur

18 gestes hors de la liste prévue, plus un lien externe ouvert dans le même onglet. Sur la candidate, 14 sont identiques à la référence : liens externes, clic du milieu, Ctrl ou Maj + clic sur un lien, Entrée, Espace, deux ou cinq clics rapprochés. Quatre diffèrent, pour deux défauts :

1. **Clic avec Ctrl ou Maj sur un bouton** (`+1` de `/counter`) : rien ne se passe, la référence compte 1. Cause : `dormante/ecouteur-repos.js.txt:130` et `dormante/ecouteur.js.txt:45`. Alt et Méta sont lus dans le code, non essayés. Les deux dormantes sont touchées.
2. **Deux tâches ajoutées à la suite pendant le réveil** (`/full-demo`) : une seule est créée. Cause : `dormante/ecouteur-repos.js.txt:59` et suivantes rejoue la file sans rendre la main. La référence perd aussi la seconde tâche si les gestes lui sont rejoués de façon synchrone, et la garde avec un délai de 0 ms. La dormante de `C2` perd les deux tâches.

**Correctif identifié, essayé hors des sources** (copie sous `tmp/chargement/relecture-d1/`) : ne laisser passer un clic modifié que sur un lien, et attendre un `setTimeout(0)` entre deux gestes rejoués. 18 gestes sur 18 identiques à la référence, écouteur d'au plus 2 178 octets gzip. Il n'est pas appliqué à `ecouteur-repos.js.txt`, n'est pas passé par `gestes.mjs` et n'a pas été mesuré en série. Le cas d'abandon « geste perdu sans correctif identifié » n'est donc pas atteint.

**Clic fait avant le premier affichage** : sur `/counter`, 500 ms après la présence du bouton dans le DOM, 4 clics sur 50 (candidate) et 7 sur 50 (dormante de `C2`) sont perdus. L'écouteur n'est probablement pas encore posé, car le script en ligne attend la feuille CSS. Dans les 11 cas, le clic précède `first-contentful-paint` : rien n'est encore visible, donc hors de la règle du plan. Au contenu visible, l'écouteur est posé dans toutes les visites des deux séries B2.

**Clic pendant le téléchargement au repos**, réseau ralenti, sonde de 4 visites par cas, médiane sur `/counter` puis `/herbier` : 1 434 et 1 511 ms à 1 s après l'affichage, 443 et 515 ms à 2 s, 80 et 100 ms à 3 s. Aucun geste perdu.

## Poids de l'écouteur et de la page (gzip 9)

| Route      | écouteur `C2` | écouteur candidat (brut / gzip) | page dormante | page candidate |
| ---------- | ------------: | ------------------------------- | ------------: | -------------: |
| `/counter` |         1 319 | 4 346 / 2 091                   |         9 635 |         10 457 |
| `/herbier` |         1 297 | 4 300 / 2 067                   |        19 050 |         19 899 |

Sous les 5 000 octets exigés.

## Conditions, à lever même sans l'abandon

1. `libs/core/src/lib/craft-router-outlet.ts:847-848` : le rendu serveur de `/slow-page` lève hors promesse `getElementById is not a function`. `preparer.mjs` avale ce seul message.
2. `libs/core/src/lib/local-storage-persister.ts:132` et `:165` : différer la restauration tant que la plateforme hydrate (indicateur remis à faux en `libs/component/src/lib/hydrate.ts:131`). Correctif lu dans le code, ni appliqué, ni compilé, ni testé.
3. Les routes qui agissent seules sont listées à la main (`AGIT_SEULE`, `preparer.mjs`) : un mode de construction devrait détecter une requête non résolue au rendu.
4. La liste de transfert d'état est écrite route par route (`serveur.ts.txt`).
5. `dormante/ecouteur-repos.js.txt:130` : clic avec touche de modification perdu sur un bouton. Correctif essayé sous `tmp/`, non appliqué.
6. `dormante/ecouteur-repos.js.txt:59` et suivantes : second de deux ajouts rapprochés perdu. Correctif essayé sous `tmp/`, non appliqué.

## Limites

- Deux séries par mesure, une par agent. Les passes qui font tomber `/herbier` sont à 1 à 2 points du seuil ; la règle retient la moins favorable, et le cas se répète (une passe sur neuf, puis trois sur neuf).
- Le réseau ralenti est celui du protocole de débogage : il n'imite pas l'ouverture des connexions.
- Seuls deux moments de clic sont mesurés en série. Un clic fait pendant le téléchargement n'a qu'une sonde de 4 visites par cas (voir « Gestes trouvés par le relecteur »).
- Un clic fait avant le premier affichage peut être perdu (voir la même partie).
- Relancer `dormante/rapport-d1.mjs` réécrit `mesures/d1.json` et effacerait la clé `relecteur`.
- Le Worker suppose une CSP avec `worker-src blob:` et des fichiers en cache long. Sinon, chargement au geste ; ce repli n'est pas testé.
- Non exercés : cases, radios, `textarea`, listes multiples. Ignorés : `type=file`, `contenteditable`, glisser-déposer. `selectOption` émet des événements non fiables : une sélection faite à la main n'est pas rejouée.
- Firefox, Safari, vrai appareil tactile, vrai réseau : non vérifiés. Le choix du Worker contre `prefetch` repose sur des sondes non publiées.

## Commandes

```sh
cd /home/user/craft-ts
export PATH=/opt/node24/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/home/user/craft-ts/tmp/pw-browsers
export NX_DAEMON=false NX_NO_CLOUD=true
# après la préparation de ref et aa (voir l'étape C2)
D=apps/framework-benchmark/research/chargement
node $D/dormante/preparer.mjs
mkdir -p tmp/chargement/d1-exec2
node $D/dormante/controle.mjs > tmp/chargement/d1-exec2/controle-c2.log
node $D/dormante/controle.mjs --variante dormante-repos > tmp/chargement/d1-exec2/controle-repos.log
node $D/dormante/gestes.mjs --neuf > tmp/chargement/d1-exec2/gestes.log
V=ref=tmp/chargement/ref,aa=tmp/chargement/aa,dormante=tmp/chargement/dormante,dormante-repos=tmp/chargement/dormante-repos
# série B1, seule (--reprise après une coupure)
{ date -u +%FT%TZ; cat /proc/loadavg; } > tmp/chargement/d1-serie1.charge
node $D/route-lab.mjs --variantes $V --dom-different dormante,dormante-repos \
  --telechargement dormante-repos --passes 9 --chargements 31 --sortie tmp/chargement/d1-chargement.json
{ date -u +%FT%TZ; cat /proc/loadavg; } >> tmp/chargement/d1-serie1.charge
# série B2, seule (--reprise après une coupure)
{ date -u +%FT%TZ; cat /proc/loadavg; } > tmp/chargement/d1-serie2.charge
node $D/dormante/premiere-visite.mjs --repetitions 15 --sortie tmp/chargement/d1-visite.json
{ date -u +%FT%TZ; cat /proc/loadavg; } >> tmp/chargement/d1-serie2.charge
node $D/dormante/rapport-d1.mjs
```

Chaque série a été lancée une fois, sans coupure, après des essais de fonctionnement non comptés. Charge à une minute, début puis fin : 1,13 puis 1,39 (B1), 0,05 puis 0,36 (B2).

## Fichiers

- `dormante/ecouteur-repos.js.txt` : écouteur candidat ; `ecouteur.js.txt` reste celui de `C2`.
- `dormante/gestes.mjs`, `premiere-visite.mjs`, `rapport-d1.mjs`.
- `dormante/preparer.mjs`, `commun.mjs`, `controle.mjs`, `serveur.ts.txt` : étendus. `route-lab.mjs` : option `--telechargement`.
- `mesures/d1.json` : empreintes, charge, décision, gains, première visite, poids, gestes (chaînes longues coupées), les deux séries brutes.
