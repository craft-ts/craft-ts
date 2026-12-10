# advent-04-xstate-undo-redo — Jour 4 du calendrier CraftTS

Portage en CraftTS de l’exemple **`undo-redo-react`** de XState : annuler et
rétablir, avec les frappes rapprochées regroupées en une seule entrée
d’annulation grâce à une machine à deux états.

## Source

|                |                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Dépôt          | <https://github.com/statelyai/xstate>                                                                                                    |
| Exemple        | [`examples/undo-redo-react`](https://github.com/statelyai/xstate/tree/b831dc44c2792863e89c16769f3b8558292afa31/examples/undo-redo-react) |
| Commit épinglé | `b831dc44c2792863e89c16769f3b8558292afa31`                                                                                               |
| Licence        | MIT, copyright (c) 2015 David Khourshid — texte dans [`LICENSE.upstream`](LICENSE.upstream)                                              |

L’exemple amont tient en trois fichiers utiles : `src/editorMachine.ts` (103
lignes), `src/App.tsx` et une feuille de style. Aucun code de XState ni de
`@statelyai/sdk` n’est repris dans cette application : tout passe par
`@craft-ts/core`, `@craft-ts/stream` et `@craft-ts/component`.

## Comportement reproduit

- une frappe hors rafale ouvre une entrée : la valeur précédente entre dans
  `past` ;
- les frappes suivies à moins de **700 ms** restent dans la même rafale
  (`editing`) et ne créent qu’une entrée ;
- une pause de 700 ms ferme la rafale (`idle`) ; la frappe suivante ouvre une
  nouvelle entrée ;
- **Annuler** restaure la dernière entrée de `past`, pousse la valeur courante
  dans `future` et ferme la rafale ; **Rétablir** fait l’inverse ;
- toute frappe après un annulation vide `future` ;
- `past` est plafonné à **20** entrées ;
- annuler sans entrée ne fait rien (et ne ferme pas une rafale en cours).

Le statut « editing / idle » et les deux piles sont visibles à l’écran.

## Table « amont → portage »

| Amont (`editorMachine.ts`)                                  | Portage CraftTS                                                                                                                                      |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `after: { quiet: { target: 'idle' } }` avec `reenter: true` | `merge(fromSource(typed$), fromSource(undone$), fromSource(redone$)).pipe(switchMap(() => timer(QUIET_MS)))`, consommé par `on$` dans l’étape `idle` |
| états `idle` / `editing`                                    | `craftStateMachine('burst', …)` avec `transitionStep` `idle` et `editing`                                                                            |
| `type` depuis `idle` → `past.push(present)`                 | `craftMethod('type')` lit `burst.currentStep()` avant la transition                                                                                  |
| `type` depuis `editing` → `present`, `future: []`           | même méthode, `past` inchangé                                                                                                                        |
| `undo` / `redo` sans entrée → rien                          | retour anticipé (`return false`) ; le template n’émet pas                                                                                            |
| `undo` / `redo` → `target: '.idle'`                         | `on$(undone$ / redone$, () => transit())` dans `idle`                                                                                                |
| `pushCapped` avec `HISTORY_LIMIT = 20`                      | `pushCapped` : `[...stack, value].slice(-HISTORY_LIMIT)`                                                                                             |
| `context: { past, present, future }`                        | `state('history', initialHistory, insertStatePipe(insertDeepYieldable(), …))`                                                                        |

## Ce que le portage démontre

- une machine à états dont **les transitions ne font que déclarer** qui entre
  dans quelle étape (`idle` ← quiet / undo / redo, `editing` ← frappe) ; les
  données sont dans un `state` et les méthodes écrivent les piles ;
- un délai « restartable » exprimé comme un **flux** (`switchMap` sur
  `timer`) plutôt que comme une transition ré-entrante ;
- un état profond (`insertDeepYieldable`) lu directement par le template
  (`value: UndoRedoEditor.history.present`) et des vues dérivées
  (`pastRows`, `pastTitle`, `cannotUndo`) ;
- la vérification du comportement temporel par une **horloge virtuelle**
  (`VirtualCraftTemporalRuntime`) : 5 scénarios unitaires à temps contrôlé, et
  un e2e Chromium à temps réel.

## Comparatif source vs CraftTS (extraits en texte)

Amont — la rafale est une transition ré-entrante :

```ts
editing: {
  after: { quiet: { target: 'idle' } },
  on: {
    type: ({ event }) => ({
      target: 'editing',
      reenter: true,
      context: { present: event.value, future: [] },
    }),
  },
},
```

Portage — la rafale est un flux qui redémarre à chaque événement, et l’étape
`editing` n’écoute que la frappe :

```ts
const quiet$ = merge(
  fromSource(typed$),
  fromSource(undone$),
  fromSource(redone$),
).pipe(switchMap(() => timer(QUIET_MS)));

// idle: entered on initialisation, quiet, undo, redo
yield* on$(context.quiet$, () => transit());
// editing: entered on a keystroke
yield* on$(context.typed$, () => transit());
```

Amont — `undo` est un événement global qui change le contexte :

```ts
undo: ({ context }) => {
  if (!context.past.length) return;
  return {
    target: '.idle',
    context: {
      past: context.past.slice(0, -1),
      present: context.past[context.past.length - 1],
      future: [context.present, ...context.future],
    },
  };
},
```

Portage — la méthode écrit l’état, le template émet l’événement, la machine
ferme la rafale :

```ts
yield* craftMethod('undo', function* () {
  const entry = yield* current();
  const previous = entry.past.at(-1);
  if (previous === undefined) return false;
  yield* patch(() => ({
    past: entry.past.slice(0, -1),
    present: previous,
    future: [entry.present, ...entry.future],
  }));
  return true;
});

// service level: the only place that emits the machine's sources
yield* craftMethod('undoEdit', function* () {
  if (yield* history.undo()) undone$.emit();
});
```

## Limites

- Pas d’inspecteur (`@statelyai/sdk` est volontairement absent) ;
- pas de primitive « undo » dans CraftTS : les piles sont écrites à la main ;
  le portage ne réutilise donc pas de comportement générique ;
- le contexte de chaque étape est vide (`{ idle: {}, editing: {} }`), la
  machine n’expose que `currentStep` et `statusLabel` / `busy` ;
- pas de raccourci clavier (l’amont n’en a pas non plus) ;
- l’e2e attend des pauses réelles de 700 ms (≈ 3 s au total).

## Points à discuter en review

- ◆ REVIEW — **Ré-entrer l’étape active est un no-op** (documenté dans le guide
  `state-machines`). Le `reenter: true` de l’amont, qui redémarre le délai, n’a
  donc pas d’équivalent de transition : le redémarrage passe par
  `switchMap(timer)`. Est-ce le bon modèle, ou faut-il une primitive « délai
  ré-armable » dans la machine ?
- ◆ REVIEW — **Émettre une source depuis un gestionnaire du template ne déclenche
  pas la machine** dans ce portage. Mesuré : `UndoRedoEditor.typed$.emit(v)` et
  `UndoRedoEditor.burst.context.typed$.emit(v)` appelés depuis `*input` exécutent
  bien `emit` (sans erreur, `past` mis à jour) mais l’étape reste `idle`. Le même
  `emit`, fait depuis une méthode de niveau service, déclenche la transition. Je
  n’ai pas instrumenté la cause : à vérifier comme bug ou comme restriction.
- ◆ REVIEW — **Analyse d’architecture** : une méthode `craftMethod` déclarée dans
  une insertion d’état (`state('history', …, insertStatePipe(…))`) qui émet une
  source est rejetée (« without a template event owner ») même si le template
  l’appelle. Il a fallu remonter les trois méthodes qui émettent au niveau du
  service. L’analyse devrait-elle suivre les méthodes d’insertion ?
- ◆ REVIEW — **Décider si la frappe ouvre une rafale** : `type` lit l’étape
  `idle` avant que le template émette la frappe. C’est correct dans cet ordre,
  mais le choix est implicite : rien n’empêche de réordonner l’émission. Une
  primitive `withUndoRedo` (pile d’annulation à partir d’un état et d’un
  événement de rafale) éviterait ce couplage. Est-ce à faire dans CraftTS ?
- ◆ REVIEW — `textarea` exige un nom local littéral et un `event: Event` typé ;
  la lecture de la valeur passe par `eventValue(event)` (copie du helper de la
  démo), sans cast, pour respecter `no-type-assertions-in-craft-code`.

## Ce que les contrôles ont apporté

Toutes les règles restent actives ; aucune n’a été désactivée.

- `craft-ts/craft-source-name-match` : le nom de chaque `source$` doit être celui
  de sa variable (`typed$`, `undone$`, `redone$`) — corrigé ;
- `craft-ts/no-type-assertions-in-craft-code` : `as EditorHistory` remplacé par
  une constante typée ;
- `craft-ts/require-yieldable-insertion-write` : `patch(…)` devient
  `yield* patch(…)` ;
- `craft-ts/require-interactive-local-name` : `textarea('editorText', …)` ;
- `craft-ts/prefer-direct-yieldable-callback` : `*click() { yield* X() }` devient
  `click: X` quand la méthode ne prend pas d’argument ;
- `craft-ts/require-assert-exhaustive-route-exceptions` : ajout de
  `assertExhaustiveRouteExceptions(undoRedoRoutes)` ;
- preuve DI de la route (`CanRun<RouteCheckedDI<…>>`) : requise par
  `assertRouteDiProofs` ;
- architecture déclarative : l’émission des sources doit venir du template ou
  d’une méthode de service — d’où la restructuration décrite plus haut. Le nom
  du service a été aligné sur son export (`UndoRedoEditor`, convention du jour 3)
  parce que notre propre assertion d’architecture cherche ce nœud par son libellé.

## Commandes

```sh
npx nx serve advent-04-xstate-undo-redo        # http://localhost:4244
npx nx lint advent-04-xstate-undo-redo
npx nx typecheck advent-04-xstate-undo-redo
npx nx architecture advent-04-xstate-undo-redo
npx nx test advent-04-xstate-undo-redo
npx nx build advent-04-xstate-undo-redo
npx nx e2e advent-04-xstate-undo-redo
npx prettier --check 'apps/advent-04-xstate-undo-redo/**/*.{ts,mjs,json,html,md}'
```
