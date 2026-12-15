# Jour 03 — Effector « react-and-ts » (chat) → CraftTS

[Exemple officiel Effector `examples/react-and-ts`](https://github.com/effector/effector/tree/351d503b3461731c2eee7d8719d9925fbfd1ebe3/examples/react-and-ts), commit `351d503b3461731c2eee7d8719d9925fbfd1ebe3` (dépôt `effector/effector`). La [licence MIT](LICENSE.upstream) est reproduite intégralement. Le modèle porté est [`pages/chat/model.ts`](https://github.com/effector/effector/blob/351d503b3461731c2eee7d8719d9925fbfd1ebe3/examples/react-and-ts/src/pages/chat/model.ts), avec ses effets [`shared/api/message.ts`](https://github.com/effector/effector/blob/351d503b3461731c2eee7d8719d9925fbfd1ebe3/examples/react-and-ts/src/shared/api/message.ts) et [`shared/api/session.ts`](https://github.com/effector/effector/blob/351d503b3461731c2eee7d8719d9925fbfd1ebe3/examples/react-and-ts/src/shared/api/session.ts).

C'est l'application de démonstration de la doc Effector : un chat dont l'historique et la session sont persistés dans le `localStorage`, derrière six effets qui attendent chacun une **latence aléatoire** (0–1,5 s). L'intérêt n'est pas le chat mais l'**orchestration d'effets** : au montage, deux chargements partent en parallèle ; l'envoi et la suppression s'appuient eux-mêmes sur `messagesLoadFx` ; les stores réagissent aux issues des effets (`doneData`, `done`, `fail`, `finally`, `pending`) via `sample` et `.on`. Le texte en cours est vidé au départ de l'envoi et **réécrit si l'envoi échoue**.

| Amont → portage                  | Effector                                                                                                     | CraftTS                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modèle                           | Événements, stores et `sample` au niveau module (`model.ts`, `entities/session`)                             | `craftService('ChatModel', toProvide)` fourni par la page : son cycle de vie remplace `pageMounted`.                                                             |
| `pageMounted` → deux chargements | `sample({ clock: pageMounted, target: [messagesLoadFx, sessionLoadFx] })`                                    | Deux `query` (`messages`, `session`) à params constants, chargées en parallèle à la création du service.                                                         |
| Effets                           | `createEffect(async …)` + `wait()` (`setTimeout` + `Math.random`)                                            | `mutation` (`login`, `logout`, `send`, `remove`) dont les loaders sont des générateurs (`chat-backend.ts`) : `craftSleep`, `CraftRandomRuntime`, `LocalStorage`. |
| `$messages`                      | `.on(messagesLoadFx.doneData)`, `.on(messageSendFx.doneData)`, `.on(messageDeleteFx.done)`                   | La `query` elle-même + `insertReactOnMutation(send \| remove, { update })` : elle prend l'historique que l'écriture a enregistré.                                |
| `$session`, `$isLogged`          | `sample` vers `$session` sur `sessionCreateFx.doneData`, `.fail`, `sessionDeleteFx.finally` ; `$session.map` | `query('session')` + `insertReactOnMutation(login \| logout)` ; `loggedIn` et `userName` sont des `craftComputed`.                                               |
| Envoi                            | `merge([messageEnterPressed, messageSendClicked])` puis `sample({ source, filter })`                         | Un `form` natif (Entrée et bouton soumettent) + `insertFormSubmit(send)` ; l'auteur absent est une exception `NOT_LOGGED_IN` du loader.                          |
| Brouillon `$messageText`         | Vidé par `.on(messageSendFx)`, réécrit par `sample({ clock: fx.fail })`                                      | `state('composer')` + `insertForm` ; `insertStateReactOnMutation(send, { update: () => '' })` le vide **au succès**.                                             |
| `pending`                        | `$messageSending`, `$messageDeleting`                                                                        | `send.isLoading`, `remove.isLoading` (bouton « Envoi… », champ en lecture seule, tous les « Supprimer » verrouillés).                                            |
| Échec d'écriture                 | « `saveHistory` and `loadHistory` can throw exceptions » (non déclenchable)                                  | Case « Simuler un stockage plein » : les loaders lèvent `STORAGE_FULL` via un garde `craftGen`, exposé par `send.hasException` / `remove.hasException`.          |

## Avant / après

Extrait réel de [`model.ts`](https://github.com/effector/effector/blob/351d503b3461731c2eee7d8719d9925fbfd1ebe3/examples/react-and-ts/src/pages/chat/model.ts) :

```text
sample({
  clock: messageSend,
  source: { author: $session, text: $messageText },
  filter: (form): form is { author: Session; text: string } => {
    return form.author !== null;
  },
  target: messageApi.messageSendFx,
});

$messages.on(messageApi.messageSendFx.doneData, (messages, newMessage) => [
  ...messages,
  newMessage,
]);

$messageText.on(messageSendFx, () => "");

// If message sending is failed, just restore the message
sample({
  clock: messageSendFx.fail,
  fn: ({ params }) => params.text,
  target: $messageText,
});
```

Extraits réels du portage — [`chat-model.ts`](src/app/chat-page/chat-model.ts) :

```text
yield* query('messages', {
    params: () => 'stored-history',
    loader: function* () {
      return yield* loadHistory();
    },
    defaultValue: NO_MESSAGES,
  },
  insertQueryPipe(
    insertReactOnMutation(send, {
      update: ({ mutationResource, queryResource }) =>
        mutationResource.value() ?? queryResource.value() ?? NO_MESSAGES,
    }),
    …
  ),
);

yield* state('composer', '', insertStatePipe(
  insertForm(insertFormSubmit(send)),
  insertStateReactOnMutation(send, { update: () => '' }),
));
```

et de [`chat-backend.ts`](src/app/chat-page/chat-backend.ts), où l'effet devient un générateur :

```text
export function* sendMessage({ text, author, storageFull }: SendMessage) {
  const clock = yield* CraftTemporalRuntime();
  const message: Message = {
    id: yield* newOid(),
    author: yield* requireAuthor(author),
    timestamp: clock.dateNow(),
    text,
  };
  const history = yield* loadHistory();
  yield* ensureWritable(storageFull);
  const saved = appendMessage(history, message);
  yield* saveHistory(saved);
  yield* wait();
  return saved;
}
```

Effector répartit la logique entre des `sample` qui **poussent** les résultats vers les stores ; CraftTS la range dans les valeurs qui **déclarent** de quoi elles dépendent (la query dit comment chaque mutation la change, le brouillon dit quand il se vide). Comptes : en amont 7 événements, 5 stores (dont 2 dérivés), 6 effets, 9 `sample` et 6 `.on` ; ici 2 `query`, 4 `mutation`, 2 `state`, 5 `craftComputed` et 5 réactions déclarées (`insertReactOnMutation` ×4, `insertStateReactOnMutation` ×1).

## Ce que le portage démontre

- **Chargements parallèles et persistance** : au premier affichage, « Chargement de l'historique… » puis la liste ; la session réapparaît après sa propre latence. Après un rechargement, session et historique reviennent du `localStorage`.
- **Effets composés** : un envoi attend deux latences (celle du chargement interne de l'historique, puis la sienne), une suppression aussi. Pendant ce temps, « Envoi… » / « Suppression… » et les verrous suivent `isLoading`.
- **Échec sans perte** : stockage plein coché, un envoi échoue après sa latence, rien n'est ajouté, le texte est toujours dans le champ et une alerte l'explique ; décoché, Entrée renvoie le même texte et le champ se vide.
- **Hasard et horloge injectés** : identifiants Mongo-like, noms Star Wars et latences passent par `CraftRandomRuntime` / `CraftTemporalRuntime`, rejouables par une session enregistrée.

## Lancer et vérifier

Depuis la racine du dépôt (`unset NO_COLOR` si le terminal le définit) :

```sh
npx nx serve advent-03-effector-chat  # http://localhost:4243/#/chat
npx nx lint advent-03-effector-chat  # ESLint --max-warnings 0
npx nx typecheck advent-03-effector-chat
npx nx architecture advent-03-effector-chat
npx nx test advent-03-effector-chat
npx nx build advent-03-effector-chat
npx nx e2e advent-03-effector-chat
npx prettier --check 'apps/advent-03-effector-chat/**/*.{ts,mjs,json,html,md}'
```

Trois parcours Playwright Chromium (sur `vite preview`, latences réelles) : envoi par Entrée puis par bouton, persistance après rechargement ; stockage plein (texte conservé, suppression refusée, renvoi réussi) ; suppression avec tous les boutons verrouillés, déconnexion persistée. Aucun message d'erreur console. Les captures sont intégrées à l'[artefact](../../advent/artefacts/day-03.html). Le serveur MCP `page` n'était pas connecté : la vérification visuelle repose sur les captures Playwright.

## Limites

- **Un seul envoi à la fois.** Effector laisse Entrée relancer `messageSendFx` pendant un envoi (seul le bouton est désactivé) et les deux effets courent en parallèle. Une `mutation` sans `identifier` remplace sa requête en cours : le champ est donc en lecture seule et le bouton désactivé pendant l'envoi.
- **Pas de rafraîchissement intermédiaire.** Upstream, le `messagesLoadFx` appelé _dans_ un envoi met aussi `$messages` à jour avant la fin de l'envoi ; ici la liste prend l'historique enregistré à la fin de l'écriture. L'état final est le même (y compris les messages d'un autre onglet).
- **Noms** : 16 noms du dictionnaire `starWars` de `unique-names-generator` au lieu du dictionnaire complet. Les identifiants gardent le format de `createOid`.
- **Échec simulé** : la case « stockage plein » n'existe pas en amont, où le chemin d'échec n'est atteignable qu'avec un `localStorage` réellement plein.

## Ce que les contrôles ont apporté

- **Typecheck.** Un loader générateur qui `return craftException(...)` ne compile pas (aucune surcharge de `mutation`) ; un garde `craftGen` (`ensureWritable`, `requireAuthor`) appelé par `yield*` court-circuite le loader et type l'exception. Le contexte d'insertion d'une mutation n'expose ni `hasException` ni `exceptions` : les messages d'échec sont passés dans le template, conditionnés par `send.hasException`. `@craft-ts/style` ne couvre pas `overflow` : la liste n'a pas de hauteur max défilante.
- **Typecheck de la route.** `assertExhaustiveRouteExceptions` a exigé des handlers pour `STORAGE_FULL` et `NOT_LOGGED_IN` : voir la première lacune ci-dessous. L'autofix `global-exception-registry-match` a ajouté le registre mais pas l'import de `CraftRouteExceptionType` (ajouté à la main).
- **ESLint.** `no-type-assertions-in-craft-code` a refusé trois `as const` (tableau de noms, axe `data-messageMine`, table de correspondance) : types déclarés à la place.
- **Architecture.** Verte du premier coup : `insertFormSubmit` + bouton `type: 'submit'` satisfont la contrainte « formulaire adossé à une mutation ».

## Lacunes CraftTS rencontrées

- **Exceptions de loader comptées comme exceptions d'initialisation du service.** `ProviderExceptions` lit tout le `yielded` du service, y compris celui des loaders de ses mutations. Une exception qui ne peut surgir qu'au `mutate` (`STORAGE_FULL`) remonte donc dans `ComponentDepsOf` de la page et la route doit la traiter (`globalError()` jamais atteint). La démo `pending-node-exception-demo` a le même contournement (`INVOICE_REJECTED`). Repro minimale : un service `toProvide` avec une mutation dont le loader fait `yield* guard()` (`craftGen` renvoyant `craftException`) ; `ComponentInitializationExceptionsOf` du composant qui le fournit vaut le code du garde.
- **Pas de réaction d'état à l'échec d'une mutation.** `insertStateReactOnMutation` ne réagit qu'aux succès. L'équivalent de `sample({ clock: fx.fail, fn: ({ params }) => params.text, target: $messageText })` n'existe pas ; le portage contourne en ne vidant le brouillon qu'au succès (même état final).
- **Loader générateur et `craftException`.** Le `return craftException(...)` d'un loader générateur casse l'inférence de `mutation` (il faut un `craftGen`), alors que la doc le montre avec un loader `async`.

## Points à discuter en review

- **◆ REVIEW — Brouillon vidé au succès, pas au départ.** Visible pendant l'envoi : Effector montre un champ vide (on peut taper le message suivant), le portage garde le texte en lecture seule. États finaux identiques en succès et en échec. Si l'on veut la fidélité stricte, il faudrait un `insertStateReactOnMutation` sur « loading » et « exception ».
- **◆ REVIEW — Handlers de route « morts »** pour `STORAGE_FULL` / `NOT_LOGGED_IN` (voir lacune 1).
- **◆ REVIEW — `query` à params constants** (`'stored-history'`, `'stored-session'`) pour dire « charger une fois au montage ». Un `pageMounted` explicite n'aurait pas de sens en CraftTS, mais la constante reste un artifice.
- **◆ REVIEW — Session en `query` avec `undefined` pour « déconnecté ».** `logout` fait `update: () => undefined`, ce qui confond « pas de session » et « pas encore chargé » (comme `$session = null` en amont, qui affiche aussi le formulaire de connexion pendant le chargement).
- **◆ REVIEW — Un envoi à la fois** (voir Limites) : une `mutation` groupée par `identifier` rendrait les envois concurrents, au prix d'un `filter` obligatoire sur chaque réaction et d'un « en cours » agrégé.
