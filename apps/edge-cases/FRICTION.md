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
| F-11 | Aucun blocage de navigation (équivalent de `useBlocker` / `beforeunload`) | BLOCK-01 (`it.todo`) | Garde `canDeactivate` maison (non disponible) : désactiver les liens | Primitive `navigationBlocker` couvrant Back et fermeture d’onglet |
| F-12 | Pas de restauration de scroll (fenêtre ni élément) | SCROLL-01 (`it.todo`) | Mémoriser `scrollY` par URL dans un service | Option de routeur `scrollRestoration` + `data-scroll-restoration-id` |
| F-13 | Pas de préchargement à l’intention (`preload="intent"`) | PRELOAD-01 (`it.todo`) | Appeler le loader au `mouseenter` à la main | Option de `CraftRouterLink` appelant le resolve, avec réutilisation du résultat |
| F-14 | Un seul ordre d’exécution des effets : pas de phases `pre` / `post` / `sync` | REACT-40 (sans test) | Ordonner par création | Option `flush` sur `craftWatch` |
| F-15 | Les `resolve` d’un parent puis de son enfant s’exécutent en cascade (enfant à +400 ms après le parent), pas en parallèle | LOAD-03 (`it.fails`) | Remonter le `resolve` de l’enfant dans le parent | Lancer tous les resolve de la branche concernée ensemble, comme les loaders TanStack |
| F-16 | Pas de garde `submitting` : un second `submit()` pendant l’envoi lance une seconde mutation | FORM-03 (`it.fails`) | Tester `isSubmitting` avant d’appeler `submit()` | Ignorer (ou attendre) un `submit()` quand une soumission est en cours |
| F-18 | Le handler d’exception de route ne reçoit pas l’URL visée (`CraftNavigation` ne porte que `extras`) : retour après connexion impossible proprement | KS-07 (`it.todo`) | Mémoriser l’URL visée dans un service avant la redirection | Exposer `attemptedUrl` dans le contexte du handler |
| F-19 | Un `craftResolve(function*(){…})` écrit en ligne dans `craftRoute` casse l’inférence (`pendingComponent` n’est plus reconnu, erreur déroutante `redirectTo` manquant) | KS (port) | Extraire le resolve dans une constante | Corriger l’inférence de `Def` (cf. commentaire sur `CraftRouteLoaderHelperConstraint`) |
| F-20 | Pas de rechargement périodique (`refetchInterval`) | ASYNC-15 (sans test) | `craftWatch` + `craftSleep` + `reload()` | Option `interval` sur `query` |
| F-21 | Pas de rechargement au retour de focus / à la reconnexion | ASYNC-16 (sans test) | Écouteurs `visibilitychange` / `online` appelant `reload()` | Gestionnaires de focus et de réseau injectables |
| F-22 | Pas de requête infinie / pagination cumulée | ASYNC-17 (sans test) | Cumuler dans un `state` | Primitive `infiniteQuery` |
| F-23 | Pas de file de mutations hors ligne | ASYNC-19 (sans test) | — | Mode réseau pour `mutation` |
| F-24 | Pas de middleware de recherche (conserver/retirer des paramètres d’URL) | ROUTE-06 (sans test) | Réécrire les paramètres dans chaque lien | `retainSearchParams` / `stripSearchParams` |

## Surprises (comportements corrects mais à connaître)

- Le format persisté de `insertStoragePersister` est `{queryValue, timestamp}`, pas la valeur nue : les assertions TodoMVC sur le stockage en tiennent compte.
- `ifNode` n’accepte pas un simple `() => boolean`, il faut un générateur (voir « Choix assumés »).
- Certains noms d’inputs sont réservés (`id`) : utiliser `userId` (voir « Choix assumés »).
- Les noms de composants doivent être uniques par processus : les helpers de test mémorisent leurs composants.
- `craftRoute` n’accepte pas de clé `component` : il faut `...loadCraftComponent(...)`.
- Une route avec `:param` exige `pathParams: { param: pathParams('param') }`.
- `forNode` sur une source `any` : les items sont `any` (corrigé : ils étaient `unknown`, ce qui obligeait à annoter `(row: any)`).
- Pas d’autofocus ni de `ref` : une directive (`craftNodeDirective`) est nécessaire.
- Le résultat de `craftRoutes('x', …)` s’appelle `xRoutes`.

## Choix assumés (volontaires, ne pas « corriger »)

- **F-17 — pas de valeur littérale pour un input de composant** (TYPE-08 ✅). Un `Input<T>` est un lecteur `Yieldable` : c’est le contrat de réactivité explicite de Craft (le composant lit `yield* input.x()`, l’appelant passe un lecteur de primitive ou `() => valeur`). Une valeur nue serait indiscernable d’une lecture non suivie. `libs/component/src/lib/types.spec.ts` l’affirme (« Input props remain accessors at the call-site », « requires component inputs to use reactive Input readers ») et la preuve `@ts-expect-error` de TYPE-08 la verrouille. Pour une valeur constante : `name: () => 'Ada'`.
- **`ifNode` exige un générateur, pas `() => boolean`.** La condition est lue par le moteur réactif, qui ne suit que les lectures faites par `yield*` : une fonction ordinaire ne déclarerait aucune dépendance et la branche ne se mettrait jamais à jour (cf. `apps/docs/guide/components/fine-grained-reactivity.md`, surcharge nommée `ifNode('nom', () => lecteur(), …)`). Écrire `ifNode('shown', function* () { return shown(); }, …)` ou passer directement un lecteur nommé.
- **Noms d’inputs réservés (`id`, `title`, `class`, `slot`, `data-*`, `aria-*`, événements…).** Ces clés sont les propriétés d’hôte qu’un appel de composant transmet à son élément racine (`HOST_PROPERTY_NAME_LIST`), documentées dans `apps/docs/guide/components/customization.md` et vérifiées par la règle ESLint `craft-ts/no-reserved-component-input-name`. Utiliser `userId`, `titleText`…
