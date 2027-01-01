# FRICTION — ce qui manque à CraftTS, révélé par les cas limites

Même principe que le `FRICTION.md` de sigil : on note ce qui manque, le contournement local, et le changement de framework qui supprimerait le contournement. Chaque écart est prouvé par un test `it.fails` / `it.todo` (cf. [CATALOG.md](./CATALOG.md)) ; quand le framework est corrigé, le test passe en `it` et l’entrée migre dans « Corrigés ». Il ne reste qu’un `it.fails` (REACT-29, F-01).

## Manques

Ce qui n’est corrigé par aucun lot (voir « Propositions » pour chaque entrée).

| Id   | Manque                                                                                                                                                                        | Test(s)                         | Contournement local                                                     | Changement de framework                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| F-01 | Le noyau n’a pas d’arbre d’ownership : un `craftWatch` créé dans un autre n’est pas détruit au rejeu du parent (fuite d’effets). **Choix volontaire, proposition ci-dessous** | REACT-29 (`it.fails`), REACT-41 | Garder le handle `{destroy}` et le détruire à la main dans le nettoyage | Option d’opt-in `owner: 'active'` sur `craftWatch` (voir « Propositions ») |
| F-14 | Un seul ordre d’exécution des effets : pas de phases `pre` / `post` / `sync`. **Nouvelle API, proposition ci-dessous**                                                        | REACT-40 (sans test)            | Ordonner par création                                                   | Option `flush` sur `craftWatch` (voir « Propositions »)                    |
| F-22 | Pas de requête infinie / pagination cumulée                                                                                                                                   | ASYNC-17 (sans test)            | Cumuler dans un `state`                                                 | Primitive `infiniteQuery`                                                  |

## Corrigés

| Id   | Écart                                                                                                                                                                                                                                                                 | Correctif                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Test(s)                                                                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| F-02 | Un `batch` qui ré-écrit la valeur d’origine republiait                                                                                                                                                                                                                | [`craft-signal.ts`](../../libs/core/src/lib/host/craft-signal.ts) (`publishBox`, `restoreUnchangedBatchWrites`) — change `jj:wkutorrl`                                                                                                                                                                                                                                                                                                                                      | REACT-17 ; `craft-batch.spec.ts`                                                                                                   |
| F-03 | Un watcher qui lance interrompait le flush (les suivants dormaient)                                                                                                                                                                                                   | [`craft-signal.ts`](../../libs/core/src/lib/host/craft-signal.ts) (`craftWatch` isole chaque corps, `raiseWatcherFailures` relance après la publication) — `jj:wkutorrl`                                                                                                                                                                                                                                                                                                    | REACT-28 ; `craft-signal.spec.ts`, `craft-batch.spec.ts`                                                                           |
| F-04 | Un effet dont la première exécution lance restait abonné sans handle                                                                                                                                                                                                  | idem : la première exécution en échec détruit le watcher et relance l’erreur — `jj:wkutorrl`                                                                                                                                                                                                                                                                                                                                                                                | REACT-30 ; `craft-signal.spec.ts`                                                                                                  |
| F-06 | Valeur réécrite en pleine composition IME                                                                                                                                                                                                                             | [`element-attributes.ts`](../../libs/component/src/lib/render/interpreter/element-attributes.ts) (`AttributeBinding` suspend l’écriture entre `compositionstart` et `compositionend`, puis réécrit l’état) — `jj:zuwlyntz`                                                                                                                                                                                                                                                  | INPUT-05 ; `controlled-inputs.spec.ts`                                                                                             |
| F-07 | Pas de resynchronisation de `value` / `checked` quand l’état ne change pas                                                                                                                                                                                            | [`element-rendered-node.ts`](../../libs/component/src/lib/render/interpreter/element-rendered-node.ts) (`resyncControlledProperties` après `input` / `change`) — `jj:zuwlyntz`                                                                                                                                                                                                                                                                                              | INPUT-04, INPUT-06 ; `controlled-inputs.spec.ts`                                                                                   |
| F-08 | `<select value>` posé avant les `<option>` rendues après coup                                                                                                                                                                                                         | [`craft-dom.ts`](../../libs/core/src/lib/host/craft-dom.ts) (l’adaptateur navigateur mémorise la valeur du `select` et la réapplique à l’arrivée d’une option qui correspond) — `jj:zuwlyntz`                                                                                                                                                                                                                                                                               | INPUT-08 ; `craft-dom.spec.ts`                                                                                                     |
| F-09 | Handlers DOM non groupés : deux écritures = deux rendus                                                                                                                                                                                                               | [`element-rendered-node.ts`](../../libs/component/src/lib/render/interpreter/element-rendered-node.ts) (chaque handler s’exécute dans `ɵcraftBatch`) — `jj:zuwlyntz`                                                                                                                                                                                                                                                                                                        | EVENT-07 ; `controlled-inputs.spec.ts`                                                                                             |
| F-10 | Pas de `staleTime` / `gcTime` en mémoire (A → B → A : voir « Faux écarts »)                                                                                                                                                                                           | `insertQueryCache({ staleTime, gcTime })`                                                                                                                                                                                                                                                                                                                                                                                                                                   | ASYNC-14, ASYNC-18 ; `insert-query-cache.spec.ts`                                                                                  |
| F-11 | Aucun blocage de navigation (équivalent de `useBlocker` / `beforeunload`)                                                                                                                                                                                             | `router.block({ when: () => dirty() })` (service `CraftRouter`) retient liens, `navigate`, Back/Forward et, par défaut, la fermeture d’onglet (`beforeunload`) ; le handle expose `status()`, `next()`, `proceed()`, `reset()` et se libère avec le composant. Back/Forward : le mouvement du navigateur est annulé en remettant l’entrée courante (`history.intercept`) ; `proceed()` fait de nouveau le déplacement ; s’il ne le peut pas, navigue vers l’adresse retenue | BLOCK-01, `craft-navigation-blocker.spec.ts`                                                                                       |
| F-12 | Pas de restauration de scroll (fenêtre ni élément)                                                                                                                                                                                                                    | Fonctionnalité de routeur `provideCraftRouter(routes, withScrollRestoration())` : positions mémorisées par URL (fenêtre + éléments `data-scroll-restoration-id`), rendues au Back/Forward une fois la route activée ; une nouvelle navigation vers un autre chemin remonte en haut (ou vers la cible du `#hash`), un simple changement de search conserve le scroll. Mémoire seulement (pas de `sessionStorage`)                                                            | SCROLL-01, `craft-scroll-restoration.spec.ts`                                                                                      |
| F-13 | Pas de préchargement à l’intention (`preload="intent"`)                                                                                                                                                                                                               | Option du lien : `CraftRouterLink({ to, preload: 'intent' \| 'render', preloadDelay })` → `router.preload(url)` démarre les chaînes guard + holdUntil de la branche visée ; la navigation qui suit reprend ce qui est chargé mais relance les étapes (une fois, pour la même URL, 30 s max)                                                                                                                                                                                 | PRELOAD-01, `craft-router-preload.spec.ts`                                                                                         |
| F-15 | Les `resolve` (devenus `holdUntil`) d’un parent puis de son enfant s’exécutaient en cascade : l’outlet enfant n’existe qu’une fois le parent affiché                                                                                                                  | Dès que les guards du parent passent, l’outlet démarre les chaînes (guard + holdUntil) des descendants qui ont un `holdUntil` ; l’outlet enfant adopte leur résultat (rejoué s’il a échoué, p. ex. providers du composant parent absents). Opt-out déclaratif : `resolveAfterParent: true` sur la route enfant. Aucune dépendance explicite parent→enfant n’existait dans l’API (le `holdUntil` ne reçoit que `(route, state)`) : l’opt-out la rend explicite               | `libs/component/src/lib/craft-router-outlet-nested-hold-until.spec.ts`, LOAD-03                                                    |
| F-16 | Un second `submit()` pendant l’envoi lançait une seconde mutation                                                                                                                                                                                                     | `insertFormSubmit(mutation, { concurrency: 'exhaust' \| 'switch' })`, `'exhaust'` par défaut                                                                                                                                                                                                                                                                                                                                                                                | FORM-03 ; `insert-form-submit.spec.ts`                                                                                             |
| F-18 | Le handler d’exception de route ne recevait pas l’URL visée                                                                                                                                                                                                           | `attemptedUrl` dans le contexte du handler                                                                                                                                                                                                                                                                                                                                                                                                                                  | KS-07, `craft-guard-runtime.spec.ts`                                                                                               |
| F-19 | Un `resolve: craftResolve(function*(){…})` écrit en ligne dans `craftRoute` effondrait l’inférence de `Def` (`pendingComponent` rejeté comme propriété inconnue)                                                                                                      | Obsolète : `resolve` et `craftResolve` (et son `NoInfer<CraftResolveResultFn<Fn>>`) sont supprimés. Le `holdUntil` écrit en ligne n’effondre pas l’inférence de `Def` sans aucun contournement                                                                                                                                                                                                                                                                              | `craft-hold-until.spec.ts` (« keeps the route definition inferred when written inline »), port kitchen-sink (`holdUntil` en ligne) |
| F-20 | Pas de `refetchInterval`                                                                                                                                                                                                                                              | `insertReloadInterval(ms)`                                                                                                                                                                                                                                                                                                                                                                                                                                                  | ASYNC-15 ; `insert-reload-interval.spec.ts`                                                                                        |
| F-24 | Pas de middleware de recherche (conserver/retirer des paramètres d’URL)                                                                                                                                                                                               | Champs de route déclaratifs : `retainSearchParams: ['theme']` (ou `true`) reprend l’URL courante pour les liens/`navigate`/`createUrlTree` visant la route ; `stripSearchParams: ['debug']` ou `{ page: 1 }` (retire si égal au défaut). Cumulés des parents vers l’enfant ; ordre fixe retain puis strip                                                                                                                                                                   | ROUTE-06, `craft-router-search-middleware.spec.ts`                                                                                 |
| F-25 | Un enfant écrit en ligne (`children: [craftRoute('c', { holdUntil, canActivate })]`) compilait sans erreur et perdait en silence guard, `holdUntil`, `pathParams`, composants d’attente/d’erreur, `handleExceptions`, middleware de recherche et `resolveAfterParent` | Refusé au typage (`ERROR_inline_route_children_are_not_compiled`, qui dit d’écrire `children: childRoutes.toRoutes()`) et à la compilation des routes (`Route "p" declares the child route "c" inline…`). Un niveau de route est une collection : c’est elle que `require-cascade-route-di-check` et `require-child-route-mount-check` vérifient                                                                                                                            | `libs/core/src/lib/craft-routes.spec.ts` (« a child route declared inline »), LOAD-03                                              |
| F-21 | Pas de rechargement à la reconnexion ni au retour de visibilité                                                                                                                                                                                                       | `insertReloadOnReconnect` et `insertReloadOnVisible` (`libs/core/src/lib/insert-reload-on.ts`)                                                                                                                                                                                                                                                                                                                                                                              | ASYNC-16 ; `insert-reload-on.spec.ts`                                                                                              |
| F-23 | Une mutation lancée hors ligne n’attendait pas le réseau                                                                                                                                                                                                              | `insertDeferWhenOffline()` : l’intention attend en mémoire et part à la reconnexion ; elle ne survit pas au rechargement de la page                                                                                                                                                                                                                                                                                                                                         | ASYNC-19 ; `insert-defer-when-offline.spec.ts`                                                                                     |

Notes : l’ancien test de `craft-batch.spec.ts` affirmait que les effets en file derrière un effet qui lance « attendent l’écriture suivante » ; c’était une limite constatée, pas un choix, et il affirme maintenant l’inverse. Les handlers DOM sont groupés sur leur partie synchrone seulement (une écriture après un `await` publie seule). Un champ `value` / `checked` lié est désormais _contrôlé_ : un handler qui n’écrit pas l’état ne peut plus laisser le DOM diverger (sémantique React).

### API avant / après

```ts
// F-10 — avant : une seule entrée ; après : une entrée par clé (déjà le cas avec `identifier`) + politique mémoire
query('user', { params: () => id(), loader });
query(
  'user',
  { params: () => id(), identifier: (p) => p, loader },
  insertQueryCache({ staleTime: 60_000, gcTime: 5 * 60_000 }),
); // A → B → A = 2 appels dans la fenêtre staleTime ; au-delà, A est affiché puis rechargé (SWR)

// F-16 — avant : `if (!form.submitting()) form.submit()` dans chaque appelant
insertFormSubmit(updateUser);                            // après : exhaust par défaut (un submit() en cours d’envoi est ignoré)
insertFormSubmit(updateUser, { concurrency: 'switch' }); // l’ancien comportement : relance la mutation

// F-20
query('todos', { params: () => 'all', loader }, insertReloadInterval(30_000));

// F-18 — avant : mémoriser l’URL visée dans un service ; après
craftExceptionHandler(function* ({ attemptedUrl, redirectUrl }) {
  return redirectUrl('/login?redirect=' + encodeURIComponent(attemptedUrl));
});

// F-11
const blocker = router.block({ when: () => dirty() }); // blocker.status(), .next(), .proceed(), .reset()

// F-12
provideCraftRouter(routes, withScrollRestoration());

// F-13
CraftRouterLink({ to: '/users', preload: 'intent' }); // ou 'render', avec preloadDelay

// F-15 — opt-out si l’enfant dépend du parent
craftRoute('child', { resolve, resolveAfterParent: true });

// F-24
craftRoute('list', { retainSearchParams: ['theme'], stripSearchParams: { page: 1 } });
```

## Faux écarts

- **F-05** — « création de liste non linéaire » : écart non réel côté CraftTS. Le profil CPU de 8 000 lignes met ≈ 90 % du temps dans jsdom (`SymbolTree.index`, `Node-impl._insert` : `insertBefore` avec une ancre y coûte O(rang de l’ancre) ; micro-benchmark jsdom pur : 4× plus de nœuds → ×13 de temps) et ≈ 3 % dans le moteur de rendu. Le nombre d’insertions DOM est linéaire (4 par ligne). Aucun changement de framework ; LIST-07 mesure désormais le nombre d’insertions (déterministe) au lieu d’un chronomètre — `jj:zuwlyntz`.
- **F-10 (partie A → B → A)** : une `query` avec `identifier` garde une entrée par clé en mémoire ; ASYNC-14 était mal écrit (query sans `identifier`, donc un seul slot). La persistance (`insertQueryCache(craftUnique(...))`) n’est pas nécessaire en mémoire. Seuls `staleTime` / `gcTime` manquaient (voir « Corrigés »).

## Choix assumés (volontaires, ne pas « corriger »)

- **F-17 — valeur littérale pour un input de composant : acceptée pour les primitives** (TYPE-08 ✅). Un `Input<T>` se donne comme lecteur, ou comme valeur nue quand `T` est une primitive (`Greeting({ name: 'Ada' })`). Objets, listes et fonctions restent des lecteurs. Une valeur lue une seule fois dans la fabrique d’un composant est signalée par `craft-ts/no-early-read-in-component-inputs`.
- **`ifNode` exige un générateur, pas `() => boolean`.** La condition est lue par le moteur réactif, qui ne suit que les lectures faites par `yield*` : une fonction ordinaire ne déclarerait aucune dépendance et la branche ne se mettrait jamais à jour (cf. `apps/docs/guide/components/fine-grained-reactivity.md`, surcharge nommée `ifNode('nom', () => lecteur(), …)`). Écrire `ifNode('shown', function* () { return shown(); }, …)` ou passer directement un lecteur nommé.
- **Noms d’inputs réservés (`id`, `title`, `class`, `slot`, `data-*`, `aria-*`, événements…).** Ces clés sont les propriétés d’hôte qu’un appel de composant transmet à son élément racine (`HOST_PROPERTY_NAME_LIST`), documentées dans `apps/docs/guide/components/customization.md` et vérifiées par la règle Oxlint `craft-ts/no-reserved-component-input-name`. Utiliser `userId`, `titleText`…

## Propositions (non appliquées)

### F-01 — ownership des watchers imbriqués

`craftWatch` détache **volontairement** le watcher de l’effet actif (`untracked(() => effect(fn))`, commentaire dans `craft-signal.ts`) : la durée de vie passe par l’injecteur (`craftEffect`, `DestroyRef`), pas par l’imbrication. Preuve qu’un défaut global est dangereux : en retirant le détachement, REACT-29 passe mais `insert-react-on-mutation.spec.ts` casse (un effet créé par le framework pendant un autre effet est détruit au rejeu du parent, la réaction à la mutation disparaît). On propose donc un opt-in, sur le mécanisme natif d’alien-signals (les effets créés sous un effet actif lui sont rattachés et détruits à son rejeu) :

```ts
// Avant : fuite, un watcher de plus à chaque rejeu du parent
craftWatch(() => {
  trigger();
  const inner = craftWatch(() => run(innerSignal()));
  return () => inner.destroy(); // contournement manuel
});

// Après (proposé) : le watcher enfant est détruit au rejeu du parent
craftWatch(() => {
  trigger();
  craftWatch(() => run(innerSignal()), { owner: 'active' });
});
```

Implémentation : dans `craftWatch`, appeler `effect(fn)` sans `untracked` quand `options.owner === 'active'`. REACT-29 passerait alors avec `craftWatch(fn, { owner: 'active' })` ; le test reste `it.fails` tant que l’API n’est pas décidée.

### F-14 — phases de flush `pre` / `post` / `sync`

Nouvelle option publique sur `craftWatch` : décision d’API à prendre, donc non appliquée. Aujourd’hui tout effet est synchrone (`sync`) et ordonné par création. Proposition :

```ts
// Avant : l’ordre dépend de l’ordre de création
craftWatch(() => measure(layoutSignal()));      // doit tourner avant le rendu
craftWatch(() => announce(textSignal()));       // doit tourner après le rendu

// Après (proposé)
craftWatch(() => measure(layoutSignal()), { flush: 'pre' });    // avant les effets de rendu de la même publication
craftWatch(() => announce(textSignal()), { flush: 'post' });    // après la publication, avant le retour de l’écrivain
craftWatch(() => audit(layoutSignal()), { flush: 'sync' });     // comportement actuel, par défaut
```

Pistes : `post` se réalise avec une file vidée à la fin de `closeCraftBatch` / après l’écriture (le point de relance de `raiseWatcherFailures`) ; `pre` demande que les effets de rendu du renderer (`createRenderEffect`) déclarent leur propre phase, sinon l’ordre intra-publication d’alien-signals reste celui de la file.

### F-22

- **F-22 `infiniteQuery`** : primitive à part entière (pages cumulées, `fetchNextPage`, `hasNextPage`) ; trop large pour une insertion.
  ```ts
  // Après (proposition)
  infiniteQuery('feed', { initialParam: 0, loader: ({ param }) => fetchPage(param), nextParam: (page) => page.next });
  // feed.pages(), feed.fetchNextPage(), feed.hasNextPage()
  ```

## Surprises (comportements corrects mais à connaître)

- Le format persisté de `insertPersisted(craftUnique(...))` est `{queryValue, timestamp}`, pas la valeur nue : les assertions TodoMVC sur le stockage en tiennent compte.
- `ifNode` n’accepte pas un simple `() => boolean`, il faut un générateur (voir « Choix assumés »).
- Certains noms d’inputs sont réservés (`id`) : utiliser `userId` (voir « Choix assumés »).
- Les noms de composants doivent être uniques par processus : les helpers de test mémorisent leurs composants.
- `craftRoute` n’accepte pas de clé `component` : il faut `...loadCraftComponent(...)`.
- Une route avec `:param` exige `pathParams: { param: pathParams('param') }`.
- `forNode` sur une source `any` : les items sont `any` (corrigé : ils étaient `unknown`, ce qui obligeait à annoter `(row: any)`).
- Pas d’autofocus ni de `ref` : une directive (`craftNodeDirective`) est nécessaire.
- Le résultat de `craftRoutes('x', …)` s’appelle `xRoutes`.
