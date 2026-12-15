# FRICTION — ce qui manque à CraftTS, révélé par les cas limites

Même principe que le `FRICTION.md` de sigil : on note ce qui manque, le contournement local, et le changement de framework qui supprimerait le contournement. Chaque écart est prouvé par un test `it.fails` / `it.todo` (cf. [CATALOG.md](./CATALOG.md)) ; quand le framework est corrigé, le test passe en `it` et l’entrée migre dans « Corrigés ».

## Manques

| Id | Manque | Test(s) | Contournement local | Changement de framework |
|---|---|---|---|---|
| F-01 | Le noyau n’a pas d’arbre d’ownership : un `craftWatch` créé dans un autre n’est pas détruit au rejeu du parent (fuite d’effets). **Choix volontaire, proposition ci-dessous** | REACT-29 (`it.fails`), REACT-41 | Garder le handle `{destroy}` et le détruire à la main dans le nettoyage | Option d’opt-in `owner: 'active'` sur `craftWatch` (voir « Propositions ») |
| F-10 | Pas de cache en mémoire par clé ni de `staleTime` : A → B → A recharge A (seul `insertStoragePersister` a `staleTime`/`cacheTime`) | ASYNC-14 (`it.fails`), ASYNC-18 | Persister (`insertStoragePersister`) ou mémoïser dans un service | Cache de requêtes indexé par paramètres, avec `staleTime`/`gcTime` |
| F-11 | Aucun blocage de navigation (équivalent de `useBlocker` / `beforeunload`) | BLOCK-01 (`it.todo`) | Garde `canDeactivate` maison (non disponible) : désactiver les liens | Primitive `navigationBlocker` couvrant Back et fermeture d’onglet |
| F-12 | Pas de restauration de scroll (fenêtre ni élément) | SCROLL-01 (`it.todo`) | Mémoriser `scrollY` par URL dans un service | Option de routeur `scrollRestoration` + `data-scroll-restoration-id` |
| F-13 | Pas de préchargement à l’intention (`preload="intent"`) | PRELOAD-01 (`it.todo`) | Appeler le loader au `mouseenter` à la main | Option de `CraftRouterLink` appelant le resolve, avec réutilisation du résultat |
| F-14 | Un seul ordre d’exécution des effets : pas de phases `pre` / `post` / `sync`. **Nouvelle API, proposition ci-dessous** | REACT-40 (sans test) | Ordonner par création | Option `flush` sur `craftWatch` (voir « Propositions ») |
| F-15 | Les `resolve` d’un parent puis de son enfant s’exécutent en cascade (enfant à +400 ms après le parent), pas en parallèle | LOAD-03 (`it.fails`) | Remonter le `resolve` de l’enfant dans le parent | Lancer tous les resolve de la branche concernée ensemble, comme les loaders TanStack |
| F-16 | Pas de garde `submitting` : un second `submit()` pendant l’envoi lance une seconde mutation | FORM-03 (`it.fails`) | Tester `isSubmitting` avant d’appeler `submit()` | Ignorer (ou attendre) un `submit()` quand une soumission est en cours |
| F-17 | Une valeur littérale ne se passe pas à un input de composant : il faut un `Yieldable` (`() => 'x'`) | TYPE-08 (🟡) | Envelopper : `() => valeur` | Accepter `T \| Yieldable<[], T>` côté appelant |
| F-18 | Le handler d’exception de route ne reçoit pas l’URL visée (`CraftNavigation` ne porte que `extras`) : retour après connexion impossible proprement | KS-07 (`it.todo`) | Mémoriser l’URL visée dans un service avant la redirection | Exposer `attemptedUrl` dans le contexte du handler |
| F-19 | Un `craftResolve(function*(){…})` écrit en ligne dans `craftRoute` casse l’inférence (`pendingComponent` n’est plus reconnu, erreur déroutante `redirectTo` manquant) | KS (port) | Extraire le resolve dans une constante | Corriger l’inférence de `Def` (cf. commentaire sur `CraftRouteLoaderHelperConstraint`) |
| F-20 | Pas de rechargement périodique (`refetchInterval`) | ASYNC-15 (sans test) | `craftWatch` + `craftSleep` + `reload()` | Option `interval` sur `query` |
| F-21 | Pas de rechargement au retour de focus / à la reconnexion | ASYNC-16 (sans test) | Écouteurs `visibilitychange` / `online` appelant `reload()` | Gestionnaires de focus et de réseau injectables |
| F-22 | Pas de requête infinie / pagination cumulée | ASYNC-17 (sans test) | Cumuler dans un `state` | Primitive `infiniteQuery` |
| F-23 | Pas de file de mutations hors ligne | ASYNC-19 (sans test) | — | Mode réseau pour `mutation` |
| F-24 | Pas de middleware de recherche (conserver/retirer des paramètres d’URL) | ROUTE-06 (sans test) | Réécrire les paramètres dans chaque lien | `retainSearchParams` / `stripSearchParams` |

## Surprises (comportements corrects mais à connaître)

- Le format persisté de `insertStoragePersister` est `{queryValue, timestamp}`, pas la valeur nue : les assertions TodoMVC sur le stockage en tiennent compte.
- `ifNode` n’accepte pas un simple `() => boolean`, il faut un générateur.
- Certains noms d’inputs sont réservés (`id`) : utiliser `userId`.
- Les noms de composants doivent être uniques par processus : les helpers de test mémorisent leurs composants.
- `craftRoute` n’accepte pas de clé `component` : il faut `...loadCraftComponent(...)`.
- Une route avec `:param` exige `pathParams: { param: pathParams('param') }`.
- `forNode` sur une source `any` perd le type des items.
- Pas d’autofocus ni de `ref` : une directive (`craftNodeDirective`) est nécessaire.
- Le résultat de `craftRoutes('x', …)` s’appelle `xRoutes`.

## Corrigés

| Id | Écart | Correctif | Test(s) |
|---|---|---|---|
| F-02 | Un `batch` qui ré-écrit la valeur d’origine republiait | [`craft-signal.ts`](../../libs/core/src/lib/host/craft-signal.ts) (`publishBox`, `restoreUnchangedBatchWrites`) — change `jj:wkutorrl` | REACT-17 ; `craft-batch.spec.ts` |
| F-03 | Un watcher qui lance interrompait le flush (les suivants dormaient) | [`craft-signal.ts`](../../libs/core/src/lib/host/craft-signal.ts) (`craftWatch` isole chaque corps, `raiseWatcherFailures` relance après la publication) — `jj:wkutorrl` | REACT-28 ; `craft-signal.spec.ts`, `craft-batch.spec.ts` |
| F-04 | Un effet dont la première exécution lance restait abonné sans handle | idem : la première exécution en échec détruit le watcher et relance l’erreur — `jj:wkutorrl` | REACT-30 ; `craft-signal.spec.ts` |
| F-05 | « Création de liste non linéaire » : **écart non réel côté CraftTS**. Le profil CPU de 8 000 lignes met ≈ 90 % du temps dans jsdom (`SymbolTree.index`, `Node-impl._insert` : `insertBefore` avec une ancre y coûte O(rang de l’ancre) ; micro-benchmark jsdom pur : 4× plus de nœuds → ×13 de temps) et ≈ 3 % dans le moteur de rendu. Le nombre d’insertions DOM est linéaire (4 par ligne) | aucun changement de framework ; le test mesure désormais le nombre d’insertions (déterministe) au lieu d’un chronomètre — `jj:zuwlyntz` | LIST-07 |
| F-06 | Valeur réécrite en pleine composition IME | [`element-attributes.ts`](../../libs/component/src/lib/render/interpreter/element-attributes.ts) (`AttributeBinding` suspend l’écriture entre `compositionstart` et `compositionend`, puis réécrit l’état) — `jj:zuwlyntz` | INPUT-05 ; `controlled-inputs.spec.ts` |
| F-07 | Pas de resynchronisation de `value` / `checked` quand l’état ne change pas | [`element-rendered-node.ts`](../../libs/component/src/lib/render/interpreter/element-rendered-node.ts) (`resyncControlledProperties` après `input` / `change`) — `jj:zuwlyntz` | INPUT-04, INPUT-06 ; `controlled-inputs.spec.ts` |
| F-08 | `<select value>` posé avant les `<option>` rendues après coup | [`craft-dom.ts`](../../libs/core/src/lib/host/craft-dom.ts) (l’adaptateur navigateur mémorise la valeur du `select` et la réapplique à l’arrivée d’une option qui correspond) — `jj:zuwlyntz` | INPUT-08 ; `craft-dom.spec.ts` |
| F-09 | Handlers DOM non groupés : deux écritures = deux rendus | [`element-rendered-node.ts`](../../libs/component/src/lib/render/interpreter/element-rendered-node.ts) (chaque handler s’exécute dans `ɵcraftBatch`) — `jj:zuwlyntz` | EVENT-07 ; `controlled-inputs.spec.ts` |

Notes : l’ancien test de `craft-batch.spec.ts` affirmait que les effets en file derrière un effet qui lance « attendent l’écriture suivante » ; c’était une limite constatée, pas un choix, et il affirme maintenant l’inverse. Les handlers DOM sont groupés sur leur partie synchrone seulement (une écriture après un `await` publie seule). Un champ `value` / `checked` lié est désormais *contrôlé* : un handler qui n’écrit pas l’état ne peut plus laisser le DOM diverger (sémantique React).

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
