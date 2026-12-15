# FRICTION — ce qui manque à CraftTS, révélé par les cas limites

Même principe que le `FRICTION.md` de sigil : on note ce qui manque, le contournement local, et le changement de framework qui supprimerait le contournement. Aucun fichier de `libs/*` n’a été modifié pour faire passer un test : chaque écart est un test `it.fails` / `it.todo` (cf. [CATALOG.md](./CATALOG.md)).

## Manques

| Id | Manque | Test(s) | Contournement local | Changement de framework |
|---|---|---|---|---|
| F-01 | Le noyau n’a pas d’arbre d’ownership : un `craftWatch` créé dans un autre n’est pas détruit au rejeu du parent (fuite d’effets) | REACT-29 (`it.fails`), REACT-41 | Garder le handle `{destroy}` et le détruire à la main dans le nettoyage | Rattacher chaque watcher créé pendant une exécution au watcher actif, détruit à son rejeu |
| F-02 | Un `batch` qui ré-écrit la valeur d’origine republie quand même | REACT-17 (`it.fails`) | Comparer avant d’écrire | Au flush, ne notifier que les sources dont la valeur finale diffère de la valeur initiale |
| F-03 | Un watcher qui lance interrompt le flush : les suivants ne tournent pas, et lui-même ne se rejoue pas | REACT-28 (`it.fails`) | `try/catch` dans chaque effet | Isoler chaque effet ; agréger les erreurs et les relancer après le flush |
| F-04 | Un effet dont la première exécution lance reste abonné sans handle | REACT-30 (`it.fails`) | Idem F-03 | Ne pas conserver les dépendances d’une première exécution en échec, ou renvoyer le handle quand même |
| F-05 | Création de liste non linéaire : 1 k ≈ 0,1 s, 10 k ≈ 12 s (jsdom) ; ×5 de données ≈ ×12 de temps | LIST-07 (`it.fails`) | Paginer / limiter le nombre de lignes | Profiler `forNode` à la création (insertion une à une ?) et insérer par lots via un fragment |
| F-06 | Aucune gestion de la composition IME : la valeur est réécrite en pleine composition | INPUT-05 (`it.fails`) | Ne pas transformer la saisie dans le handler | Ignorer le resync de `value` entre `compositionstart` et `compositionend` |
| F-07 | Pas de resynchronisation du DOM quand l’état reste identique : une saisie refusée par le handler (ou une case décochée) reste affichée | INPUT-04, INPUT-06 (`it.fails`) | Écrire `el.value = …` à la main dans le handler | Après chaque événement `input`/`change`, réappliquer la propriété contrôlée même si le signal n’a pas changé |
| F-08 | `<select value>` posé avant l’existence des `<option>` rendues après coup, jamais réappliqué | INPUT-08 (`it.fails`) | Rendre les options avant, ou poser `selected` par option | Réappliquer `value` après l’insertion des enfants |
| F-09 | Les handlers d’événements ne groupent pas leurs écritures : deux écritures = deux rendus | EVENT-07 (`it.fails`) | Envelopper manuellement dans `ɵcraftBatch` (interne) ou regrouper en un seul signal | Exécuter chaque handler DOM dans un batch |
| F-10 | Pas de cache en mémoire par clé ni de `staleTime` : A → B → A recharge A (seul `insertStoragePersister` a `staleTime`/`cacheTime`) | ASYNC-14 (`it.fails`), ASYNC-18 | Persister (`insertStoragePersister`) ou mémoïser dans un service | Cache de requêtes indexé par paramètres, avec `staleTime`/`gcTime` |
| F-14 | Un seul ordre d’exécution des effets : pas de phases `pre` / `post` / `sync` | REACT-40 (sans test) | Ordonner par création | Option `flush` sur `craftWatch` |
| F-16 | Pas de garde `submitting` : un second `submit()` pendant l’envoi lance une seconde mutation | FORM-03 (`it.fails`) | Tester `isSubmitting` avant d’appeler `submit()` | Ignorer (ou attendre) un `submit()` quand une soumission est en cours |
| F-17 | Une valeur littérale ne se passe pas à un input de composant : il faut un `Yieldable` (`() => 'x'`) | TYPE-08 (🟡) | Envelopper : `() => valeur` | Accepter `T \| Yieldable<[], T>` côté appelant |
| F-20 | Pas de rechargement périodique (`refetchInterval`) | ASYNC-15 (sans test) | `craftWatch` + `craftSleep` + `reload()` | Option `interval` sur `query` |
| F-21 | Pas de rechargement au retour de focus / à la reconnexion | ASYNC-16 (sans test) | Écouteurs `visibilitychange` / `online` appelant `reload()` | Gestionnaires de focus et de réseau injectables |
| F-22 | Pas de requête infinie / pagination cumulée | ASYNC-17 (sans test) | Cumuler dans un `state` | Primitive `infiniteQuery` |
| F-23 | Pas de file de mutations hors ligne | ASYNC-19 (sans test) | — | Mode réseau pour `mutation` |

## Corrigés

| Id | Manque | Correctif (framework) | Test(s) |
|---|---|---|---|
| F-18 | Le handler d’exception de route ne recevait pas l’URL visée | `attemptedUrl` dans le contexte du handler (`craftExceptionHandler(function* ({ attemptedUrl, redirectUrl }) { return redirectUrl('/login?redirect=' + encodeURIComponent(attemptedUrl)); })`) | KS-07, `craft-guard-runtime.spec.ts` |
| F-19 | Un `craftResolve(function*(){…})` écrit en ligne dans `craftRoute` effondrait l’inférence de `Def` (`pendingComponent` rejeté comme propriété inconnue) | `craftResolve` renvoie `NoInfer<CraftResolveResultFn<Fn>>` : le type de retour contextuel (`resolve?: CraftRouteResolve` de la contrainte) ne participe plus à l’inférence | `craft-resolve.spec.ts`, port kitchen-sink (resolve en ligne) |
| F-15 | Les `resolve` d’un parent puis de son enfant s’exécutaient en cascade : l’outlet enfant n’existe qu’une fois le parent affiché | Dès que les guards du parent passent, l’outlet démarre les chaînes (guard + resolve) des descendants qui ont un `resolve` ; l’outlet enfant adopte leur résultat (rejoué s’il a échoué, p. ex. providers du composant parent absents). Opt-out déclaratif : `resolveAfterParent: true` sur la route enfant. Aucune dépendance explicite parent→enfant n’existait dans l’API (le `resolve` ne reçoit que `(route, state)`) : l’opt-out la rend explicite | `libs/component/src/lib/craft-router-outlet-nested-resolve.spec.ts`, LOAD-03 |
| F-24 | Pas de middleware de recherche (conserver/retirer des paramètres d’URL) | Champs de route déclaratifs : `retainSearchParams: ['theme']` (ou `true`) reprend l’URL courante pour les liens/`navigate`/`createUrlTree` visant la route ; `stripSearchParams: ['debug']` ou `{ page: 1 }` (retire si égal au défaut). Cumulés des parents vers l’enfant ; ordre fixe retain puis strip | ROUTE-06, `craft-router-search-middleware.spec.ts` |
| F-11 | Aucun blocage de navigation (équivalent de `useBlocker` / `beforeunload`) | `router.block({ when: () => dirty() })` (service `CraftRouter`) retient liens, `navigate`, Back/Forward et, par défaut, la fermeture d’onglet (`beforeunload`) ; le handle expose `status()`, `next()`, `proceed()`, `reset()` et se libère avec le composant. Back/Forward : le mouvement du navigateur est annulé en remettant l’entrée courante (`history.intercept`) ; `proceed()` navigue ensuite vers l’URL retenue comme nouvelle entrée | BLOCK-01, `craft-navigation-blocker.spec.ts` |
| F-13 | Pas de préchargement à l’intention (`preload="intent"`) | Option du lien : `CraftRouterLink({ to, preload: 'intent' \| 'render', preloadDelay })` → `router.preload(url)` démarre les chaînes guard + resolve de la branche visée (mêmes injecteurs que les outlets) et la navigation qui suit adopte le résultat (une fois, pour la même URL, 30 s max) | PRELOAD-01, `craft-router-preload.spec.ts` |
| F-12 | Pas de restauration de scroll (fenêtre ni élément) | Fonctionnalité de routeur `provideCraftRouter(routes, withScrollRestoration())` : positions mémorisées par URL (fenêtre + éléments `data-scroll-restoration-id`), rendues au Back/Forward une fois la route activée ; une nouvelle navigation vers un autre chemin remonte en haut (ou vers la cible du `#hash`), un simple changement de search conserve le scroll. Mémoire seulement (pas de `sessionStorage`) | SCROLL-01, `craft-scroll-restoration.spec.ts` |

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
- Un enfant écrit en ligne (`craftRoute('p', { children: [craftRoute('c', { resolve })] })`) n’est pas compilé : ses `canActivate` / `resolve` sont ignorés, et l’outlet enfant retombe sur `match.data` fusionné, donc rejoue la chaîne **du parent** (c’est ce qui produisait la « cascade » de LOAD-03). Il faut `children: childRoutes.toRoutes()` (un `craftRoutes` par niveau). Proposition : compiler les enfants inline avec `craftRoute` (ou lever une erreur) et ne plus retomber sur `match.data` pour lire le meta (`craft-router-outlet.ts`, `activated.route.data ?? activated.data`).
