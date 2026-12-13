# Jour 7 — Reatom « react-search » (recherche concurrente avec annulation) → CraftTS

[Exemple officiel Reatom `examples/react-search`](https://github.com/reatom/reatom/tree/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search), commit `e80ecdf7684277f8d0415e4e983971e23fc3967b` (branche `v1001` du dépôt `reatom/reatom`, 7 déc. 2026). La [licence MIT](LICENSE.upstream) du dépôt (© 2019-present Artyom Arutyunyan) est reproduite intégralement. Les fichiers portés sont [`components/search/model.ts`](https://github.com/reatom/reatom/blob/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search/src/components/search/model.ts), [`api/github.ts`](https://github.com/reatom/reatom/blob/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search/src/api/github.ts), [`api/types.ts`](https://github.com/reatom/reatom/blob/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search/src/api/types.ts), [`navigation/model.ts`](https://github.com/reatom/reatom/blob/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search/src/navigation/model.ts) et les composants `SearchPage`, `SearchBar`, `FilterPanel`, `Pagination`, `IssueList`, `IssueCard`, `IssuePage`, `GitHubAuthPanel`.

Une recherche d'issues GitHub : un champ, un tri, des filtres (état, labels, langage, auteur, assigné), une pagination et une page de détail. **Le comportement intéressant est la concurrence** : `issuesResource` est un `computed` asynchrone qui lit les douze atomes de filtres, **attend 250 ms** (`await wrap(sleep(250))`) puis appelle l'API GitHub. Quand un filtre change pendant l'exécution, Reatom **annule** le calcul en cours — la pause, ou le `fetch` déjà parti, qui reçoit le signal d'abandon via `abortVar.get()?.signal` — et en relance un. La pause sert donc d'anti-rebond **sans opérateur dédié** : c'est l'annulation qui fait le travail, et les derniers filtres l'emportent toujours, même quand une réponse ancienne arrive après une plus récente.

Pourquoi ce choix : Reatom n'a pas encore été porté (jours 1–6 : Redux, Akita, Effector, XState, Vuex, MobX-State-Tree), et l'annulation de requêtes concurrentes (anti-rebond par annulation, abort en vol) n'est couverte ni par un jour précédent ni par `zustand-craft`, `ngrx-example-craft`, `tanstack-query-craft` ou `jotai-craft`.

| Amont → portage        | Reatom                                                      | CraftTS                                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filtres                | 12 atomes `issueQuery` … `issuePerPage`                     | `queryParams('filters')` : les filtres sont **dans l'URL** (`?query=…&labels=bug`), une `craftMethod` par contrôle ([`issue-search.ts`](src/app/search-page/issue-search.ts)), codecs purs dans [`github.ts`](src/app/search-page/github.ts). |
| Calcul de la recherche | `computed(async () => …).extend(withAsyncData())`           | `query('issues', { params, loader })` ; `params` lit `filters.request`, un `craftComputed` dont l'égalité est `sameSearch` (même requête GitHub).                                                                                             |
| Anti-rebond            | `await wrap(sleep(250))` dans le `computed`                 | `yield* craftSleep(250)` dans le `loader` : de nouveaux `params` annulent la pause (horloge virtuelle dans les tests).                                                                                                                        |
| Abort de la requête    | `fetch(url, { signal: abortVar.get()?.signal })`            | `abortSignal` du `loader` → `CraftHttpClient.get({ signal })` ([`github-api.ts`](src/app/search-page/github-api.ts)).                                                                                                                         |
| Chargement / erreur    | `!issuesResource.ready()` / `issuesResource.error`          | `issues.isLoading()` / `exceptions()` dans l'insertion → `issues.errorMessage` ; l'erreur est une `craftException` typée `GithubSearchFailed` (message de GitHub).                                                                            |
| Réponse                | `response.json() as IssuesResponse` puis `enhanceIssue`     | `response({ decode: decodeIssuesResponse })` : corps décodé champ par champ, dépôt déduit de `repository_url`.                                                                                                                                |
| Navigation             | `currentPageAtom` + `issueIdAtom`                           | `queryParams('navigation')` : `?issue=2` sur la même route ; Retour garde filtres et résultats, sans nouvelle requête.                                                                                                                        |
| Jeton GitHub           | `githubAuth` lu dans l'action `searchIssues` (non suivi)    | `state('githubAuth')` lu dans le `loader` : taper un jeton ne relance pas la recherche, comme en amont.                                                                                                                                       |
| Télémétrie             | `otel.withOTel({ kind: 'client' })` : un span par recherche | Journal « Recherches » : `on$(issues.events$, …)` dans l'insertion de `state('journal')` ; chaque exécution est « reçue », « échec », « annulée pendant la pause » ou « requête annulée en vol ».                                             |

## Avant / après

Extrait réel de [`model.ts`](https://github.com/reatom/reatom/blob/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search/src/components/search/model.ts#L22-L51) :

```text
export const issuesResource = computed(async () => {
  const query = issueQuery()

  if (!query) {
    return { items: [], total_count: 0, incomplete_results: false }
  }

  const filters = {
    query,
    state: issueState(),
    labels: issueLabels(),
    …
    page: issuePage(),
    perPage: issuePerPage(),
  }

  await wrap(sleep(250))

  return await wrap(searchIssues(filters))
}, 'issuesResource').extend(withAsyncData())
```

et de [`github.ts`](https://github.com/reatom/reatom/blob/e80ecdf7684277f8d0415e4e983971e23fc3967b/examples/react-search/src/api/github.ts#L111-L113) :

```text
const url = `https://api.github.com/search/issues?${params.toString()}`
const { token } = githubAuth()
const response = await fetchGithub(url, token, abortVar.get()?.signal)
```

Extrait réel du portage — [`issue-search.ts`](src/app/search-page/issue-search.ts) :

```text
const issues = yield* query('issues', {
  params: function* () {
    return yield* filters.request();
  },
  loader: function* ({ params, abortSignal }) {
    // `if (!query) return { items: [], total_count: 0, … }`: no pause.
    if (!params.query) return EMPTY_RESPONSE;
    // `await wrap(sleep(250))`: cancelled if the filters change meanwhile.
    yield* craftSleep(SEARCH_DEBOUNCE_MS, { owner: 'issue-search-pause' });
    // `await wrap(searchIssues(filters))`: aborted the same way.
    const { token } = yield* githubAuth();
    return yield* searchIssues({ filters: params, token }, abortSignal);
  },
}, function* ({ resource, exceptions }) { … errorMessage, items, showPagination … });

// Not upstream: a line per loader run, so the cancellations are visible.
yield* state('journal', NO_ATTEMPTS, function* ({ update, state: journal }) {
  yield* on$(issues.events$, function* (event) {
    const at = yield* CraftTemporalRuntime.now();
    const request = yield* filters.request();
    yield* update((current) =>
      recordAttempt(current, attemptNews(event, request, at), SEARCH_DEBOUNCE_MS));
  });
  …
});
```

La structure est la même : un calcul qui **lit** ses entrées (atomes / `params`), attend, puis appelle le réseau avec le signal d'annulation de **son** exécution. Reatom suit les dépendances lues dans le `computed` ; CraftTS les sépare : `params` dit **quand** relancer, le `loader` dit **comment** charger. Deux différences notables : les filtres vivent dans l'URL (la règle `prefer-route-query-params-for-filter-state` l'exige ; une recherche se partage par lien), et la décision « est-ce la même recherche ? » est explicite (`equal: sameSearch`) au lieu d'être implicite (l'atome changé ou non). Comptes : en amont 12 atomes + 1 `computed` async + 2 `computed` dérivés + 2 actions de navigation ; ici 2 `queryParams`, 2 `state`, 1 `query`, 14 `craftMethod`, 22 `craftComputed`, 1 `on$`, 0 opérateur d'anti-rebond.

## Ce que le portage démontre

- **Anti-rebond par annulation** : tapez `reatom` d'une traite. Une seule requête part (`q=reatom state:open`), 250 ms après la dernière frappe ; le journal montre cinq recherches « annulées pendant la pause ».
- **Abort en vol** : si un filtre change alors que la requête est partie (case « Closed » cochée pendant que GitHub répond), le `fetch` est abandonné (`requestfailed` dans Playwright, `signal.aborted` dans Vitest) et la nouvelle recherche part. Le journal note « requête annulée en vol (abort) ».
- **La réponse périmée n'apparaît jamais** : le test unitaire fait répondre le serveur abandonné après coup ; rien ne s'affiche. L'e2e libère la réponse « react (stale) » après l'abort : elle n'arrive pas à l'écran.
- **Erreur GitHub** : un 403 affiche `Error: API rate limit exceeded` (message du corps, comme `Object.assign(error, meta)`), et la frappe suivante relance normalement.
- **Pagination et retour** : « Next › » change `page` (nouvelle recherche) ; changer « Per page » revient à la page 1 ; ouvrir une issue (`?issue=2`) puis « ‹ Back to Search » retrouve les résultats **sans** nouvelle requête.

## Lancer et vérifier

Depuis la racine du dépôt (`unset NO_COLOR` si le terminal le définit) :

```sh
npx nx serve advent-07-reatom-issue-search  # http://localhost:4247/#/search (API GitHub réelle, 10 req/min sans jeton)
npx nx lint advent-07-reatom-issue-search  # ESLint --max-warnings 0
npx nx typecheck advent-07-reatom-issue-search
npx nx architecture advent-07-reatom-issue-search
npx nx test advent-07-reatom-issue-search
npx nx build advent-07-reatom-issue-search
npx nx e2e advent-07-reatom-issue-search
npx prettier --check 'apps/advent-07-reatom-issue-search/**/*.{ts,mjs,json,html,md}'
```

Tests unitaires (Vitest, jsdom) : 10 tests du domaine ([`github.spec.ts`](src/app/search-page/github.spec.ts) : qualificatifs `q` dans l'ordre amont, paramètres, en-têtes, décodage, codecs d'URL, `sameSearch`, libellés), 5 tests du journal ([`search-journal.spec.ts`](src/app/search-page/search-journal.spec.ts)), 7 tests de **la page montée** avec une horloge virtuelle et un `fetch` simulé dont le test décide les réponses ([`search-page.spec.ts`](src/app/search-page/search-page.spec.ts) : requête vide, anti-rebond, abort en vol + réponse périmée ignorée, filtre, erreur 403, pagination, détail et retour) et 1 test de stabilité de route. Trois parcours Playwright Chromium sur `vite preview`, l'API GitHub interceptée par `page.route` (aucun appel réseau réel) ; aucune erreur console. Les captures sont intégrées à l'[artefact](../../advent/artefacts/day-07.html).

## Limites

- **Pas d'appel réel en test** : unitaires et e2e simulent GitHub. L'app servie interroge la vraie API (limite de 10 recherches/minute sans jeton ; le champ « GitHub token » lève cette limite).
- **Interface simplifiée** : pas de Mantine. Les puces d'état deviennent des boutons radio, le multi-select des labels des cases à cocher, la pagination numérotée « ‹ Prev / Page n / m / Next › », l'avatar est une simple image. Pas de thème sombre, pas de tiroir mobile.
- **Pas de télémétrie OpenTelemetry** (bandeau de consentement GDPR, `withWebAnalytics`, `traceparent`) : remplacée par le journal visible.
- **`issuePage` démarre à 1** au lieu de 0 : à 0, l'amont affiche « Showing -9-0 of … » et aucune page n'est sélectionnée (bogue d'origine).
- **`issueMentions` et `issueSince`** n'ont pas de contrôle en amont ; ils restent à `''` (dans `DEFAULT_FILTERS`, hors URL).
- **Page de détail** : l'amont affiche des données factices ; le portage montre l'issue tirée des résultats courants (et « not in the current results » si l'URL vise une issue absente).
- **Première exécution non journalisée** : la `query` démarre (requête vide, sans appel) avant que le journal ne s'abonne à `events$`.

## Ce que les contrôles ont apporté

- **ESLint (`prefer-route-query-params-for-filter-state`)** : la première version gardait les filtres dans un `state`. La règle a demandé des `queryParams` : les filtres sont désormais dans l'URL, ce qui a ensuite imposé `queryParamsHandling: 'merge'` (sinon ouvrir une issue effaçait la recherche — trouvé par le test « Back ») et `replaceUrl: true` (une entrée d'historique par frappe sinon).
- **ESLint (`actions-only-from-gestures`, `no-sequential-primitive-actions`)** : le loader écrivait le journal (`journal.begin()`, `journal.sent()`…). Refusé : le journal est devenu une **réaction** de son propre `state` aux événements de la query (`on$(issues.events$, …)`), et le loader est redevenu la traduction exacte du `computed` amont.
- **ESLint (`on-only-in-insertions`)** : un `createCraftStream` qui s'abonnait à `events$` dans le corps du service a été refusé ; `on$` accepte directement `events$` (abonnement externe) et pilote un rappel générateur.
- **ESLint (`require-primitive-derived-property`)** : 15 `craftComputed` de service ne dépendaient que d'une primitive ; déplacés dans les insertions (`filters.isBlank`, `issues.items`, `journal.rows`…), les champs individuels viennent gratuitement de `queryParams` (`filters.query`, `filters.sort`…).
- **ESLint (`prefer-deep-yieldable-for-item`, `prefer-direct-yieldable-callback`, `no-ephemeral-template-form-state`)** : `deepYieldable(...)` pour lier `choice.checked` / `row.outcome` directement ; `click: IssueSearch.filters.nextPage` au lieu d'un générateur qui lisait la page dans le template.
- **ESLint (`prefer-craft-router-link`, `no-manual-craft-routing`)** : un lien `href: '#/issues/2'` a été refusé ; l'ouverture d'issue est un `button` qui appelle `navigation.open(number)`, comme l'`Anchor component="button"` amont.
- **Typecheck (`assertExhaustiveRouteExceptions`)** : la route doit traiter `GithubSearchFailed | HttpError | HttpResponseDecodeError`. Gestion `noop()` (la page affiche l'erreur elle-même) — voir ◆ REVIEW.
- **Architecture** : `folder-layout-placement` a regroupé domaine, service et style dans `search-page/` ; `route-needs-stability-test` a fait ajouter [`routes.spec.ts`](src/app/routes.spec.ts).
- **Tests** : l'option `equalParams: sameSearch` sur la query n'avait **aucun effet** (voir lacunes) — chaque frappe lançait deux exécutions, et ouvrir une issue relançait la recherche. Corrigé par `craftComputed('request', …, { equal: sameSearch })`.

## Lacunes CraftTS rencontrées

- **`equalParams` ignoré sans `identifier`.** Le type accepte `equalParams` sur toute `query` dont les params sont un objet, la doc dit « 'default' (strict equality) » pour une query sans identifiant, mais l'implémentation ne le transmet qu'à `resourceById` : sur une query simple, une fonction personnalisée est **silencieusement ignorée**. Soit la transmettre (`equal` des params dans `preservedResource` / `craftResource`), soit l'interdire au type.
- **`queryParams` remplace toute la query string par défaut.** Deux `queryParams` sur la même route s'effacent mutuellement sans `queryParamsHandling: 'merge'` ; un défaut `merge` (ou un avertissement quand deux primitives partagent une route) éviterait le piège.
- **Pas de phase dans `events$`.** Les événements d'une tentative sont `started` / `resolved` / `failed` ; une tentative remplacée n'émet rien. Pour distinguer « annulée pendant la pause » de « annulée en vol », le journal mesure le temps écoulé depuis `started` (exact avec l'horloge virtuelle, approché en réel). Un événement `cancelled` (avec la raison : nouveaux params, `cancelLoading`, destruction) rendrait le journal exact et simple.
- **Contrat d'exceptions de route pour une erreur affichée localement.** Une `query` dont le loader rend une `craftException` remonte ses codes au contrat de la page, même si la page les affiche (via `exceptions()`) et que rien ne se propage. Il faut trois handlers `noop()` à la route ; un moyen de déclarer « affiché par la page » (comme `catchNode` le fait pour un nœud) manque.
- **Pas d'anti-rebond déclaratif.** `craftSleep` dans le loader reproduit fidèlement l'amont, mais l'état « en pause » n'est pas observable (le loader est simplement `loading`). L'exemple `debounced-web-search` du dépôt sépare un `asyncProcess` d'anti-rebond et une `query` — ce qui, lui, n'annule **pas** la requête en vol avant la fin de la pause suivante.

## Points à discuter en review

- **◆ REVIEW — Filtres dans l'URL** (imposé par la lint) : écart assumé avec l'amont (atomes en mémoire). Avantage : partage par lien, Retour navigateur ; coût : deux `queryParams` à fusionner et `replaceUrl` pour ne pas polluer l'historique.
- **◆ REVIEW — Journal par temps écoulé** : `cancelledInPause` si la tentative est remplacée moins de 250 ms après son début, sinon `abortedInFlight`. Fiable en test (horloge virtuelle), approximatif à quelques ms près en réel.
- **◆ REVIEW — `noop()` pour les trois exceptions de route** : la page affiche `Error: …` et reste utilisable, comme l'amont. Alternative : `catchNode.exhaustive` sur la page, mais il remplacerait toute la page au lieu d'un message.
- **◆ REVIEW — `equal: sameSearch` sur `filters.request`** : contournement de `equalParams` ignoré ; à remplacer si la lib corrige `equalParams`.
- **◆ REVIEW — Détail d'issue sur la même route** (`?issue=`) plutôt qu'une route `issues/:number` : choisi pour garder la recherche (fournie par la page) et ses résultats au retour, comme les atomes globaux amont.
- **◆ REVIEW — Jeton lu dans le loader sans être un `param`** : fidèle (l'amont ne relance pas la recherche quand le jeton change) mais le jeton n'est pas dans le cache des params.
