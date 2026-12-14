# Jour 8 — Redux-Saga « real-world » (cache normalisé, chargement conditionnel et « Load More ») → CraftTS

[Exemple officiel Redux-Saga `examples/real-world`](https://github.com/redux-saga/redux-saga/tree/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world), commit `d070f8dd15287d4b3cd50eadb9c409f739290e36` (branche `main` du dépôt `redux-saga/redux-saga`, 11 déc. 2026). La [licence MIT](LICENSE.upstream) du dépôt (© Redux-Saga team and other contributors) est reproduite intégralement. Fichiers portés : [`sagas/index.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/sagas/index.js), [`services/api.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/services/api.js), [`reducers/index.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/reducers/index.js), [`reducers/paginate.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/reducers/paginate.js), [`reducers/selectors.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/reducers/selectors.js), [`actions/index.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/actions/index.js), les routes `user` et `repo` et les composants `Explore`, `User`, `Repo`, `List`.

Un navigateur GitHub : on tape un utilisateur ou un dépôt, la page montre sa fiche et une liste paginée (dépôts favoris d'un utilisateur, contributeurs d'un dépôt) avec « Load More ». **Le comportement intéressant est le cache normalisé et les chargements conditionnels** : chaque réponse est aplatie par normalizr dans `entities` (utilisateurs et dépôts fusionnés clé par clé), et quatre sagas décident, avec `select`, ce qu'il manque vraiment. Un utilisateur connu seulement par une liste (`login` + `avatar`, pas de `name`) est en cache **mais n'est pas un profil** : la page utilisateur exige `requiredFields = ['name']` et le recharge. Un dépôt venu d'une liste de favoris a déjà sa `description` : sa page ne recharge que ses contributeurs. Un profil complet n'est plus jamais redemandé. Les deux `fork` d'une page (fiche + liste) partent en parallèle.

Pourquoi ce choix : Redux-Saga n'a pas encore été porté (jours 1–7 : Redux, Akita, Effector, XState, Vuex, MobX-State-Tree, Reatom), et ce comportement n'est couvert ni par `zustand-craft`, `ngrx-example-craft`, `tanstack-query-craft` ou `jotai-craft`, ni par un jour précédent : le jour 1 normalisait un arbre pour supprimer en cascade, le jour 3 orchestrait des effets persistés, le jour 7 annulait des requêtes concurrentes. Ici la question est « **que contient déjà le cache, et que faut-il encore demander ?** ».

| Amont → portage                       | Redux-Saga                                                           | CraftTS                                                                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cache d'entités                       | `reducers/entities` + `merge({}, state, action.response.entities)`   | `state('cache')` : `entities`, fusion clé par clé (`mergeEntities` dans [`github.ts`](src/app/browser-page/github.ts)).                                                     |
| Normalisation                         | normalizr (`schema.Entity`, `idAttribute`) + `humps.camelizeKeys`    | Décodeurs purs `decodeUserBody`, `decodeRepoBody`, `decodeRepoListBody`, `decodeUserListBody` : mêmes entités plates, `name` / `description` absents d'une fiche partielle. |
| « Charger sauf si en cache »          | `select` + `requiredFields.some(key => !user.hasOwnProperty(key))`   | `params` de deux `query` : `needsDetail` (`detailToLoad`) et `needsPage` (`pageToLoad`), qui lisent le lieu et le cache ; `undefined` = rien à demander.                    |
| `fork(loadUser)`, `fork(loadStarred)` | deux tâches parallèles par `LOAD_USER_PAGE`                          | deux `query` indépendantes (`details`, `pages`) : elles partent ensemble.                                                                                                   |
| Pagination par clé                    | `paginate({ types, mapActionToKey })`, un compteur par login / dépôt | `cache.lists` : une entrée `{ nextPage, pageCount, ids }` par liste (`starred:login`, `contributors:owner/repo`), `landPage` fait l'`union` des ids.                        |
| `LOAD_MORE_*`                         | `watchLoadMoreStarred` → `fork(loadStarred, true)`                   | `cache.loadMore` incrémente `wanted[liste]` ; `needsPage` redevient une requête (page suivante), la `query` repart.                                                         |
| `isFetching`                          | `REQUEST` / `SUCCESS` / `FAILURE` dans `paginate`                    | l'état de la `query` : `pages.isLoading()`.                                                                                                                                 |
| `errorMessage` + « Dismiss »          | reducer `errorMessage`, `RESET_ERROR_MESSAGE`                        | `cache.errorMessage` alimenté par `on$(details.events$ / pages.events$)` sur `failed` ; `cache.dismiss`.                                                                    |
| `loadErrors`                          | « Couldn’t load … » à la place de « Loading… »                       | `details.errorMessage` (exceptions de la `query`) → `pageHeadline`.                                                                                                         |
| Routes `/:login`, `/:login/:name`     | React Router                                                         | une route, un `queryParams('explore')` (`#/?target=facebook/react`) : l'adresse porte le lieu, Précédent et le partage de lien fonctionnent.                                |
| Requêtes réseau                       | onglet Réseau du navigateur                                          | « Requêtes » : journal des requêtes parties (`cache.journal`), compteur d'entités en cache, état du cache pour la page affichée.                                            |

## Avant / après

Extrait réel de [`sagas/index.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/sagas/index.js) :

```text
// load user unless it is cached
function* loadUser(login, requiredFields) {
  const user = yield select(getUser, login)
  if (!user || requiredFields.some((key) => !user.hasOwnProperty(key))) {
    yield call(fetchUser, login)
  }
}

// Fetches data for a User : user data + starred repos
function* watchLoadUserPage() {
  while (true) {
    const { login, requiredFields = [] } = yield take(actions.LOAD_USER_PAGE)

    yield fork(loadUser, login, requiredFields)
    yield fork(loadStarred, login)
  }
}
```

et de [`reducers/index.js`](https://github.com/redux-saga/redux-saga/blob/d070f8dd15287d4b3cd50eadb9c409f739290e36/examples/real-world/app/reducers/index.js) :

```text
function entities(state = { users: {}, repos: {} }, action) {
  if (action.response && action.response.entities) {
    return merge({}, state, action.response.entities)
  }
  return state
}
```

Extrait réel du portage — [`github-browser.ts`](src/app/browser-page/github-browser.ts) :

```text
const cache = yield* state('cache', NO_CACHE, function* ({ update, state: current }) {
  // `loadUser` / `loadRepo`: unless the cache has the required fields.
  const needsDetail = yield* craftComputed('needsDetail', function* () {
    return detailToLoad(yield* explore.place(), (yield* current()).entities);
  }, { equal: sameDetail });
  // `loadStarred` / `loadContributors`: the next page, unless cached.
  const needsPage = yield* craftComputed('needsPage', function* () {
    const { lists, wanted } = yield* current();
    return pageToLoad(yield* explore.place(), lists, wanted);
  }, { equal: samePage });

  const details = yield* query('details', {
    params: function* () { return yield* needsDetail(); },
    loader: function* ({ params, abortSignal }) {
      if (!params) return undefined;
      return yield* fetchDetail(params, abortSignal);
    },
  }, …);
  const pages = yield* query('pages', { /* same shape, fetchPage */ }, …);

  // The reducers: a response that lands is folded into the cache.
  yield* on$(details.events$, function* (event) {
    if (event.type === 'resolved' && event.value) {
      yield* update((known) => storeDetail(known, event.value, label));
    }
    …
  });
  …
});
```

Les trois reducers et les quatre watchers disparaissent : le **quoi charger** est une dérivation (`params`), le **comment charger** est un `loader`, et le **comment ranger** est une fonction pure rappelée par `on$` dans le `state` lui-même. Comptes : en amont 4 watchers + 4 sous-routines de chargement + 3 reducers (+ `paginate`, `selectors`, 15 créateurs d'actions) ; ici 1 `queryParams`, 1 `state`, 2 `query`, 2 `on$`, 6 `craftMethod`, 28 `craftComputed` (dont une vingtaine de simples lectures pour le gabarit).

## Ce que le portage démontre

- **Le cache décide** : taper `gaearon` envoie deux requêtes en parallèle (`users/gaearon`, `users/gaearon/starred`). Cliquer `react` (dépôt venu de la liste) n'envoie **que** `repos/facebook/react/contributors` : la fiche du dépôt est déjà complète. Cliquer un contributeur (`acdlite`, fiche partielle) envoie `users/acdlite` et ses favoris. Revenir sur `gaearon` n'envoie **rien** : le journal garde ses lignes et l'indicateur dit « The page and its list are in the cache ». Vérifié en Vitest (page montée) et en Playwright.
- **Fusion sans perte** : une fiche partielle ne remplace jamais un profil complet (`mergeEntities` ne fait qu'ajouter des clés) ; un profil complète la fiche partielle.
- **« Load More »** : le bouton demande la page suivante de _cette_ liste, conserve la première et disparaît quand une page n'est pas pleine.
- **Échecs** : un 404 affiche la bannière rouge (« Not Found », « Dismiss ») et la phrase de la page (« Couldn’t load ghost’s profile: Not Found ») ; fermer la bannière laisse la phrase.
- **Annulation en vol** : quitter une page abandonne ses requêtes (`signal.aborted` dans Vitest) ; en amont, un `fork` continue et remplit le cache malgré tout (voir limites).
- **Aucune requête réseau en test** : les tests interceptent `fetch` ; l'application servie interroge la vraie API GitHub (vérifié à l'écran : `gaearon` avec son vrai avatar et ses vrais favoris).

## Lancer et vérifier

Depuis la racine du dépôt (`unset NO_COLOR` si le terminal le définit) :

```sh
npx nx serve advent-08-redux-saga-real-world  # http://localhost:4248/#/ (API GitHub réelle, 60 req/h sans jeton)
npx nx lint advent-08-redux-saga-real-world  # ESLint --max-warnings 0
npx nx typecheck advent-08-redux-saga-real-world
npx nx architecture advent-08-redux-saga-real-world
npx nx test advent-08-redux-saga-real-world
npx nx build advent-08-redux-saga-real-world
npx nx e2e advent-08-redux-saga-real-world
npx prettier --check 'apps/advent-08-redux-saga-real-world/**/*.{ts,mjs,json,html,md}'
```

Tests unitaires (Vitest, jsdom) : 15 tests du domaine ([`github.spec.ts`](src/app/browser-page/github.spec.ts) : décodage, fusion, `requiredFields`, pagination, adresses), 9 tests de **la page montée** avec un `fetch` simulé ([`browser-page.spec.ts`](src/app/browser-page/browser-page.spec.ts) : deux requêtes parallèles, « Load More », dépôt déjà en cache, fiche partielle, retour sans requête, liste vide, refus et « Dismiss », adresse invalide, abandon à la sortie) et 1 test de stabilité de route. Trois parcours Playwright Chromium sur `vite preview`, GitHub et les avatars interceptés par `page.route` (aucun appel réseau réel) ; aucune erreur console hors le 404 attendu. Les captures sont intégrées à l'[artefact](../../advent/artefacts/day-08.html).

## Limites

- **Pas de rendu serveur** : amont exécute les sagas côté serveur (`preload.server.js`, `END`) pour rendre la première page. Non porté : l'exemple CraftTS est une application cliente.
- **Un fork continue, une `query` s'abandonne** : quitter une page en plein chargement abandonne ses requêtes (`abortSignal` jusqu'à `fetch`), alors qu'amont laisse le `fork` finir et remplir le cache. Revenir sur la page refait la requête ; le résultat affiché est le même.
- **Pas d'en-tête `Link`** : amont lit `rel="next"` ; une réponse réussie n'expose pas ses en-têtes à `decode` (voir lacunes). Une page pleine (`per_page=10`) vaut « il y a peut-être une suite » : si le total est un multiple de 10, le dernier « Load More » charge une page vide puis disparaît.
- **`per_page=10`** au lieu des 30 par défaut, pour que « Load More » apparaisse vite.
- **Un lieu = un `queryParam`** (`?target=`) plutôt que deux routes `/:login` et `/:login/:name` : le cache vit dans la page, donc survit aux navigations ; aucune route ne se remonte. Je n'ai pas vérifié si un composant de route est réutilisé quand seul un paramètre de chemin change.
- **Pas de nouvel essai implicite** : valider une seconde fois la même adresse après un échec ne relance rien (mêmes `params`) ; amont réémet l'action et refait la requête. Naviguer ailleurs puis revenir relance.
- **Interface simplifiée** : pas de React Router `Link` ; les liens (« react », « by facebook », « acdlite ») sont des boutons qui changent `?target=`.
- **Pas de délai d'expiration de 10 s** (`AbortSignal.timeout` amont, utile au rendu serveur).
- **« 404 » des adresses invalides** : amont lève une réponse 404 côté serveur pour `/robots.txt` ; ici la page l'affiche sans requête (`parsePlace`).

## Ce que les contrôles ont apporté

- **ESLint (`prefer-route-query-params-for-filter-state`)** : la première version définissait les deux `query` au niveau du service, avec des `params` qui lisaient le `state` du cache. La règle a demandé des `queryParams`. Elle ne se déclenche plus quand les `query` sont déclarées **dans l'insertion du `state`** qui les lit ; voir ◆ REVIEW — je n'ai rien désactivé, mais je ne sais pas si c'est la forme que la règle voulait obtenir.
- **ESLint (`actions-only-from-gestures`, `no-sequential-primitive-actions`)** : un `state('journal')` déclaré après les queries rangeait les réponses en appelant `cache.landDetail(…)` puis son propre `update`. Refusé : un primitif n'écrit que sa propre valeur, depuis son insertion. Le cache a donc absorbé le journal et la bannière d'erreur : `storeDetail` / `storePage` / `failRequest` font **un seul** `update` par réponse, déclenché par le `on$` du cache.
- **ESLint (`require-interactive-local-name`, `prefer-relative-heading`, `no-raw-user-url`, `no-raw-class`, `prefer-direct-yieldable-callback`, `prefer-craft-template-blocks`)** : `form('exploreForm', …)`, `heading(…)` au lieu de `h2`/`h3`, `safeResourceUrl` sur les avatars, aucune classe en chaîne, `disabled: GithubBrowser.isFetching` directement, et le libellé « Loading… / Load More » devient un `craftComputed` (`moreLabel`) plutôt qu'un ternaire dans le gabarit.
- **ESLint (`no-type-assertions-in-craft-code`)** : `Object.fromEntries([...] as const)` dans `mergeEntities` ; réécrit avec une boucle typée.
- **ESLint (`require-primitive-derived-property`)** : un `craftComputed('cacheNote')` de service qui ne lisait que `explore` a été refusé (« définissez-le dans l'insertion du primitif ») ; sa forme finale lit aussi le cache, les autres dérivations d'un seul primitif (`place`, `entities`, `lists`, `errorMessage`…) vivent dans l'insertion de leur primitif.
- **Architecture (`assertDeclarativeArchitecture`)** : « Primitive method `explore.go` is reused at multiple call sites » : la même méthode servait le formulaire, la fiche et deux listes. Quatre méthodes, une par contrôle (`submit`, `openOwner`, `openRow`, `openRowOwner`).
- **Architecture (`folder-layout-placement`)** : les composants étaient signalés comme appartenant à `browser-page/` : le dossier a été renommé d'après la page ; `github.ts` ne peut pas être importé par `main.ts` (il serait alors rangé à la racine) : la liste blanche des origines d'avatars vit dans `src/app/avatar-origins.ts`.
- **Tests** : le test de la page montée a révélé deux faux pas — les avatars GitHub sont bloqués par la politique de sécurité (`CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED`, il faut `provideCraftSecurityPolicy({ dom: { allowedResourceOrigins } })` en plus de `safeResourceUrl`), et un indicateur « ce que le cache a fait » calculé depuis le journal affichait « Fetched » au retour sur une page déjà vue. Il décrit désormais l'**état** du cache (« The page and its list are in the cache: nothing to fetch »).
- **Capture d'écran (e2e)** : la capture du refus montrait « Nothing here! » sous « Couldn’t load ghost’s profile » — la liste, en échec elle aussi, se rendait sous le message. Amont renvoie le message seul ; la fiche et la liste sont maintenant derrière `ifNode('ready', GithubBrowser.isReady, …)`, avec une assertion Vitest et Playwright (« aucune liste »).
- **Typecheck (`assertExhaustiveRouteExceptions`)** : la route doit traiter `GithubRequestFailed | HttpError | HttpResponseDecodeError`. Gestion `noop()` (la page affiche l'erreur) — voir ◆ REVIEW.

## Lacunes CraftTS rencontrées

- **Les en-têtes d'une réponse réussie ne sont pas lisibles.** `response({ decode })` ne reçoit que le corps ; les en-têtes existent en interne (`ɵgetCraftHttpResponseMetadata`) mais pas pour le décodeur. Impossible de lire `Link: rel="next"` comme amont ; il a fallu une heuristique (page pleine ⇒ suite possible). Un second argument `{ headers, status }` au décodeur règlerait la pagination par en-tête.
- **Le `loader` d'une `query` à `params` optionnels reçoit un type `| undefined` qu'il ne reçoit jamais.** Quand `params` rend `undefined`, la query reste inactive et le loader n'est pas appelé (vérifié : un `console.log` dans la garde ne s'affiche jamais, sur toute la suite). Le type, lui, impose `if (!params) return undefined` (et ajoute `undefined` à la valeur). Le `NonNullable` du loader n'est pas appliqué au cas d'un `params` générateur.
- **On ne peut pas accumuler un cache dans la valeur d'une `query`.** `previous.value` n'est pas fourni au loader (`previous: { status }` seulement) et la valeur d'une query en erreur est `undefined` (`preservedResource` publie `undefined` si `status === 'error'`) : un cache « replié » dans la query perdrait tout au premier 404. D'où un `state` séparé.
- **Le cycle « les queries lisent le cache, le cache réagit aux queries » n'a qu'une forme acceptée.** Une `query` déclarée avant le `state` ne peut pas lire ce `state` (cycle de typage), et un `state` déclaré après ne peut plus être lu par la `query`. Les règles `actions-only-from-gestures` (le cache doit déclarer lui-même sa réaction) et `prefer-route-query-params-for-filter-state` (les `params` ne lisent pas un `state`) poussent ensemble vers « les queries dans l'insertion du state ». Ce n'est écrit nulle part, et rien ne dit si c'est voulu.
- **`TS2589` (instanciation de type trop profonde)** : mettre `provideCraftSecurityPolicy(…)` dans le `withProviders` de la page (à côté de `provideGithubBrowser()`) fait échouer `app.routes.ts` et le spec qui monte la page. Déplacé dans `main.ts`.
- **Quatre méthodes identiques pour quatre boutons** : les liens de liste sont des boutons qui appellent une méthode de `queryParams` (comme les boutons d'issue du jour 7 ; je n'ai pas essayé `CraftRouterLink` avec paramètres de requête), et la règle d'architecture impose une méthode par site d'appel : `submit`, `openOwner`, `openRow`, `openRowOwner` font la même chose.
- **Politique de sécurité : double déclaration.** Une image distante exige `safeResourceUrl(url, { allowedOrigins })` dans le gabarit **et** la même liste dans `provideCraftSecurityPolicy` : le rendu re-vérifie avec la politique globale. Une seule déclaration (la politique) suffirait.

## Points à discuter en review

- **◆ REVIEW — Les `query` vivent dans l'insertion du `state` `cache`** : seule forme qui satisfait à la fois `actions-only-from-gestures` et `prefer-route-query-params-for-filter-state`. Avantage : le cache déclare ses propres réactions (un seul `update` par réponse). Coût : `details.isLoading()` et ses exceptions ne sont accessibles que par des `craftComputed` ré-exposés (`cache.isBusy`, `cache.detailError`…).
- **◆ REVIEW — Le journal et la bannière d'erreur sont dans `cache`** : parce que le cache est le seul à réagir aux queries. Amont a trois reducers séparés ; ici un seul état (`entities`, `lists`, `wanted`, `journal`, `errorMessage`).
- **◆ REVIEW — Un lieu en `?target=`** plutôt que des routes à paramètres : voir limites.
- **◆ REVIEW — `equal: sameDetail` / `samePage` sur les `craftComputed` de besoin** : même contournement qu'au jour 7 (`equalParams` ignoré sans `identifier`), nécessaire pour que la `query` ne reparte pas quand le cache change sans que la demande change.
- **◆ REVIEW — `noop()` pour les trois exceptions de route** : la page affiche l'erreur (bannière + « Couldn’t load … ») et reste utilisable, comme amont.
- **◆ REVIEW — Abandon plutôt que `fork` persistant** : quitter une page annule sa requête. C'est plus sobre en réseau, mais une réponse déjà en route est perdue ; le portage fidèle d'un `fork` qui survit demanderait une tâche détachée de la navigation.
