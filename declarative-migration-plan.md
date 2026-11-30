# Rendre le code Craft le plus déclaratif possible : constats, règles, agent

Date : 2026-11-28. Point de départ : la section « Effect UI » de la démo
(`apps/demo/src/app/examples/effect-ui/`, commit `b49083536`, 11 exemples).
Une copie vit dans `examples/effect-ui-declarative/` (route
`/effect-ui-declarative`, groupe de nav « Effect UI — declarative »). L'original
n'est pas touché. La copie est non commitée.

## 1. Ce que l'exercice a produit

Méthode : relire chaque exemple en cherchant (a) une étape intermédiaire que le
framework sait déjà dériver, (b) un état qui n'est qu'une réaction à un autre,
(c) une projection écrite à la main là où une primitive existe. Chaque
changement est vérifié (eslint `--max-warnings 0`, `tsc` app, route spec,
navigateur).

| Mesure (20 → copie) | Avant | Après |
|---|---|---|
| `craftComputed` | 20 | 15 |
| `craftMethod` | 7 | 6 |
| `state` déclarés | 20 | 19 |
| `asyncProcess` (posts) | 1 | 0 |
| lignes (hors style) | 3015 | 2950 |

Le gain en lignes est faible (~2 %) : **avec les règles actuelles, le code est
déjà près de son plancher**. Ce qui reste est de la cérémonie imposée par le
framework ou par une règle, pas du code superflu. Le vrai levier est donc dans
les règles et les primitives (sections 3 et 4), pas dans une réécriture à la
main.

### Recettes qui ont marché (à automatiser)

| # | Avant | Après | Où |
|---|---|---|---|
| R1 | `asyncProcess` + `afterRecomputation` + `craftSleep` pour debouncer | `streamSignal('term', toStream(search).pipe(debounce(300)))` ; la query lit `term.value` | posts |
| R2 | `craftComputed('x', … (yield* game()).points …)` par propriété | `insertStatePipe(insertDeepYieldable(), …)`, puis `game.points` direct | snake (4 → 2 computeds) |
| R3 | `craftComputed` qui ne fait que `value ?? []` | `defaultValue: NO_X` sur la query, `forNode(q.value)` | posts, people |
| R4 | état « nonce » (`attempt`) pour relancer une query | `reload()` de l'insertion (marche aussi depuis `idle` après `cancelLoading`) | uploads |
| R5 | historique mis à jour par la méthode de soumission | `afterRecomputation(searchParams, …)` : l'historique réagit à l'URL (le retour arrière compte) | people |
| R6 | un service qui lit l'input uniquement pour l'afficher (`$provided` + `craftExpose`) | lire `inputs.label` dans le gabarit ; le service ne garde que l'état | composition |
| R7 | `phaseOf.*` (constructeurs) pour éviter `as const` | `{ phase: 'Reading', name } satisfies Phase` | file-preview |
| R8 | `CraftRouterLink(function* () { return { to } })` + `href` | `CraftRouterLink({ to })` quand la cible est statique | auth, person |
| R9 | `nextId` stocké à côté de la liste | `Math.max(0, ...ids) + 1` dérivé | counters |

Perte assumée : en R1 le texte « Loading… » n'apparaît plus pendant la fenêtre
de debounce (seulement pendant le fetch). R9 réutilise l'id du dernier élément
supprimé.

Ce que l'utilisateur avait déjà repéré à la main (`todoR improve` dans
`counters.ts`) : le `nextCounterId` (R9) et la plomberie `$provided` d'une
ligne (voir F1).

## 2. Ce qui résiste : frictions et leur cause

| # | Friction | Preuve | Nature |
|---|---|---|---|
| F1 | Une ligne de liste qui agit sur la liste coûte : service + `$provided` + `craftExpose` + `craftMethod` + `withComponentProviders` (≈ 35 lignes ×3 : counters, cart, uploads). Lire l'input dans le handler est interdit (`no-imperative-template-action-chain`) | counters, cart-product, uploads | **API manquante** |
| F2 | Une `source$` exposée par un service n'apparaît pas dans le type de l'instance : il faut un service dédié `source$<void,'x$'>` consommé par `on$(Service, …)` | uploads-events.ts | typage |
| F3 | Un loader qui renvoie une union d'objets casse l'inférence (« No overload matches ») ; `as const` est interdit | file-preview | typage |
| F4 | `query.value` reste `T \| undefined` dans une insertion malgré `defaultValue` | people (`?? NO_PEOPLE`) | typage |
| F5 | `insertDeepYieldableValue()` ne couvre pas une valeur tableau : `forNode(q.value, item => item.role)` compile (`item.name` est `Function.name`) mais `role` n'existe pas | people | API / doc |
| F6 | `prefer-browser-boundaries` signale `window` pour `keydown`, mais `BrowserWindow` n'a pas d'écoute d'événements (« minimal, pas d'échappatoire ») | snake | frontière manquante |
| F7 | La doc de `craftEffect` montre un générateur sans `return () => …` ; en vrai le générateur est une fabrique qui **retourne** le corps | auth-login (erreur « fn is not a function ») | doc |
| F8 | Les feuilles de style sont globales : copier un exemple casse (`cssVars: prefix 'canvasBall' is already declared`) | copie | outillage |
| F9 | `style:` n'accepte que des `assign(...)` littéraux dans le gabarit ; une valeur dérivée doit être calculée côté service puis passée telle quelle | canvas-art | contrainte voulue, à documenter |
| F10 | Réagir à l'apparition d'une valeur pour naviguer n'a pas d'idiome : j'ai utilisé `asyncProcess` + `afterRecomputation` dont le loader navigue | auth-login | **idiome manquant** |

## 3. Règles

### 3.1 Déjà en place et utiles

`no-imperative-*` (4 règles), `no-event-only-craft-method`, `no-reused-primitive-method`,
`require-primitive-derived-property`, `prefer-insert-deep-yieldable`,
`prefer-craft-computed-for-*`, `no-ephemeral-template-form-state`,
`no-redundant-resource-command-relay`, `prefer-on-stream-reaction`,
`prefer-direct-reactive-text` (ces trois dernières sont en cours dans une autre
session, non commitées). Elles m'ont poussé vers la bonne forme à plusieurs
reprises ; aucune n'a eu de faux positif sur les exemples.

### 3.2 Désactivées pour tout le catalogue (`apps/demo/eslint.config.mjs`)

Le catalogue coupe quatre règles : `prefer-deep-yieldable-for-item`,
`no-craft-service-component-same-file`, `prefer-route-query-params-for-filter-state`,
`prefer-browser-boundaries`. **Les exemples ne sont donc pas jugés sur ce qui
compte le plus pour le « déclaratif »**. En les réactivant sur la copie :

- `prefer-deep-yieldable-for-item` : 2 signalements (index sur une constante,
  people sur un tableau de query). Le premier est un faux positif (pas de
  collection à exposer), le second dépend de F5.
- `no-craft-service-component-same-file` : 12 signalements, tous sur des
  services **fournis par le composant du même fichier** (`providers: [...]`).
  La règle justifie son existence par le chargement paresseux d'un service
  fourni *au niveau de la route* ; `max-craft-declarations-per-file` fait déjà
  l'exception « service fourni par ce composant ». **La règle doit faire la même
  exception.**
- `prefer-browser-boundaries` : 1 signalement (snake), cause F6.

### 3.3 Candidates (nouvelles)

| Id | Règle | Détection | Fix auto |
|---|---|---|---|
| C1 | `prefer-deep-yieldable-projection` | `craftComputed` dont le corps est `return (yield* X()).prop` (X = primitive du même service) | oui : `insertDeepYieldable()` + remplacement des lectures |
| C2 | `prefer-stream-debounce` | `asyncProcess` dont `method` est `afterRecomputation(...)` et dont le loader est `craftSleep(n)` puis `return` des params | non (réécriture en `streamSignal`) |
| C3 | `prefer-query-default-value` | `craftComputed` ou insertion qui ne fait que `(yield* q.value()) ?? CONST` | oui : `defaultValue` + suppression |
| C4 | `no-nonce-state-as-params` | `state` numérique dont la seule lecture est dans `params` d'une query/asyncProcess et dont la seule méthode est `+1` | non (→ `reload()`) |
| C5 | `no-write-chain-in-craft-method` | `craftMethod` qui enchaîne ≥ 2 écritures `yield* a.m()` / `yield* b.m()` dont l'une est dérivable de l'autre (historique ← URL) | non, avis seulement |
| C6 | `no-row-plumbing` | service avec `$provided` + `craftExpose` + `craftMethod` qui n'appelle qu'un service parent | non ; **disparaît si F1 est réglé côté API** |

C1 à C3 sont mécaniques (AST + type checker, même famille que
`prefer-direct-reactive-text`). C5 est une heuristique : mieux vaut qu'elle vive
dans l'agent. Prototype non fait : `libs/dev-tools/src/eslint-rules/index.cjs`
est modifié par l'autre session.

### 3.4 Baselines d'architecture

- Un compteur par app (`craftComputed`, `craftMethod`, `craftExpose`,
  `asyncProcess`, `state` par exemple) écrit dans un cliquet, comme le cliquet
  d'obligations existant : il ne peut que baisser. C'est la mesure de
  « concision » sans ambiguïté.
- Le check existant « resource params dépendent d'un `state` » a bien joué son
  rôle (il a signalé `attempt`).

## 4. Agent de migration « déclaratif »

À créer après validation de ce document. Proposition :

- **Mission** : prendre un fichier ou dossier Craft et le ramener à la forme la
  plus déclarative sans changer le comportement.
- **Entrée** : chemin(s) + « mode » (`propose` : liste des changements ;
  `apply` : applique et prouve).
- **Boucle** : 1) mesurer (compteurs de 3.4) ; 2) appliquer R1–R9 dans cet
  ordre, une recette par commit logique ; 3) après chaque recette : eslint
  `--max-warnings 0`, `tsc` (app + spec), spec ciblé, vérification navigateur
  du parcours de l'exemple ; 4) rejouer les règles désactivées du catalogue
  (3.2) en `warn` pour voir ce que le catalogue masque ; 5) rapport : mesures
  avant/après et recettes refusées avec la raison.
- **Garde-fous** : ne jamais ajouter de `eslint-disable` ni d'`as` ; ne jamais
  modifier un fichier hors du périmètre demandé (d'autres sessions travaillent
  dans le dépôt) ; si une recette change un comportement visible (R1, R9),
  le dire dans le rapport au lieu de l'appliquer en silence ; arrêt si une
  recette exige un changement d'API (F1, F5, F6, F10) : produire une demande
  de framework, pas un contournement.
- **Connaissance** : un skill `craft-ts-declarative-migration` contenant les
  recettes ci-dessus (avant/après vérifiés), la liste des pièges (F2, F3, F7,
  F8) et les commandes de vérification (`tsc -p tsconfig.app.json`, eslint
  depuis `apps/demo`, serveur vite direct car `nx` est cassé ici, architecture
  avec `NODE_OPTIONS=--max-old-space-size=12288`).

## 5. Décisions à prendre

1. **F1 en premier** : c'est le plus gros gisement (≈ 35 lignes ×3 exemples)
   et il vient de l'API, pas du code. Piste : lier automatiquement les inputs
   d'un composant aux `$provided` du même nom et autoriser une liaison
   `click: Row.remove` qui reçoit l'input.
2. Réactiver `no-craft-service-component-same-file` avec l'exception du
   service fourni par son composant, puis retirer `prefer-browser-boundaries`
   de la liste « off » une fois F6 réglé.
3. Écrire C1 à C3 (après la fusion de l'autre session sur les règles).
4. Créer le skill puis l'agent.

## 6. Itération 2 : guidée par des règles ESLint (2026-11-28)

Retours de la review (`// !`) pris en compte, copie supprimée puis refaite depuis
l'original (`examples/effect-ui`), cette fois **en suivant la liste produite par
des règles génériques** et non mon jugement. La première tentative est gardée
hors dépôt pour comparaison.

### 6.1 Cinq règles génériques (quatre ci-dessous + `prefer-insert-state-react-on-mutation`, voir 6.4) (nouvelles, `libs/dev-tools/src/eslint-rules/`)

Elles reconnaissent un **patron** par la façon dont une liaison a été obtenue
(`yield*`, paramètre d'insertion, entrée `$provided`), jamais par un nom de
méthode. Toutes en `warn` dans le preset recommandé ; spec :
`declarative-rules.spec.ts` (12 tests) ; les 130 specs de règles passent.

| Règle | Patron | Commentaire d'origine |
|---|---|---|
| `no-sequential-primitive-actions` | un générateur qui enchaîne ≥ 2 `yield* handle.action()` (ou une action d'insertion) dans le même bloc | « pas le droit d'appeler plusieurs méthodes » (file-preview), `nextCounterId.advance` (counters). `no-imperative-craft-method-actions` ne couvrait que des noms (`set`, `call`…) |
| `prefer-inject-at-point-of-use` | dépendance résolue en tête de factory, utilisée seulement dans des générateurs imbriqués | `const { session } = …` « ne sert à rien ici » (auth-settings) |
| `no-reexposed-craft-service-dependency` | `craftExpose(k, v)` où `v` vient d'une dépendance ou d'une entrée `$provided` | `craftExpose('searchParams', …)` « pas nécessaire » ; `name` (cart-product) |
| `no-untracked-input-read` | une entrée réactive lue une seule fois dans le corps de la factory (valeur figée) | « j'avais pas encore vu ce cas, légit ? » (cart-product) : légitime seulement si l'entrée ne change jamais ; sinon valeur périmée |

Sur le reste de la démo elles remontent ~35 signalements plausibles (ex.
`records.add` puis `todos.call` dans full-demo, `pg.addTodo.mutate` puis
`clearTitle` dans playground, `craftExpose('pagination', …)`).

Conflit trouvé et résolu : `no-craft-computed-side-effects` **impose** de
résoudre un service hors d'un `craftComputed`, donc `prefer-inject-at-point-of-use`
ignore les lectures dans un computed et dans un callback non générateur (qui ne
peut pas `yield*`).

### 6.2 Résultat, trois versions

| | Original (commit) | 1re tentative (à la main) | Refaite (règles) |
|---|---|---|---|
| `craftMethod` | 7 | 7 | 4 |
| `craftExpose` | 7 | 6 | 2 |
| `asyncProcess` | 3 | 2 | 1 |
| `state` | 20 | 19 | 15 |
| `craftComputed` | 20 | 15 | 15 |
| lignes | 3015 | 2974 | 2927 |
| signalements des 4 règles | 15 | non mesuré | 0 |

La 2e passe va plus loin parce que les règles ont désigné des cas que j'avais
rangés comme « manque d'API » (F1) : lire l'entrée **là où l'action en a
besoin** supprime le `craftExpose` et la lecture figée, et l'id dérivé (counters,
uploads) supprime un état et une méthode. Il reste de la cérémonie réelle
(service de ligne + `$provided` + `withComponentProviders`), mais plus petite.

### 6.3 Erreurs de la première passe, corrigées

- **R9 (id dérivé) n'avait pas été appliqué** à counters (un remplacement
  silencieux n'avait rien fait) alors que le tableau le disait.
- **Le bouton Cancel de file-preview ne marche pas** dans l'original commité ni
  dans la 1re copie : `cancelLoading()` d'une insertion d'`asyncProcess` ne
  stoppe rien (vérifié au navigateur : le résultat tardif apparaît). Sur une
  `query` il marche. La version refaite utilise une `query` à `method` : annuler
  = un nouvel appel sans fichier (le nouvel appel remplace la lecture en cours),
  donc plus de `chosenName`, de `wasCancelled`, ni de séquence. Les 5 phases
  (NoFile, Reading, Read, Cancelled, Failed) sont vérifiées. Perte : le nom du
  fichier n'est plus affiché pendant la lecture ni après annulation.
- Effect UI « State machine plus approprié ? » : étudié, **non retenu** : une
  seule primitive suffit et donne les mêmes phases ; une machine ajouterait
  des sources et des transitions sans nouvelle information.

### 6.4 Réponses aux autres commentaires

- **`insertReactOnMutation` pour un `state`** (auth-session) : **créé**.
  `insertStateReactOnMutation(mutation, { filter?, update })`
  (`libs/core/src/lib/insert-state-react-on-mutation.ts`, exporté, 2 tests) :
  le state dit ce qu'il devient quand la mutation se résout, avec le résultat,
  les params et l'état courant. C'est le jumeau de `insertReactOnQuery`
  (state ← query) et de `insertReactOnMutation` (query ← mutation). Utilisé
  dans `auth-session.ts` de la copie ; au navigateur, un mauvais mot de passe
  ne change rien (le `filter`), un bon crée la session. **Règle associée** :
  `prefer-insert-state-react-on-mutation` (warn) signale un
  `afterRecomputation(<mutation>.…, cb)` dont le callback écrit un state par
  les fonctions d'écriture de l'insertion ; elle signale l'original commité.
- **`craftExpose('emailField', loginForm.form.selectEmail())`** : le
  `CraftFieldDirective(form.selectEmail())` documenté est refusé par
  `require-yieldable-template-method`. Soit la règle exempte les arguments de
  `CraftFieldDirective`, soit l'API accepte un yieldable. En attendant le
  `craftExpose` reste. **Frottement F11.**
- **`EffectCartView.items.add(...)` direct** (cart-product) : refusé par
  `no-imported-state-actions` (« résoudre le propriétaire par `yield*` »). La
  forme `const { items } = yield* EffectCartView()` **dans la méthode** (point
  d'usage) est celle que les règles acceptent. Les deux règles se contredisent
  si on veut l'appel direct ; à trancher.
- `nextCounterId.advance` (« bizarre ») : l'id est dérivé (`Math.max(0, ...ids) + 1`).
  La règle `no-sequential-primitive-actions` le signale désormais.

### 6.5 Mesures sur le comportement

Vérifié au navigateur sur la copie refaite : counters, cart, uploads (annuler,
relancer, tout annuler), file-preview (5 phases), auth (garde, refus, connexion,
réglages, déconnexion), people (recherche, lien, historique). Lint 0 warning,
`tsc`, route spec 14/14.
