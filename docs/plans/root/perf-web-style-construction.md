# Feuilles de style : livrer les valeurs au lieu de les recalculer

Plan du 24 décembre 2026, lu sur `feat/perf-web` (`c4e357eb2`). Aucune mesure nouvelle : les chiffres viennent de `tmp/perf-lab/postes/final.txt`.

## 1. Conclusion

- **Faisable, sous réserve d'une mesure.** Le plugin évalue déjà toutes les feuilles dans Node et tient leurs exports. Il lui reste à les écrire dans le module livré au navigateur.
- **Sur `/counter`, 10 feuilles sur 14 sont traitables, et cela devrait suffire.** Les 4 autres ne sont chargées que parce que ces 10 les importent. Dans la variante `st`, elles ont disparu des fichiers chargés.
- **Risque principal : le registre reste vide pour les feuilles remplacées.** Le moteur de rendu y lit, pour chaque élément avec une classe, si l'indicateur d'attente se pose « par-dessus » ou « à la place ». Sans correction, `asyncSlot` change de comportement **sans erreur**. `/counter` ne le montre pas ; `/loading-lab` peut le montrer.
- **Peu d'effet sur l'application réelle** : elle n'a aucune feuille à elle (section 5).

**Ce que couvre le −19,0 %** (908 → 735 M, `/counter` seul) :

- `st` enchaîne deux remplacements : le module entier s'il est fait de données (35 feuilles), puis les appels `craftStyles` littéraux partout ailleurs, modules difficiles compris.
- Ce second passage n'apporte pas de gain direct sur `/counter` : aucun des modules difficiles n'y est encore chargé. Il peut toutefois avoir changé le découpage en fichiers.
- `st` laisse aussi le registre vide : son gain ignore le coût de la correction. **−19 % reste donc une borne haute**, à confirmer par `stv` et `stvd` (section 6).
- `loading-orders` n'est pas un cas à part : son préfixe est littéral. Seul `pluginStyle` le refuse, à cause de la propriété abrégée `row,`. Le module entier est bien remplacé.

## 2. La sortie visée

**Module simple, `badge.style.ts`.** Avant :

```ts
import { alignItems, bg, craftStyles, /* … */ } from '@craft-ts/style';
import { sansFont, theme, toneRules, toneVars, weight } from '../foundation/herbier.style.ts';
export const badgeUi = craftStyles('docBadge', { root: [display.inlineFlex, alignItems.center, /* … */ ...toneRules] });
```

Après, dans le navigateur seulement (chaîne abrégée ici) :

```js
export const badgeUi = {"root":"display-inline-flex-2ijtqw align-items-center-isc6vs gap-0-5rem-zi7qsq …"};
```

Plus aucun import : ni le moteur, ni `herbier.style.ts`.

**Module difficile, `ai-overlay.style.ts`.** Avant et après, il est identique, car ses variables portent une fonction :

```ts
export const craftAiLauncherPosition = { right: ai['launcher-right'], bottom: ai['launcher-bottom'] } as const;
// à l'exécution : { right: { css: 'var(--craft-ai-launcher-right)', declaration: {…}, or: [Function] }, … }
```

C'est `demo-shell.style.ts`, son importateur sur `/counter`, qui change :

```js
// avant : import { craftAiLauncherPosition } … ; craftGlobalStyles('demo', { root: [set(craftAiLauncherPosition.right, space(8)), …] })
export const demoShell = {"…":"…"};   // les règles globales sont déjà dans le CSS
```

Reconstruire `or` avec une petite fonction rendrait ces modules traitables. **Pas en v1** : inutile pour `/counter` et `/herbier`.

## 3. La règle : tout le module, ou rien

Un module est remplacé si **toutes** ces conditions sont vraies. Sinon il part tel quel et se calcule dans le navigateur.

| Sujet                                           | Règle                                                                                                                                                                      |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Où                                              | Construction de production, côté navigateur. Développement, vitest et rendu serveur : jamais.                                                                              |
| Exports                                         | Chaînes, booléens, `null`, nombres finis (sauf −0), tableaux et objets simples.                                                                                            |
| Exports fonctions                               | Refus.                                                                                                                                                                     |
| Variables CSS (`cssVars`)                       | Refus si exportées, à cause de `or`. Acceptées si elles restent internes.                                                                                                  |
| Préfixe calculé, propriété abrégée, 3ᵉ argument | Acceptés : on lit la valeur évaluée, pas la syntaxe.                                                                                                                       |
| Non sérialisable                                | Refus : `undefined`, `NaN`, symbole, accesseur, propriété cachée, objet gelé, cycle, prototype particulier, clé `__proto__`.                                               |
| Identité des objets                             | Refus si un même objet est atteint par deux exports ou par deux modules : le JSON en ferait deux copies.                                                                   |
| Imports entre feuilles                          | Un module accepté n'importe plus rien. Un module refusé garde ses imports, y compris vers un module accepté.                                                               |
| Autres imports                                  | Refus hors de `@craft-ts/style`, des entrées `*/style` et d'autres feuilles.                                                                                               |
| Effets au chargement                            | Seul l'enregistrement dans `@craft-ts/style` est permis.                                                                                                                   |
| Environnement                                   | Refus de `window`, `document`, `globalThis`, `process`, `Date`, `Math.random`, `import.meta.env` et de l'`await` de premier niveau, y compris dans les feuilles importées. |

- L'environnement se contrôle sur l'arbre syntaxique, avec `parseSync` de Vite (pas de dépendance ajoutée). Tout le reste se contrôle sur les valeurs.
- Un module refusé **pour ses exports seulement** est marqué sans effet de bord. Sinon les `.style.js` de `@craft-ts/ui` publié resteraient chargés : son `package.json` les déclare avec effets.
- Un module refusé pour effet ou environnement garde son marquage d'origine.
- L'évaluation complète dans Node ne change pas : même CSS, même ordre, mêmes contrôles.

Sur les 48 feuilles que la démo évalue : **36 acceptées, 12 refusées**, toutes à cause de fonctions.

## 4. Ce que chargent les deux routes

Total : `/counter` 14 feuilles (**10 oui, 4 non**), `/herbier` 20 (**16 oui, 4 non**). Aujourd'hui, chacune charge le moteur.

| Module                                                        | Routes     | Traitable | Raison                               | Garde le moteur après ? |
| ------------------------------------------------------------- | ---------- | --------- | ------------------------------------ | ----------------------- |
| badge, button, icon, switch, menu (`ui`)                      | les deux   | oui       | données                              | non                     |
| demo-shell, example, demo-typecheck-indicator, seasons (démo) | les deux   | oui       | données                              | non                     |
| craft-defaults (`component`)                                  | les deux   | oui       | données                              | non                     |
| callout, code, field, tabs, toast (`ui`)                      | `/herbier` | oui       | données                              | non                     |
| herbier-gallery (démo)                                        | `/herbier` | oui       | données                              | non                     |
| ai-overlay (`ai`)                                             | les deux   | **non**   | variables CSS exportées              | plus chargé             |
| herbier (`ui`)                                                | les deux   | **non**   | `theme`, `toneVars`, `arrivingAfter` | plus chargé             |
| art (démo)                                                    | les deux   | **non**   | 5 fonctions                          | plus chargé             |
| seasons.art (démo)                                            | les deux   | **non**   | 3 fonctions                          | plus chargé             |

« Plus chargé » est constaté dans `st` pour `/counter`. Pour `/herbier`, c'est déduit des imports, à mesurer.

**Taille en jeu sur `/counter`, code non minifié** : feuilles 216 k caractères (dont seasons.art 112 k), moteur 106 k.

**Ce qui retient encore le moteur hors des feuilles :**

| Qui                                                                                               | Pourquoi                                                                                                      | Détachement le plus simple                                                                   |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Moteur de rendu, `element-rendered-node.ts:492`                                                   | `ɵasyncSlotPlacementOfClass` lit les règles enregistrées ; il retient `styles.ts` (environ 10 k non minifiés) | Sortir le registre et ce lecteur dans un petit fichier, avec une table remplie par le plugin |
| Outils IA, `debug-session-hover.ts` et `debug-session-replay.ts`                                  | `ɵcraftStyleClassesForSelfState`, `CRAFT_REPLAY_STATE_ATTRIBUTES`                                             | Même méthode, table dans un fichier séparé                                                   |
| Composants qui appellent `assign` ou `unit` (overlays IA, pixel, canvas, jauge, view-transitions) | `assign` partage son fichier avec le registre des variables                                                   | Mettre `assign` dans son propre fichier, réexporté                                           |
| Mêmes composants, quand ils importent un module difficile                                         | variables CSS exportées                                                                                       | Aucun en v1 : le calcul reste, sur ces routes seulement                                      |

Les noms publics et leurs points d'import ne changent pas.

## 5. L'application réelle

Une application réelle, retrouvée par les 54 fichiers cités dans la couverture (54 sur 54 présents). Lecture statique, rien d'exécuté ni écrit.

| Comptage                                                 | Total                                       |
| -------------------------------------------------------- | ------------------------------------------- |
| Feuilles `*.style.ts` propres, et appels à `craftStyles` | **0**                                       |
| Feuilles reçues du framework                             | 1 (`craft-defaults`, 2 exports) : traitable |
| Refus                                                    | 0                                           |

- Ses styles viennent de SCSS et de Tailwind. Le chantier lui apporterait au mieux le retrait de cette feuille et de la part du moteur qu'elle retient.
- **Elle n'installe pas `craftStyle()` dans sa configuration Vite** : en l'état, elle ne gagnerait rien.

## 6. La mesure à faire avant de coder

Dans `postes.mjs` et `demo-cpu.mjs` :

- **`stv`** : `pluginStyleTotal` seul, sans second passage `pluginStyle`, avec la règle stricte de la section 3. Modules difficiles intacts. La console liste les remplacés et les laissés.
- **`stvd`** : `stv`, plus le registre et `assign` séparés et la table des emplacements remplie. **C'est la variante réellement livrable, donc celle qui décide.**
- Relever `poids` avant la navigation vers `/state-machine` : aujourd'hui, la liste mélange deux routes.

```sh
R=tmp/perf-lab/roots/w1-e1
NODE_ENV=production DEMO_ROUNDS=5 IMAGE=1 ROUTES=/counter,/herbier DEMO_OUTPUT=tmp/perf-lab/style-v \
DEMO="ref=$R,aa=$R,st=$R+st,stv=$R+stv,stvd=$R+stvd" node tmp/perf-lab/demo-cpu.mjs
```

Machine au repos, publication terminée. Contrôles :

1. `aa` à ±1 % de `ref` sur les deux routes. Sinon, la série est à refaire.
2. Fichier CSS identique octet pour octet entre toutes les variantes.
3. DOM « ok » et image identique sur les deux routes, aucune erreur en console. `IMAGE` ne photographie que la première route : l'étendre à toutes.
4. `/loading-lab` : même DOM et même image **pendant l'attente**, pour `ref` et `stvd`. `stv` doit y différer, sinon le contrôle ne prouve rien.
5. Recherche dans les fichiers chargés : `craft-ai`, `herbierDisplay`, « sharing a prefix » absents.

**Décision : `stvd` à −10 % ou mieux sur `/counter`, sinon on ne construit pas.** `/herbier` est rapporté, sans seuil, mais ne doit pas reculer.

## 7. Découpage pour Sonnet

### Étape 0 : mesurer

Fichiers : `tmp/perf-lab/` seulement. **Arrêt** si le seuil ou un contrôle échoue.

### Étape 1 : détacher les lecteurs, sans remplacer de feuille

- `libs/style/src/lib/` : `atom-registry.ts` (la `Map` et les deux lecteurs), `prebuilt-async-slots.ts` et `prebuilt-self-states.ts` (tables vides), `assign.ts`. `styles.ts`, `css-vars.ts` et `index.ts` réexportent.
- Chaque lecteur consulte la table **et** le registre : une feuille refusée continue de marcher.
- Tests : table seule, registre seul, les deux ; « over » gagne toujours sur « replace ».
- Contrôle : specs de `style`, `component` et `ai` vertes, exports publics identiques. **Arrêt** si un export public doit bouger.

### Étape 2 : remplacer les modules

- `libs/style/src/plugin/prebuild.ts` : la règle de la section 3, sous forme de fonction pure qui rend `{ code }` ou `{ refus }`.
- `libs/style/src/plugin/vite.ts` : `evaluateStyleModules` rend aussi les valeurs par fichier ; `load` sert les modules et remplit les deux tables, en construction de production côté navigateur.
- Tests : un cas par ligne du tableau ; construction réelle d'une feuille simple, d'une difficile et d'une qui importe l'autre ; CSS identique avec et sans remplacement ; serveur et développement inchangés ; faux paquet publié en `.style.js` ; un contrôle en échec arrête toujours la construction.
- **Arrêt** si le CSS change d'un octet.

### Étape 3 : vérifier en vrai

- Refaire la mesure avec le vrai plugin, ajouter un test navigateur de `/loading-lab` construit, vérifier l'hydratation de `apps/demo-ssr`, documenter les refus.
- **Arrêt et retrait** si `/counter` est sous −10 %.

## 8. Ce qui est sûr et ce qui ne l'est pas

### Vérifié (code ou fichiers déjà construits)

- Le contenu de `st` et l'absence des 4 modules difficiles sur `/counter` dans cette variante.
- Les listes par route, relues dans les fichiers construits ; `craft-defaults` a été ajouté à la main, car la sonde l'avait manqué.
- 36 acceptées et 12 refusées, sur les valeurs réelles ; aucun objet partagé parmi les 36.
- CSS identique entre `ref`, `st` et `stlib`.
- Les lecteurs du registre hors des feuilles, et les comptages de l'application réelle.

### Estimé

- Le seuil de −10 % devrait être tenu sur `/counter`.
- Les modules difficiles disparaissent aussi de `/herbier`.
- La table des emplacements est petite et coûte peu.

### Non vérifié

- Tout gain de `stv` et `stvd`, et tout gain sur `/herbier`.
- Le découpage en fichiers quand les modules difficiles restent intacts.
- Une feuille oubliée par la sonde, comme `craft-defaults` : l'étape 0 doit relire la liste.
- L'absence de code comparant des objets de style par identité (recherche partielle).
- `@craft-ts/ui` publié, l'hydratation, et un plugin tiers qui transforme aussi les feuilles.

## 9. Décisions finales avant le code (24 décembre 2026)

**Étape 0 réussie** : `stvd` −18,8 % sur `/counter`, −14,4 % sur `/herbier` (journal `perf-web-decisions.md`). Cette section **remplace** les sections 3 et 7 là où elles diffèrent.

### 9.1 Quand on remplace

Toutes ces conditions, sinon chemin actuel :

- `command === 'build'` **et** `config.isProduction` ;
- environnement client (`this.environment.config.consumer`, repli sur `options.ssr`). Rendu serveur : jamais ;
- pas de `build.watch` : un module remplacé perd ses imports, donc sa surveillance ;
- identifiant **sans requête** : `?raw`, `?url` et les autres ne sont pas touchés ;
- chemin réel (`realpathSync`) présent parmi les feuilles évaluées ;
- option `prebuild` différente de `false`.

### 9.2 L'option et le compte rendu

`prebuild?: boolean | { readonly report?: boolean }`, vrai par défaut.

- Toujours : une ligne de bilan en fin de construction, « N feuilles remplacées, M gardées ».
- `report: true` : liste des remplacées, et des gardées avec leur raison.
- **Une feuille dont l'évaluation échoue arrête la construction, comme aujourd'hui**, avec son erreur : sans évaluation, il n'y a pas de CSS pour elle. Le repli concerne les feuilles évaluées mais non traitables.
- Un export refusé refuse le module entier.

### 9.3 Ce qui est exécuté, et ce qui est refusé

Rien de plus qu'aujourd'hui n'est exécuté dans Node : la même évaluation unique rend aussi les exports. Ce qui change : la valeur calculée là est livrée. D'où un contrôle de la source, **par liste d'autorisés** et non par liste d'interdits, avec `parseSync` de Vite :

- un identifiant libre (ni déclaré ni importé dans le module) doit être dans : `undefined`, `NaN`, `Infinity`, `Object`, `Array`, `String`, `Number`, `Boolean`, `JSON`, `Math`, `Set`, `Map`, `parseInt`, `parseFloat`, `isNaN`, `isFinite`, `encodeURIComponent` (fonction pure, utilisée par les images SVG de 29 feuilles de la démo). Tout autre est refusé : `Date`, `performance`, `crypto`, `navigator`, `matchMedia`, `process`, constantes de `define`, etc. ;
- `Math` : seulement `Math.nom` écrit en clair, et jamais `random` ;
- refus de `import.meta`, `import()`, `await` hors fonction, `toLocale*`, `localeCompare`, `Function`, `constructor` ;
- imports de valeurs permis : `@craft-ts/style`, une autre feuille, une entrée `*/style`. Chaque module atteint passe le même contrôle ; on s'arrête à `@craft-ts/style`, dont on ne peut prendre ni `*`, ni ce qui lit ou vide le registre (`registered*`, `reset*`, `classKeyOf`, `ɵ*`). Import non résolu : refus avec raison ;
- les imports et annotations de types sont ignorés ;
- une feuille qui modifie un objet exporté par une autre est détectée : contenu relevé à la fin de chaque module, comparé après l'évaluation. Le module modifié et tout ce qui l'atteint restent tels quels. Moteur modifié : rien n'est remplacé ;
- limite connue : un état caché, non exporté, modifié par une fonction importée (`add('x')`) n'est pas vu. Remède : `prebuild: false`.

### 9.4 Les tables

- `prebuilt-async-slots` et `prebuilt-self-states` : fichiers séparés, vides dans le paquet, remplis à la construction. Les lecteurs consultent la table **et** le registre ; `over` gagne toujours.
- Le plugin les reconnaît par leur nom **et** par le `package.json` le plus proche, nommé `@craft-ts/style`. Une comparaison au seul chemin du plugin raterait sans bruit une seconde copie du paquet.
- Les tables sont calculées sur tout le registre évalué, avec **la même fonction** que le lecteur à l'exécution, pas une copie de sa règle.
- `resetStyleRegistry` n'efface pas les tables, mais ses caches doivent rester justes.

### 9.5 Étapes, fichiers, tests

**A. Détacher, sans remplacer.** Fichiers : `libs/style/src/lib/{atom-registry,prebuilt-async-slots,prebuilt-self-states,assign}.ts` nouveaux ; `styles.ts`, `css-vars.ts`, `index.ts` réexportent. Tests : table seule, registre seul, les deux, `over` prioritaire, états `hover`/`focus`/`active`, cache après ajout et après remise à zéro. Exports publics de `index.ts` identiques. Un commit.

**B. Règle pure.** `libs/style/src/plugin/prebuild.ts` : `{ code }` ou `{ refus: raisons }`, sans Vite ni disque pour la partie valeurs. Un test par ligne de la section 3 et de 9.3, dont heure, environnement, navigateur, hasard, langue. Un commit.

**C. Plugin.** `vite.ts` : `evaluateStyleModules` rend aussi les exports par fichier ; `load` sert les modules et les tables ; option et bilan. Tests par de vraies petites constructions Vite :

- feuille simple, feuille difficile, chacune important l'autre ;
- **toute classe d'emplacement portée par une feuille remplacée est dans la table** : le test échoue si la table est vidée ou incomplète ;
- CSS identique avec et sans `prebuild` ;
- serveur, développement, `watch`, `?raw`, mode hors production : inchangés ;
- faux paquet publié en `.style.js` ; seconde copie de `@craft-ts/style` ;
- contrôle en échec et feuille en erreur : construction arrêtée avec le message.
  Un commit.

**D. Démo, contrôles réels, documentation.**

- Test sur la démo : deux constructions, `prebuild` vrai et faux, CSS identique à l'octet ; feuilles remplacées et refusées comparées à une liste attendue de noms refusés.
- Test navigateur de `/loading-lab` construit, attente de l'estimation ramenée de 850 à 500 ms dans la réponse servie. **Contrôle négatif** : la table vidée doit faire échouer le test.
- `apps/demo-ssr` : hydratation sans écart.
- Projet créé par la CLI avec les paquets locaux (`tools/test-generated-starters.mjs`), construit : feuilles remplacées, page affichée.
- Documentation : option dans `apps/docs/guide/style/setup.md` (« seven options » devient « eight »), ce qui est refusé et pourquoi, comment désactiver.
  Un commit.

**E. Mesure, par le coordinateur.** Vraie sortie contre `prebuild: false`, témoin A/A, 5 passes, mêmes critères : au moins −10 % sur `/counter`, pas plus de +2 % sur `/herbier`. Écart de plus de 3 points avec −18,8 % : expliqué. Critère raté : retrait.

### 9.6 Arrêts

S'arrêter et le dire, sans contourner, si : un export public doit bouger, le CSS change d'un octet, un contrôle existant doit être affaibli, ou le budget de types augmente.

### 9.7 Ajouts du chef (à reporter dans la copie du dépôt au début de l'étape B)

- C : quand l'évaluation d'une feuille échoue, le message d'erreur **nomme la feuille fautive** (test à l'appui, y compris si l'erreur vient d'une feuille importée).
- B : un test prouve que la liste d'autorisés s'applique aussi aux modules importés, directement et à deux niveaux.
- Étapes A à D enchaînées sans accord intermédiaire ; retour au chef à la fin de D, ou plus tôt si un critère tombe.
