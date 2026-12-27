# Port TodoMVC

Source : [tastejs/todomvc](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) — `cypress/e2e/spec.cy.js` (29 scénarios, tous traduits : TODO-01..29).

| Source (TodoMVC)                                      | CraftTS                                                                      |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| État des todos (tableau + `localStorage`)             | `state('todos', [], insertPersisted(craftUnique(...)))` dans `todo-store.ts` |
| Compteur « items left », « all completed »            | `craftComputed` `remaining`, `completedCount`, `allCompleted`                |
| Filtre `#/active`, `#/completed`                      | route à paramètre + `CraftRouterLink` ; routeur à hash (`withHashLocation`)  |
| Boucle `v-for` / `map`                                | `forNode(todos, { track: id }, …)`                                           |
| `#main`, `#footer`, « Clear completed » conditionnels | `ifNode`                                                                     |
| Édition au double-clic, Escape annule, blur valide    | état `editing` + handlers `keydown`/`blur`                                   |
| `autofocus`                                           | directive `focusOnMount` (pas d’autofocus natif, cf. FRICTION « Surprises ») |
| Lecture/écriture localStorage                         | `LocalStoragePersister` (format `{queryValue, timestamp}`)                   |

Écarts : aucun scénario n’est ignoré. Le test de persistance adapte la forme du stockage.
