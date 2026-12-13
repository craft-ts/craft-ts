# Jour 6 — MobX-State-Tree « boxes » (synchronisation par patchs JSON) → CraftTS

[Exemple officiel MobX-State-Tree `packages/mst-example-boxes`](https://github.com/mobxjs/mobx-state-tree/tree/048f1ebf0d2c49983ec8914d78162882bc1a3e3e/packages/mst-example-boxes), commit `048f1ebf0d2c49983ec8914d78162882bc1a3e3e` (dépôt `mobxjs/mobx-state-tree`, dernier commit avant le retrait des exemples du dépôt par `a461c6b` « chore: remove examples from repository (#2043) »). La [licence MIT](LICENSE.upstream) du dossier (© 2015 Michel Weststrate) est reproduite intégralement. Les fichiers portés sont [`stores/domain-state.js`](https://github.com/mobxjs/mobx-state-tree/blob/048f1ebf0d2c49983ec8914d78162882bc1a3e3e/packages/mst-example-boxes/src/stores/domain-state.js), [`stores/socket.js`](https://github.com/mobxjs/mobx-state-tree/blob/048f1ebf0d2c49983ec8914d78162882bc1a3e3e/packages/mst-example-boxes/src/stores/socket.js), [`server.js`](https://github.com/mobxjs/mobx-state-tree/blob/048f1ebf0d2c49983ec8914d78162882bc1a3e3e/packages/mst-example-boxes/server.js) et les composants `canvas.js`, `box-view.js`, `arrow-view.js`, `sidebar.js`, `fun-stuff.js`.

C'est la démo de MobX à la ReactiveConf 2015, réécrite avec MST : un éditeur de boîtes reliées par des flèches. On glisse les boîtes, on les renomme, Ctrl + clic crée une boîte reliée à la sélection, `!` en génère vingt au hasard. **Le comportement intéressant est la synchronisation** : `onPatch(store, …)` transforme chaque action en **patchs JSON** (RFC 6902) envoyés à un relais WebSocket, qui les transmet à **tous les autres clients** ; ceux-ci les appliquent avec `applyPatch`. Un drapeau `isHandlingMessage` empêche un client de **renvoyer** ce qu'il vient de recevoir (écho). Pendant un glisser, chaque déplacement de souris est un patch : l'autre fenêtre voit la boîte bouger **en direct**.

Pourquoi ce choix : MST n'a pas encore été porté (jours 1–5 : Redux, Akita, Effector, XState, Vuex), et la synchronisation par patchs entre clients n'a été couverte par aucun jour ni par les apps `zustand-craft` / `tanstack-query-craft`. Le voyage dans le temps de l'exemple (`stores/time.js`, boutons `<` `>`) n'est **pas** porté : c'est un annuler/rétablir par instantanés, déjà traité au jour 4.

| Amont → portage                 | MobX-State-Tree                                                                     | CraftTS                                                                                                                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modèles                         | `types.model('Box')`, `Arrow`, `Store` (arbre mutable observable)                   | Une valeur JSON immuable `Canvas` (`boxes` indexées par id, `arrows`, `selection`) dans `state('canvas')` ([`boxes-store.ts`](src/app/boxes-page/boxes-store.ts)).                              |
| `types.reference(Box)`          | Références résolues par MST (flèches, sélection)                                    | Des ids, résolus par les `craftComputed('boxes' \| 'arrows' \| 'caption')` ; une flèche vers une boîte absente n'est pas dessinée, comme `ArrowView` (`if (!from \|\| !to) return null`).       |
| Actions                         | `move`, `setName`, `setSelection`, `createBox`, `addArrow`, `generateStuff`         | Fonctions pures `Canvas → Canvas` ([`canvas.ts`](src/app/boxes-page/canvas.ts)) qui rendent le même objet quand rien ne change.                                                                 |
| `onPatch(store, socketSend)`    | MST émet les patchs de chaque mutation de l'arbre                                   | `diffJson(avant, après)` ([`json-patch.ts`](src/app/json-patch.ts)) ; chaque `craftMethod` émet ses patchs dans `localPatches$`. Le canvas les applique avec `on$`.                             |
| Relais `server.js` + WebSocket  | Serveur `ws` sur le port 5001 : `broadcast(sender, message)` à tous sauf l'émetteur | Contrat abstrait `PatchTransport` ([`patch-transport.ts`](src/app/patch-transport.ts)) : `link(sortants) → entrants`. L'app le fournit avec un `BroadcastChannel` (onglets du même navigateur). |
| `socket.onmessage → applyPatch` | `applyPatch(store, data)` (vérifie les types)                                       | `on$(received$, …)` → `applyCanvasPatches` ; un lot qui ne respecte pas le modèle (`isCanvas`) est refusé en bloc.                                                                              |
| Anti-écho `isHandlingMessage`   | Drapeau levé pendant l'application d'un message reçu                                | **Aucun drapeau** : un patch reçu n'entre jamais dans `localPatches$`, seul flux relié au fil.                                                                                                  |
| `DraggableCore onDrag`          | `box.move(dx, dy)` à chaque mouvement                                               | Directive `drag` : `onDragStart` → `grab.take(id)` ; `onDragPreview` et `onDrop` → `dragTo(geste)` (origine + décalage).                                                                        |
| Clic sur la toile               | `e.ctrlKey ? createBox("Hi.", x - 50, y - 20, selection) : setSelection(null)`      | `clickCanvas(canvasClick(event))` ; la toile vide est un `button` placé **derrière** les boîtes, donc plus besoin de `stopPropagation`.                                                         |
| Journal du relais               | `console.log` de chaque message dans `server.js`                                    | `state('journal')` : « ↑ envoyé » / « ↓ reçu », compteurs par onglet, visibles dans la page.                                                                                                    |

## Avant / après

Extrait réel de [`socket.js`](https://github.com/mobxjs/mobx-state-tree/blob/048f1ebf0d2c49983ec8914d78162882bc1a3e3e/packages/mst-example-boxes/src/stores/socket.js#L11-L48) :

```text
export default function syncStoreWithBackend(socket, store) {
    // === SYNC PATCHES (recommended)
    subscription = onPatch(store, (data) => {
        socketSend(data)
    })

    onSocketMessage((data) => {
        applyPatch(store, data)
    })

    let isHandlingMessage = false
    function socketSend(data) {
        if (!isHandlingMessage) socket.send(JSON.stringify(data))
    }

    function onSocketMessage(handler) {
        socket.onmessage = (event) => {
            isHandlingMessage = true
            handler(JSON.parse(event.data))
            isHandlingMessage = false
        }
    }
}
```

Extrait réel du portage — [`boxes-store.ts`](src/app/boxes-page/boxes-store.ts) :

```text
// MST `onPatch(store, …)`: what a local action changed, as JSON patches.
const localPatches$ = yield* source$<PatchBatch, 'localPatches$'>('localPatches$');
const changes$ = localPatches$.pipe(filter((batch) => batch.length > 0));
// `onPatch(store, socketSend)` + `socket.onmessage`, as one shared link.
const received$ = (yield* PatchTransport()).link(changes$).pipe(share());

const canvas = yield* state('canvas', INITIAL_CANVAS, insertStatePipe(
  function* ({ update }) {
    yield* on$(changes$, (patches) =>
      update((current) => applyCanvasPatches(current, patches)));
    // `socket.onmessage = (event) => applyPatch(store, data)`
    yield* on$(received$, (patches) =>
      update((current) => applyCanvasPatches(current, patches)));
  },
  …
));

// `BoxView.handleDrag` → `box.move(dx, dy)`, on every pointer move.
yield* craftMethod('dragTo', function* (gesture: CraftPointerGesture) {
  const grabbed = yield* grab();
  if (!grabbed) return;
  const x = grabbed.x + gesture.deltaX;
  const y = grabbed.y + gesture.deltaY;
  localPatches$.emit(
    patchesOf(yield* canvas(), (current) => placeBox(current, grabbed.id, x, y)),
  );
});
```

et le fil du navigateur, [`patch-transport.ts`](src/app/patch-transport.ts) :

```text
export function broadcastChannelTransport(name: string): PatchTransportApi {
  return {
    link: (outgoing) =>
      defer(() => {
        const channel = new BroadcastChannel(name);
        return merge(
          fromEvent<MessageEvent<unknown>>(channel, 'message').pipe(
            map((event) => event.data),
            filter(isJsonPatchList),
          ),
          outgoing.pipe(
            tap((patches) => channel.postMessage(patches)),
            ignoreElements(),
          ),
        ).pipe(finalize(() => channel.close()));
      }),
  };
}
```

MST synchronise par **interception** : l'arbre signale tout ce qui le modifie, et un drapeau trie après coup ce qui vient du réseau. CraftTS synchronise par **routage** : il y a deux flux de patchs, l'un local (`localPatches$`), l'autre reçu (`received$`) ; l'état les applique tous les deux avec la même fonction, mais seul le premier est relié au fil. L'écho devient impossible par construction au lieu d'être filtré à l'exécution. Comptes : en amont 3 modèles, 8 actions, 1 drapeau, 1 relais ; ici 3 `state` (`canvas`, `journal`, `grab`), 1 `source$`, 2 flux dérivés (`changes$`, `received$`), 6 `craftComputed`, 6 `craftMethod`, 4 `on$`, 1 service abstrait (`PatchTransport`).

## Ce que le portage démontre

- **Synchronisation en direct entre onglets** : ouvrez `http://localhost:4246/#/boxes` dans deux onglets et glissez « Rotterdam » dans l'un : l'autre la voit bouger **pendant** le geste (un message par mouvement de pointeur, chacun avec ses `replace /boxes/…/x` et `/y`).
- **Pas d'écho** : le journal « Patchs sur le fil » de l'onglet passif affiche `0 envoyé(s) · N reçu(s)`. Le test e2e vérifie que les compteurs « envoyés » de A sont exactement les « reçus » de B et inversement.
- **Toutes les actions passent par le fil** : sélection (partagée, comme l'unique store MST), renommage dans la légende, Ctrl (⌘) + clic qui ajoute une boîte et sa flèche (un message de 3 patchs), `!` qui en ajoute vingt (un message de 40 patchs).
- **Patchs reçus vérifiés** : un lot qui casserait le modèle (une coordonnée texte, une boîte dont l'id ne correspond pas) est refusé en bloc, comme `applyPatch` de MST refuse un patch mal typé.
- **Le fil est un choix du montage** : `PatchTransport` est abstrait ; l'app fournit un `BroadcastChannel`, les tests un relais en mémoire identique à `server.js` (deux onglets montés dans le même test).

## Lancer et vérifier

Depuis la racine du dépôt (`unset NO_COLOR` si le terminal le définit) :

```sh
npx nx serve advent-06-mst-boxes-patch-sync  # http://localhost:4246/#/boxes — ouvrir DEUX onglets
npx nx lint advent-06-mst-boxes-patch-sync  # ESLint --max-warnings 0
npx nx typecheck advent-06-mst-boxes-patch-sync
npx nx architecture advent-06-mst-boxes-patch-sync
npx nx test advent-06-mst-boxes-patch-sync
npx nx build advent-06-mst-boxes-patch-sync
npx nx e2e advent-06-mst-boxes-patch-sync
npx prettier --check 'apps/advent-06-mst-boxes-patch-sync/**/*.{ts,mjs,json,html,md}'
```

Tests unitaires (Vitest, jsdom) : 14 tests de `json-patch.ts` (diff, application immuable, échappement RFC 6901, refus d'un lot invalide, validation de ce qui arrive du fil), 13 tests du modèle (actions MST, `createBox` et ses patchs, `generateStuff`, vues, journal), 7 tests de **deux pages montées sur un relais mémoire** (glisser diffusé pas à pas sans écho, sélection et légende partagées, Ctrl + clic, lot de 40 patchs, deux actions dans la même tâche, message invalide ignoré) et 1 test de route. Deux parcours Playwright Chromium sur `vite preview` : deux onglets d'un même contexte (le `BroadcastChannel` réel), avec vérification de la position de la boîte dans l'onglet B **avant** de relâcher la souris dans l'onglet A ; aucune erreur console. Les captures sont intégrées à l'[artefact](../../advent/artefacts/day-06.html). Le serveur MCP `page` n'était pas connecté : la vérification visuelle repose sur Playwright.

## Limites

- **Pas de voyage dans le temps.** `stores/time.js` (historique d'instantanés, boutons `<` `>`) n'est pas porté : c'est le comportement du jour 4. En amont, revenir en arrière dans un client diffuse les patchs de `applySnapshot` aux autres.
- **Onglets, pas machines.** Le relais WebSocket devient un `BroadcastChannel` : même sémantique (tous sauf l'émetteur), mais limité aux onglets d'une même origine dans un même navigateur. Un `webSocket(...)` de `@craft-ts/stream` pourrait implémenter le même contrat `PatchTransport` avec le `server.js` d'origine.
- **Un message par action** au lieu d'un message par patch : `generateStuff(20)` envoie un lot de 40 patchs (MST envoie 40 messages, `runInAction` ne regroupant que les notifications MobX).
- **Pas de rattrapage** pour un onglet ouvert plus tard : il part de l'état initial, comme un client MST qui se connecte au relais (qui ne garde rien). Les deux onglets divergent alors jusqu'à la prochaine modification de chaque boîte — comportement d'origine conservé.
- **Écarts d'affichage** : toile de 960 × 540 au lieu de toute la fenêtre (les coordonnées de `generateStuff` suivent), pas de pointe de flèche (`<marker>` n'a pas d'aide dans `@craft-ts/component`), légende dans un panneau fixe au lieu du tiroir animé, ⌘ + clic accepté en plus de Ctrl + clic (sur macOS, Ctrl + clic ouvre le menu contextuel), libellés de l'interface en français.

## Ce que les contrôles ont apporté

- **Architecture (`mutation-react-on`).** La première version envoyait les patchs avec une `mutation('broadcast', { method: localPatches$ })`. La règle l'a refusée : aucune query ne réagit à cette écriture. Au lieu d'une dérogation « fire-and-forget », le transport est devenu un **flux duplex** (`link(sortants) → entrants`, partagé par `share()`), ce qui supprime aussi l'appel impératif `transport.send(...)`.
- **Architecture (`source-trigger-ownership`).** Émettre `localPatches$` depuis une fonction utilitaire `edit(...)` masquait le geste propriétaire : chaque `craftMethod` émet désormais lui-même. Ensuite, `dragTo` était refusé alors qu'il est appelé par `onDrop` : l'analyseur ne connaissait pas les rappels des directives `drag` / `swipe` → corrigé dans `@craft-ts/dev-tools` (révision séparée, voir lacunes).
- **Architecture (`folder-layout-*`, avertissements).** `json-patch.ts` et `patch-transport.ts` remontés dans `src/app/` (atteints par `main.ts`) ; le relais mémoire déplacé dans le test (aucune entrée ne l'atteignait) ; la taille de la toile ne vient plus d'un fichier de style importé par le domaine (couche `util` → `ui` interdite) : elle reste dans `canvas.ts` et le template l'écrit dans des variables CSS typées (`canvasVars`).
- **ESLint.** `style-file-boundary` a refusé l'import de `canvas.ts` dans la feuille de style ; `no-type-assertions-in-craft-code` a refusé deux `as const` ; `require-yieldable-insertion-write` a exigé `yield* set(...)` dans `grab.take` ; `no-inline-style` impose `assign(boxVars.x, …)` pour placer les boîtes ; `no-noninteractive-element-interactions` a conduit à faire de la toile vide un vrai `button`. `require-interactive-local-name` a confondu la fonction de domaine `select(canvas, id)` avec l'aide HTML `select(...)` → renommée `selectBox` (voir lacunes).
- **Typecheck.** `ComponentDepsOf` + `RouteCheckedDI<…, 'PatchTransport', …>` vérifie que la page ne monte que si la racine fournit le fil ; `headingRoot` est exigé pour monter la page dans un composant de test.

## Lacunes CraftTS rencontrées

- **Pas de patchs dans le cœur.** Rien d'équivalent à `onPatch` / `applyPatch` : il a fallu écrire `diffJson` / `applyJsonPatches` (~220 lignes avec la validation de ce qui arrive du fil, testées). Une insertion `insertStatePatches()` qui exposerait les patchs d'un `state` (et une méthode `applyPatches`) rendrait ce genre de synchronisation, de journalisation ou de persistance incrémentale presque gratuit.
- **Rappels de `drag` / `swipe` inconnus de l'analyseur d'architecture.** `source-trigger-ownership` ne reconnaissait que `click`, `input`… : une source émise depuis `onDrop` était « sans propriétaire ». Correctif `fix(dev-tools): count drag and swipe drops as template event owners` (révision sous la démo, 2 tests) : `onDrop` / `onDragCancel` de `drag(...)` et `onSwipe` de `swipe(...)` comptent ; `onDragStart` / `onDragPreview` (présentation) non. Repérage par nom d'appel, pas par résolution d'import.
- **`craftAppConfig({ providers })` est ignoré en silence.** Copié du jour 5 (bookmark antérieur à `main`), il compile mais l'app plante au démarrage : « bootstrapCraft found no root component ». La nouvelle forme est `craftAppConfig().pipe(withProviders(() => […]))`. Sans registre `appStart`, le type de la définition accepte n'importe quelle clé ; un `providers?: never` avec un message de migration éviterait le piège.
- **Geste continu durable.** En direct, `onDragPreview` diffuse les déplacements au second onglet. Le test sur deux montages capture un seul marqueur `gesture:drop` pour trois lots diffusés. Rejoué seul avec le moteur Craft en mode interaction, ce marqueur ne relance pas les gestionnaires du pointeur et est signalé « Interaction non prouvée ». Ce test porte sur le marqueur de geste, pas sur la restauration d'un enregistrement complet contenant aussi des invocations ou des changements d'état.
- **Pas de source `BroadcastChannel`.** `@craft-ts/stream` a `webSocket` (avec `next()` impératif) mais pas de canal entre onglets, ni de forme « duplex » (`link(sortants) → entrants`) ; écrite ici avec `fromEvent` + `merge` + `tap` + `ignoreElements`.
- **`require-interactive-local-name` trop large à l'origine.** Le correctif CraftTS séparé vérifie maintenant que `select` est bien le helper HTML importé de `@craft-ts/component`, y compris quand il est renommé.

## Points à discuter en review

- **◆ REVIEW — Durable depuis `onDragPreview`.** Choisi pour reproduire la diffusion en direct (le cœur du comportement). Alternative « Craft » : aperçu local en CSS, un seul patch à `onDrop` — l'autre onglet verrait alors la boîte sauter au lâcher.
- **◆ REVIEW — Sélection partagée.** Fidèle (la sélection fait partie du store MST, donc des patchs), mais dans un vrai éditeur collaboratif chaque client garderait la sienne. La sortir du `canvas` serait une ligne.
- **◆ REVIEW — Patchs dérivés par diff** (`patchesOf(courant, action)`) plutôt qu'écrits à la main par action : chaque action reste une simple fonction `Canvas → Canvas`, au prix d'un diff (borné aux branches modifiées grâce à l'identité des objets inchangés).
- **◆ REVIEW — Transport duplex + `share()`.** Le canvas s'abonne à `changes$` avant `received$` : l'application locale précède l'envoi. Le `BroadcastChannel` est ouvert au premier abonnement et fermé au dernier désabonnement.
- **◆ REVIEW — Lot refusé = silencieux.** Un message reçu invalide est compté « reçu » dans le journal mais n'a aucun effet ; faut-il l'afficher comme refusé ?
- **◆ REVIEW — Correctif `dev-tools`** : repérage par nom (`drag` / `swipe`) ; faut-il résoudre l'import `@craft-ts/core` pour éviter un faux positif sur une fonction homonyme ?
- **◆ REVIEW — Onglet tardif** : sans poignée de main (envoi d'un instantané au nouvel arrivant), les onglets peuvent diverger, comme en amont. Ajout possible mais hors du comportement d'origine.
