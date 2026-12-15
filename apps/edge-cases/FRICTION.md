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
| F-11 | Aucun blocage de navigation (équivalent de `useBlocker` / `beforeunload`) | BLOCK-01 (`it.todo`) | Garde `canDeactivate` maison (non disponible) : désactiver les liens | Primitive `navigationBlocker` couvrant Back et fermeture d’onglet |
| F-12 | Pas de restauration de scroll (fenêtre ni élément) | SCROLL-01 (`it.todo`) | Mémoriser `scrollY` par URL dans un service | Option de routeur `scrollRestoration` + `data-scroll-restoration-id` |
| F-13 | Pas de préchargement à l’intention (`preload="intent"`) | PRELOAD-01 (`it.todo`) | Appeler le loader au `mouseenter` à la main | Option de `CraftRouterLink` appelant le resolve, avec réutilisation du résultat |
| F-14 | Un seul ordre d’exécution des effets : pas de phases `pre` / `post` / `sync` | REACT-40 (sans test) | Ordonner par création | Option `flush` sur `craftWatch` |
| F-15 | Les `resolve` d’un parent puis de son enfant s’exécutent en cascade (enfant à +400 ms après le parent), pas en parallèle | LOAD-03 (`it.fails`) | Remonter le `resolve` de l’enfant dans le parent | Lancer tous les resolve de la branche concernée ensemble, comme les loaders TanStack |
| F-17 | Une valeur littérale ne se passe pas à un input de composant : il faut un `Yieldable` (`() => 'x'`) | TYPE-08 (🟡) | Envelopper : `() => valeur` | Accepter `T \| Yieldable<[], T>` côté appelant |
| F-18 | Le handler d’exception de route ne reçoit pas l’URL visée (`CraftNavigation` ne porte que `extras`) : retour après connexion impossible proprement | KS-07 (`it.todo`) | Mémoriser l’URL visée dans un service avant la redirection | Exposer `attemptedUrl` dans le contexte du handler |
| F-19 | Un `craftResolve(function*(){…})` écrit en ligne dans `craftRoute` casse l’inférence (`pendingComponent` n’est plus reconnu, erreur déroutante `redirectTo` manquant) | KS (port) | Extraire le resolve dans une constante | Corriger l’inférence de `Def` (cf. commentaire sur `CraftRouteLoaderHelperConstraint`) |
| F-21 | Rechargement à la reconnexion : `insertReloadOnFocus` couvre le focus (via `BrowserWindow`, injectable), mais pas `online` ni `visibilitychange` | ASYNC-16 (sans test) | Écouteur `online` appelant `reload()` | Ajouter `onOnline` à `BrowserWindowServiceApi` + `insertReloadOnReconnect` (voir proposition ci-dessous) |
| F-22 | Pas de requête infinie / pagination cumulée | ASYNC-17 (sans test) | Cumuler dans un `state` | Primitive `infiniteQuery` |
| F-23 | Pas de file de mutations hors ligne | ASYNC-19 (sans test) | — | Mode réseau pour `mutation` |
| F-24 | Pas de middleware de recherche (conserver/retirer des paramètres d’URL) | ROUTE-06 (sans test) | Réécrire les paramètres dans chaque lien | `retainSearchParams` / `stripSearchParams` |

## Corrigés

| Id | Écart | Correctif | Test(s) |
|---|---|---|---|
| F-10 | A → B → A recharge A ; pas de `staleTime` / `gcTime` en mémoire | Faux écart pour A → B → A : une query avec `identifier` garde déjà une entrée par clé. Ce qui manquait vraiment : `staleTime`/`gcTime` en mémoire (seul `insertStoragePersister` en avait, et seulement à la restauration au montage). Ajout de `insertQueryCache({ staleTime, gcTime })` | ASYNC-14, ASYNC-18 ; `insert-query-cache.spec.ts` |
| F-16 | Un second `submit()` pendant l’envoi lançait une seconde mutation | `insertFormSubmit(mutation, { concurrency: 'exhaust' \| 'switch' })`, `'exhaust'` par défaut | FORM-03 ; `insert-form-submit.spec.ts` |
| F-20 | Pas de `refetchInterval` | `insertReloadInterval(ms)` | ASYNC-15 ; `insert-reload-interval.spec.ts` |

### F-10 en détail (avant / après)

```ts
// Avant (une seule entrée, chaque changement de params recharge ; A → B → A = 3 appels)
query('user', { params: () => id(), loader });

// Après : une entrée par clé (déjà le cas avec `identifier`) + politique mémoire
query(
  'user',
  { params: () => id(), identifier: (p) => p, loader },
  insertQueryCache({ staleTime: 60_000, gcTime: 5 * 60_000 }),
); // A → B → A = 2 appels dans la fenêtre staleTime ; au-delà, A est affiché puis rechargé (SWR)
```

### F-16 en détail (avant / après)

```ts
// Avant : `if (!form.submitting()) form.submit()` dans chaque appelant
// Après (déclaratif ; `'exhaust'` par défaut : un submit() en cours d’envoi est ignoré)
insertFormSubmit(updateUser);                        // exhaust
insertFormSubmit(updateUser, { concurrency: 'switch' }); // l’ancien comportement : relance la mutation
```

`exhaust` est le défaut car un double clic ne doit pas écrire deux fois ; `switch` reprend le vocabulaire RxJS pour le cas « la dernière saisie gagne ». Il n’existait pas de notion de concurrence sur `mutation`/`asyncProcess` à réutiliser.

### F-20

```ts
query('todos', { params: () => 'all', loader }, insertReloadInterval(30_000));
```

## Faux écarts

- F-10 (partie A → B → A) : une `query` avec `identifier` garde une entrée par clé en mémoire ; ASYNC-14 était mal écrit (query sans `identifier`, donc un seul slot). `insertStoragePersister` n’est pas nécessaire en mémoire.
- F-21 (focus) : `insertReloadOnFocus` existe déjà.

## Propositions (non implémentées)

- **F-21 reconnexion** : `BrowserWindowServiceApi` n’a que `onFocus`.
  ```ts
  // Avant
  window.addEventListener('online', () => reload());
  // Après
  query('todos', { params, loader }, insertReloadOnFocus, insertReloadOnReconnect);
  ```
  Demande d’ajouter `onOnline` au service injectable (et à ses doublures de test), donc touche un contrat partagé.
- **F-22 `infiniteQuery`** : primitive à part entière (pages cumulées, `fetchNextPage`, `hasNextPage`) ; trop large pour une insertion.
  ```ts
  // Après (proposition)
  infiniteQuery('feed', { initialParam: 0, loader: ({ param }) => fetchPage(param), nextParam: (page) => page.next });
  // feed.pages(), feed.fetchNextPage(), feed.hasNextPage()
  ```
- **F-23 file hors ligne** : `mutation('save', { method, loader }, insertOfflineQueue({ persist: ... }))` — suspend la mutation sans réseau, la rejoue à la reconnexion ; dépend de F-21 (`onOnline`) et de la persistance des paramètres.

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
