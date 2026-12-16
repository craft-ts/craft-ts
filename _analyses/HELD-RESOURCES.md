# Ressources possédées : faut-il une API pour acquérir et libérer ?

Base : `main` = `7e503680`. Aucun code de production modifié.
Tout ce qui n'a pas été établi par exécution ou par lecture directe du code porte `[non vérifié]`.
« Lu » = lu dans le code de `7e503680`. « Exécuté » = sonde Vitest jetable, retirée ensuite.

## Résumé

- **Pas de nouvelle API.** Pour ce qui est acquis par un loader, le mécanisme existe déjà et il est public : le `abortSignal` du loader est aborté à la destruction, au changement de paramètres, au `reload`, au `cancelLoading` et au `set`, **même après que le chargement a réussi**.
- **La cabine photo, telle qu'écrite, ne libère jamais la caméra**, pas même pendant le chargement : dans un loader générateur, le code après `await` n'est pas rejoué une fois le signal aborté. Le `if (abortSignal.aborted) stopStream(stream)` est du code mort.
- La correction tient en une ligne : **enregistrer la libération sur la promesse, avant de l'attendre**.
- Sur `main`, **1 site applicatif** possède une ressource sans libération garantie (sans fuite visible), plus le témoin hors `main` (la caméra). C'est trop faible pour élargir la surface d'API.
- Un défaut distinct a été trouvé en chemin : un `query` déclaré directement dans la fabrique d'un composant se recrée à chaque résolution (jsdom).

## 1. Les deux faits de départ

| Affirmation | Verdict |
| --- | --- |
| Le mécanisme de libération existe dans le noyau et `DestroyRef` est exporté | **Confirmé** (`libs/core/src/index.ts:447`), avec une réserve : voir §3. |
| L'index n'exporte que trois `insert*` | **Infirmé.** Il en exporte **35**. |

Les 35 ont été établis avec l'API du compilateur TypeScript (`checker.getExportsOfModule` sur `libs/core/src/index.ts`). Les `export * from` étaient invisibles à une recherche de texte.

```
insertAsyncProcessPipe insertAsyncProcessSelect insertByIdentifierQuery insertCumulativePages
insertDeepYieldable insertDeepYieldableValue insertDeferWhenOffline insertEntities insertForm
insertFormAttributes insertFormSchema insertFormSubmit insertMutationPipe insertMutationSelect
insertNoopTypingAnchor insertPaginationPlaceholderData insertQueryCache insertQueryParamsPipe
insertQueryPipe insertQueryPrefetch insertQuerySelect insertReactOnMutation insertReactOnQuery
insertReloadInterval insertReloadOn insertReloadOnFocus insertReloadOnReconnect
insertReloadOnVisible insertSelect insertSelectFormTree insertSelectResource
insertStateMachinePipe insertStatePipe insertStateReactOnMutation insertSubFormField
```

Aucune ne libère la **valeur** chargée. Les politiques de rechargement libèrent leurs propres écouteurs et minuteurs.

## 2. Inventaire

### Méthode

Analyse de l'AST TypeScript de tous les `.ts/.tsx/.js/.mjs/.cjs` de `main`, hors `apps/advent-*`, `.d.ts` et `.references/` (effect-ts vendoré). Seuls les **appels d'acquisition** comptent : `new WebSocket|WebSocketServer|EventSource|Worker|SharedWorker|MutationObserver|IntersectionObserver|ResizeObserver|PerformanceObserver|BroadcastChannel|…`, `setInterval`, `createObjectURL`, `locks.request`, `getUserMedia`, `watchPosition`, et `addEventListener` sans `once` ni `signal`.

Limites : une ressource acquise par un SDK (`new SomeClient()`), par une indirection ou par une chaîne de `setTimeout`/`requestAnimationFrame` n'est pas vue.

### Sites réels

| Acquisition | Noyau / libs | Applications | Specs et outils |
| --- | --: | --: | --: |
| `addEventListener` | 95 | 10 | 89 |
| `new WebSocket` | 2 | 1 | 46 |
| `new WebSocketServer` | 0 | 1 | 3 |
| `setInterval` | 4 | 1 | 1 |
| `new MutationObserver` | 4 | 6 | 3 |
| `new PerformanceObserver` | 2 | 2 | 1 |
| `new IntersectionObserver` | 1 | 0 | 0 |
| `new ResizeObserver` | 0 | 1 | 0 |
| `createObjectURL` | 0 | 1 | 2 |
| `locks.request` | 2 | 0 | 0 |
| `new EventSource` | **0** | **0** | 4 |
| `new Worker` | **0** | **0** | 9 |
| `getUserMedia` | 0 | 0 | 0 |

Hors tableau : `packages/` (extension devtools, pont MCP) possède quelques ressources d'outillage.

Les occurrences brutes annonçaient 73 `EventSource` et 52 `new Worker` : **zéro** acquisition réelle hors specs.

### Les applications, site par site

`apps/framework-benchmark`, `apps/edge-cases/src/support/mount.ts` (aide de test, rend un `stop()`), `apps/log-server` (serveur Node, fermé sur `server.on('close')`) et les scripts `demo-typecheck-indicator.ts` (DOM brut, durée de vie de la page, aucun propriétaire) sont écartés : ce n'est pas du code applicatif CraftTS.

| Propriétaire | Ressources | Libération aujourd'hui | Garantie ? |
| --- | --- | --- | --- |
| `apps/demo/.../function-registry-bridge.ts` | WebSocket, MutationObserver, 3 écouteurs, 1 effet | rend un disposeur, branché sur `DestroyRef` | oui |
| `apps/demo/.../log-forwarder.ts` | `setInterval`, écouteur `pagehide` | `DestroyRef.onDestroy` | oui |
| `apps/debug-session-dashboard/.../replay-browser.ts:779` | `ResizeObserver` | variable de module ; `disconnect` seulement avant une nouvelle observation | **non** |
| `apps/debug-session-dashboard/.../replay-browser.ts:285` | object URL | révoquée dans la même fonction | oui |
| `apps/docs-herbier/src/navigation.ts:67` | MutationObserver + minuteurs | bornée (abandon à 2 s) | oui |

Aucun site applicatif n'utilise `craftEffect` ni le `abortSignal` d'un loader pour libérer.

### Le chiffre qui décide

**1 site sur `main`** sans libération garantie. Il appartient à un service `providedIn: 'global'` (`ReplayPlayback`), donc vit aussi longtemps que l'application : aucun effet visible.

**+1 témoin hors `main`** : la caméra, qui fuit réellement.

Les sites du noyau n'ont pas été audités un par un ; deux ont été étudiés (§3). `[non vérifié]` que les autres libèrent tous.

## 3. Comment le noyau s'y prend

| Endroit | Ressource | Libération |
| --- | --- | --- |
| `reload-policy.ts` (`ɵrunReloadPolicy`) | écouteur ou minuteur | `attach()` rend le détachement, puis `inject(DestroyRef).onDestroy(detach)` |
| `craft-state-machine-runtime.ts` (`ɵregisterMachineSource`) | abonnement à une source | `inject(DestroyRef).onDestroy(unsubscribe)` |
| `craft-resource.ts` | travail asynchrone en cours | un `AbortController` par tentative, aborté par `destroy()` (ligne 507) |

`DestroyRef` offre une seule méthode, `onDestroy(callback)`, qui rend une fonction de désenregistrement. Appelée sur un propriétaire déjà détruit, elle exécute le callback immédiatement. Toutes les libérations sont tentées même si l'une lève ; elles sont synchrones et non attendues (`guide/reactivity/lifecycle.md`).

### Ce qui est atteignable depuis le code utilisateur

- **`DestroyRef` est public, mais pas `inject`.** `inject` n'est exporté que sous le nom `ɵinject` par `@craft-ts/core/internal`. Les deux sites d'`apps/demo` l'importent de là. `getCurrentCraftInjector()?.get(DestroyRef)` est faisable avec les seuls exports publics `[non vérifié]`.
- **`craftEffect(name, onCleanup => …)` est public et libère à la destruction** (exécuté). C'est la forme existante pour une ressource synchrone sans paramètre (un minuteur, une socket ouverte une fois).
- **Le `abortSignal` du loader est public** (§4). Le guide le dit déjà pour les streams : « A custom stream producer must still use its `abortSignal` to close its own external connections or timers » (`guide/state/server-state.md:547`).

## 4. Le mécanisme existant, mesuré

### La caméra telle qu'écrite

| Scénario (exécuté, loader générateur) | Résultat |
| --- | --- |
| Destruction **après** résolution | aucune libération |
| Destruction **pendant** le chargement | aucune libération : le générateur n'est jamais repris |

La cause : `driveCraftProgramAsync` lève `TemporalCancelledError` si le signal est aborté au retour de l'`await` (`craft-program-runtime.ts:347`). Tout ce qui suit le `yield*` est perdu, valeur comprise.

Ajouter un écouteur `abort` **après** l'`await` corrige la destruction après résolution, mais pas la destruction pendant le chargement (exécuté).

### Avant / après

Avant :

```ts
yield* query('camera', {
  params: () => true,
  loader: function* ({ abortSignal }) {
    const request = yield* BrowserNavigator.getUserMedia({ video: true, audio: false });
    const stream = yield* craftAwait(request);
    // Jamais exécuté quand abortSignal.aborted est vrai.
    if (abortSignal.aborted && !isCraftException(stream)) stopStream(stream);
    return stream;
  },
});
```

Après, sans aucune nouvelle API :

```ts
yield* query('camera', {
  // Les contraintes SONT les paramètres : plus d'artifice.
  params: () => ({ video: true, audio: false }),
  loader: function* ({ params, abortSignal }) {
    const request = yield* BrowserNavigator.getUserMedia(params);
    // Avant l'await : couvre le vol en cours ET la caméra déjà démarrée.
    abortSignal.addEventListener(
      'abort',
      () => void request.then(stopStream, () => undefined),
      { once: true },
    );
    return yield* craftAwait(request);
  },
});
```

`BrowserNavigator.getUserMedia` n'existe pas sur `main` : c'est la frontière propre au portage. La forme « enregistrer avant d'attendre » a été exécutée avec une promesse factice ; les contraintes en `params` `[non vérifié]`.

Exécuté avec la forme « après » :

| Événement | Libéré ? |
| --- | --- |
| Destruction après résolution | oui |
| Destruction pendant le chargement | oui, à l'arrivée du flux |
| `cancelLoading()` pendant le chargement | oui |
| `params` passe à `undefined` | oui, statut `idle` |
| `reload()` | oui, l'ancien flux ; le nouveau à la destruction |
| `set()` après résolution | **oui** (à connaître) |
| Branche `ifNode` retirée, service fourni par le composant | oui |
| Même forme sur `asyncProcess`, destruction après résolution | oui |

Pour éteindre la caméra sans quitter l'écran, il suffit que `params` rende `undefined` :

```ts
params: function* () {
  return (yield* cameraOn()) ? { video: true, audio: false } : undefined;
},
```

Variantes équivalentes exécutées : un loader `async` ordinaire (il reprend, lui, après `await`), ou `craftAwait(request, { cancel })` complété d'un écouteur. La première forme est la plus courte.

Pièges :

- `set`, `update` ou un cache (`insertQueryCache`) sur ce `query` aborteraient le signal et couperaient la caméra. Une ressource possédée ne doit pas avoir de cache.
- Pendant un rechargement, la valeur précédente (un flux arrêté) reste lisible avec le statut `reloading`.
- Toute dépendance lue par `params` qui change relance l'acquisition.

## 5. Les trois pistes

### Piste 0 : ne rien ajouter (retenue)

Permet tout le tableau ci-dessus. Ne permet pas d'empêcher l'erreur : rien ne signale qu'un code placé après `await` pour nettoyer ne s'exécutera pas.

### Piste 1 : une insertion de libération (`insertRelease(stopStream)`)

Elle ne peut **pas** être écrite par-dessus l'existant (lu) :

- le contexte d'insertion donne `state`, `set`, `reload`, `events$`, mais pas le `abortSignal` ;
- `events$` n'émet rien à la destruction d'une tentative déjà résolue ;
- surtout, la valeur arrivée après abandon est jetée : par `craft-resource.ts` pour une promesse, et avant même cela par le pilote pour un générateur.

Il faudrait donc modifier le pilote et `craftResource` pour remettre les valeurs jetées à un crochet. Code métier espéré :

```ts
yield* query('camera', { params, loader }, insertRelease(stopStream));
```

Plus lisible et impossible à mal ordonner, mais coût dans le noyau et 36e `insert*`, pour un témoin.

### Piste 2 : « le travail appartient à un état » (Sigil)

- `craftStateMachine` n'a **pas** ce concept (lu) : les étapes sont installées une fois, leurs abonnements `on$` vivent aussi longtemps que la machine, aucune portée ni annulation par étape.
- Les ressources l'ont déjà : `params` qui rend `undefined` aborte le travail et jette le résultat tardif (exécuté). Brancher `params` sur l'état d'une machine donne le comportement voulu sans rien ajouter `[non vérifié avec une machine]`.

### Piste 3 : une primitive dédiée

Elle dupliquerait `query` (chargement, exceptions, annulation, SSR, identifiant) pour ajouter un seul crochet. Écartée.

## 6. Les questions à trancher

**Quand libère-t-on ?** Quand la tentative cesse d'être la tentative courante : destruction du propriétaire, nouveaux paramètres, `reload`, `cancelLoading`, `set`. Le « propriétaire » est l'injecteur qui déclare le `query` :

- service fourni par le composant : à la destruction du composant (exécuté) ; quitter la route démonte le composant `[non vérifié par exécution]` ;
- service global : seulement à l'arrêt de l'application, **pas** au changement de route `[non vérifié par exécution]` ;
- fournisseurs de route : durée de vie `[non vérifié]`.

**Acquisition en vol ?** La promesse n'est pas annulable ; on libère à son arrivée (exécuté). Une permission jamais accordée ne coûte rien.

**Rendu serveur ?** Différer au navigateur avec `pendingNode({ ssr: 'client' })` : la source n'est pas démarrée (`guide/advanced/ssr-hydration.md`, lu). Attention :

- sans coordinateur SSR, le loader **s'exécute** sur une plateforme `server` (exécuté) ;
- seuls `query` et `resource-by-id` passent `ssrSourceName` : un `asyncProcess` avec `params` ne serait pas retenu côté serveur (lu, `[non vérifié par exécution]`).

Il faut donc un `query`.

**Replay et reprise guidée ?** C'est un trou. Le rejeu remplace les transports réseau (`fetch`, XHR, `sendBeacon`, `WebSocket`, `Worker`, `EventSource`, `WebTransport`), pas les médias ; les loaders restent de la logique applicative (lu). Rejouer une session appellerait réellement `getUserMedia`, sauf si l'application remplace la frontière dans le rejeu `[non vérifié]`. L'écriture d'un instantané enregistré ne relance pas de chargement (lu). Une ressource vivante ne se rejoue pas : on rejoue des faits (accordé, refusé), pas un flux.

**Transférable à l'hydratation ?** **Non.** Le transfert n'accepte que primitives JSON, objets simples et tableaux ; une instance de classe comme `MediaStream` fait échouer la capture explicitement (lu : `assertSerializable`). Avec `ssr: 'client'` il n'y a simplement rien à transférer.

## 7. Recommandation

**Pas d'API. On attend un second témoin.** Dans l'ordre :

1. **Corriger la cabine photo** avec la forme « enregistrer avant d'attendre ». Coût : quelques lignes.
2. **Documenter la recette** dans `guide/state/server-state.md`, à côté de la ligne 547 : « une ressource possédée », avec le contre-exemple du nettoyage après `await`. Coût : une section. Risque : la doc seule ne protège pas.
3. **Si le piège revient**, l'encoder dans un standard appliqué plutôt que dans une API : règle ESLint signalant `abortSignal.aborted` lu après un `yield*` dans un loader générateur.
4. **Rouvrir la piste 1** seulement avec une deuxième application qui acquiert et libère.

Risques de cette recommandation : la recette dépend d'un ordre d'écriture facile à rater, et `set`/`update` coupent la ressource sans le dire.

## 8. Trouvé en chemin, à traiter à part

**Un `query` déclaré directement dans la fabrique d'un `craftComponent` se recrée en boucle.** Exécuté en jsdom avec `renderCraftComponent` : après des `flush()` répétés, 5 puis 9 fabriques et autant de chargements ; avec un loader qui ne résout jamais, 1 seul ; avec le `query` dans un service fourni par le composant, 1 seul. Les anciennes instances ne sont libérées qu'à la destruction du composant : une caméra déclarée ainsi serait ouverte plusieurs fois.

Aucun code applicatif de `main` n'écrit cette forme (analyse AST), mais aucune règle ne semble l'interdire `[non vérifié]`. Cause `[non vérifiée]` ; comportement dans un vrai navigateur `[non vérifié]`.

**Deux exemples JSDoc (`insertReloadOnFocus`, `insertReloadInterval`) déclarent un `query` sans `params` ni `method`.** À l'exécution, cette forme reste `idle` et ne charge jamais ; son typage `[non vérifié]`.

## Ce qui n'a pas été fait

Aucune suite complète, aucun typecheck, aucun lint. La recette n'a pas été passée au lint recommandé `[non vérifié]`. Aucune sonde dans un vrai navigateur.
