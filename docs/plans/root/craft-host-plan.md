# Hôtes de rendu interchangeables (`CraftHost`)

Date : 2026-11-29 — branche `exp/craft-host` (worktree `ng-craft.worktrees/craft-host`), non commitée.

## Objectif

Que l'interpréteur de `@craft-ts/component` affiche une vue sur **n'importe quelle cible**
(DOM, objets simples pour les tests, serveur, terminal…) en changeant seulement l'hôte
fourni, comme le `Host` d'Effect UI (`packages/ui/src/Renderer.ts`) qu'on change par un Layer.

Ce que ça apporte, par ordre de valeur pour CraftTS :

1. **Tests sans jsdom** : rapides, déterministes, sans environnement à monter, avec le compte
   des opérations faites par un patch (une preuve de granularité qu'on lit dans la spec).
2. **Rendu serveur sans faux DOM** : aujourd'hui `string-dom.ts` réimplémente un DOM
   (519 lignes) ; un hôte serveur n'a besoin que de l'arbre.
3. **D'autres cibles** (terminal, natif, canvas) : un composant headless marche partout ;
   un composant HTML est refusé au typage sur un hôte qui ne sait pas l'afficher.

## Référence : Effect UI

- `Host<Node>` : écritures (`createElement`, `createText`, `setText`, `setAttr`, `setProp`,
  `insertBefore`, `remove`) + lectures (`parentOf`, `nextOf`) + capacités optionnelles
  (`commit`, `head`, `hydration`, `createContainer`, `viewTransition`, `unmounting`,
  `controlled`, `runsMounts`).
- Le moteur ne lit jamais un champ de nœud et n'utilise **pas de commentaires** : la plage
  d'un enfant est calculée depuis l'arbre rendu.
- Les événements appartiennent à l'hôte : `setEvents(node, handlers, dispatch)`, handlers
  stockés comme données, l'hôte construit une charge simple et appelle `dispatch`.
- Hôtes livrés : DOM, serveur (29 lignes, tout est no-op), `TestHost`, OpenTUI (terminal).
- Le vocabulaire (`Html`, `OpenTui`) porte un marqueur `Host` exigé au montage.

## État (lots 1, 2, 3, 5 et 6 faits ; lot 4 mesuré puis abandonné)

| Fichier                                          | Changement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `libs/core/src/lib/host/craft-dom.ts`            | `CraftHost<Node>` générique : écritures (dont `setStyle`), lectures (`parentOf`, `nextOf`, `firstChildOf`, `isElement`, `namespaceOf`, `tagOf`, `attributeOf`) et capacités optionnelles (`whenIdle`, `whenVisible`, `bodyOf`, `sameDocument`, `activeElementOf`, `focus`, `dialog`). `CraftDomAdapter` = ce contrat sur les types DOM. `CRAFT_HOST`, `provideCraftHost`, `ɵinjectCraftHost`. `ɵwriteCssStyle`, `ɵdomDialog` partagés par le DOM et le string DOM                                  |
| `libs/component/src/lib/render/interpreter.ts`   | **nœuds opaques** (`NativeNode` est une marque, sans aucun champ) : `tsc` garantit que l'interpréteur ne lit ni n'écrit plus le DOM. Les API DOM par contrat (points d'accroche d'événements, directives de nœud, directive de champ, cibles de rejeu, hydratation) reçoivent `domView(node)`, une conversion explicite. Les montages lisent l'hôte injecté, le DOM par défaut. Ordre des sources de `fieldErrorNode` calculé par l'hôte (`compareTreeOrder`) au lieu de `compareDocumentPosition` |
| `libs/component/src/lib/locator.ts`              | `findCraftTemplateLocator` parcourt l'arbre par l'hôte ; noms de contenu dans une `WeakMap` au lieu d'un symbole écrit sur le nœud                                                                                                                                                                                                                                                                                                                                                                 |
| `libs/component/src/lib/render/string-dom.ts`    | implémente le contrat complet (portails vers son `body`, focus suivi)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `libs/component/src/lib/render/test-host.ts`     | **`createCraftTestHost()`** : nœuds en objets simples, `fire()` (capture, bulle, `stopPropagation`, `close`/`cancel` sans bulle), `operations`, `body`, `idle()`, `reveal(el)`, focus, dialogues modaux, styles ; helpers `craftTestText`, `craftTestFind(All)`, `craftTestMarkup`                                                                                                                                                                                                                 |
| `libs/component/src/lib/testing.ts`              | **`renderCraftComponentOnTestHost()`** : passe par `provideCraftHost`, comme une app ; refuse au typage un composant dont un tag n'est pas dans le vocabulaire de l'hôte                                                                                                                                                                                                                                                                                                                           |
| `libs/component/src/lib/render/text-host.ts`     | **`createCraftTextHost()`** : hôte qui dessine en texte (comme un terminal), vocabulaire `box` / `row` / `text` (`textUi`), `frame(root)`, `press(root, key)`                                                                                                                                                                                                                                                                                                                                      |
| `libs/component/src/lib/bridge.ts`               | **`mountCraftComponentOnHost(component, host, root, injector, props?)`** : montage d'app sur un hôte donné (injecteur enfant avec `provideCraftHost`), avec le même contrôle de vocabulaire au typage                                                                                                                                                                                                                                                                                              |
| `libs/component/src/lib/render/terminal-host.ts` | **`createCraftTerminalHost({ output, input, onInterrupt })`** : l'hôte texte dessiné sur un vrai terminal (ANSI, écran alternatif, vidéo inverse, mode brut, touches au nom du DOM) ; un redessin par patch, une microtâche plus tard                                                                                                                                                                                                                                                              |
| `libs/component/src/lib/bootstrap.ts`            | **`bootstrapCraftOnHost(App, { host, root, providers })`** : `bootstrapCraft` pour un hôte non DOM (sans plateforme navigateur), même contrôle de vocabulaire                                                                                                                                                                                                                                                                                                                                      |
| `apps/demo-terminal`                             | app de démo dans le terminal (`node apps/demo-terminal/run.mjs`), lancée depuis le source TS par le module runner de Vite                                                                                                                                                                                                                                                                                                                                                                          |
| `libs/component/src/lib/template-contract.ts`    | `TemplateTags` / `ComponentTags` / `HostShowsComponent` : tags d'un gabarit lus sur son type, au seul site de montage                                                                                                                                                                                                                                                                                                                                                                              |

Couvert sous Node sans jsdom (15 specs, `test-host.spec.ts`) : éléments, attributs, classes, styles,
texte réactif, événements, `ifNode`, `forNode` à clé, composant enfant avec inputs, composant piloté par
un `craftService`, `deferNode` sur `idle` / `viewport` / `interaction` (déclenchés par le test au lieu de
remplacer `IntersectionObserver` ou `requestIdleCallback` globalement), `portalNode('body')`,
`dialog` modale fermée par Échap, locator de gabarit.

### Bug trouvé en route (corrigé)

`dialog({ onClose })` appelait `onClose` **3 fois** sur Échap dans un navigateur (`cancel`, puis
`close` deux fois) : `onClose` était lié comme tout `on*` au `close` _et_ par la logique propre au
dialogue. Maintenant : un appel par fermeture, par la liaison générique (qui passe donc par les
points d'accroche d'événements). Non-régression DOM dans `dialog-modal.spec.ts` (échoue sur
l'ancien code avec `["cancel","close","close"]`). `libs/ui` (`dismiss()` qu'on peut appeler plusieurs fois) ne voyait pas le bug.

### Vérifications

- `@craft-ts/component` : 74 fichiers, **693 tests verts** (659 au départ + 15 TestHost + 1 dialogue + 7 hôte texte + 8 terminal + 3 événements du DOM). `libs/dev-tools` règles ESLint : 887 tests verts. Suite : 41 s, dont 15,4 s d'environnement (27-28 s avant la bascule de 25 fichiers vers Node).
- `libs/core/src/lib/host` : 98 tests verts. `libs/ui` : 193 tests verts.
- `tsc -b libs/component/tsconfig.lib.json`, `tsc -p libs/component/tsconfig.spec.json`,
  `tsc -p libs/core/tsconfig.spec.json` : 0 erreur.
- Démo (`tools/demo-typecheck.mjs`) : les mêmes 11 erreurs qu'avant les changements (toutes antérieures :
  `toStream` absent de `@craft-ts/stream`, `libs/i18n` non construit).
- ESLint : 0 nouvelle erreur.

### Mesures (même liste de 1 000 lignes à clé, médiane de 7, même machine)

|                                              | jsdom (`renderCraftComponent`) | test host        |
| -------------------------------------------- | ------------------------------ | ---------------- |
| Montage                                      | 69,8 ms                        | **16,8 ms** (÷4) |
| Inversion de la liste                        | 121,9 ms                       | **2,7 ms** (÷45) |
| Mise en place de l'environnement par fichier | ~250 ms (27-28 s sur la suite) | 0                |

## Lots

### Lot 1 — Contrat complet sur les nœuds rendus — FAIT

Restent DOM **par contrat** (convertis par `domView`) : `CraftDomEvent.element`,
`CraftNodeDirectiveContext`, la directive de champ, les cibles de rejeu, l'hydratation
(`hydrate.ts` reste sur le DOM : c'est l'adoption du HTML serveur). Les rendre génériques
voudrait dire typer ces API publiques par l'hôte : à décider avec le lot 5.

### Lot 2 — Hôte injecté — FAIT

`provideCraftHost(host)` ; `mountInterpretedComponent` et `mountInterpretedComponentTemplate`
(donc `bootstrapCraft` et `mountCraftComponent`) le lisent. `hydrateCraft` reste sur le DOM.

### Lot 3 — Capacités optionnelles — FAIT

| Nœud                                      | Capacité                                             | Sans elle                                                                                        |
| ----------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `portalNode('body')`                      | `bodyOf`, `sameDocument`                             | refusé (erreur existante)                                                                        |
| `catchNode` / `pendingNode` (focus rendu) | `activeElementOf`, `focus`                           | pas de restauration                                                                              |
| `deferNode` `idle` / `viewport`           | `whenIdle`, `whenVisible`                            | minuteur 0 du runtime temporel (comme avant sans `requestIdleCallback` / `IntersectionObserver`) |
| `dialog`                                  | `dialog` (`isOpen`, `isModal`, `showModal`, `close`) | `open` écrit comme propriété, jamais modale                                                      |
| style inline                              | `setStyle` (obligatoire)                             | —                                                                                                |

### Lot 4 — Événements possédés par l'hôte — MESURÉ, ABANDONNÉ

Constat : l'interpréteur lit **déjà** le handler courant au moment de l'événement (il ne
rebranche pas d'écouteur à chaque rendu), ce qui était le premier gain du `setEvents` d'Effect UI.
Le reste était de la **délégation** (un écouteur par type d'événement et par montage).

Essai fait : adaptateur délégant (écouteur à la racine, parcours parent par parent, `stopPropagation`
et `stopImmediatePropagation` rejoués, événements sans bulle laissés directs). Mesure dans Chromium
(Playwright, médiane de 9, en alternance, après chauffe) :

|              | montage direct | montage délégué | clics directs | clics délégués |
| ------------ | -------------- | --------------- | ------------- | -------------- |
| 1 000 lignes | 29,8 ms        | 30,7 ms         | 4,6 ms        | 4,9 ms         |
| 5 000 lignes | 155,9 ms       | 155,4 ms        | 35,9 ms       | 39,5 ms        |

Aucun gain, et un écart de comportement qui ne se corrige pas (un écouteur posé par l'app sur le
`document` en phase de capture voit l'événement avant la racine, alors qu'avec des écouteurs directs
l'ordre dépend de l'élément). Retiré. Effect UI y gagne parce que son moteur rebranchait ; pas nous.

### Lot 5 — Vocabulaire — FAIT (exécution + typage)

- **À l'exécution** : `CraftHost.elements` (facultatif) ; un tag hors vocabulaire lève
  `CraftHostElementError` (« This host cannot show <div>: it shows <box>, <row>, <text>… »).
- **Au typage** : `renderCraftComponentOnTestHost(component, { host })` refuse un composant dont le
  gabarit (composants enfants compris) rend un tag absent de `host.elements` quand celui-ci est typé
  (`ReadonlySet<'box' | 'row' | 'text'>`). Message : `ERROR_host_cannot_show: "div"; host_shows: CraftTextElement`.
  Un hôte qui montre tout (`elements` absent) accepte tout.
- Coût : **+0,47 %** d'instanciations sur le programme de specs du composant (7 180 390 → 7 214 489),
  sans nouveau fichier dans un barrel.

Comment : le parcours `TemplateTags` (calqué sur `FindElement`, profondeur 12) lit les tags sur le
type du gabarit **au seul site de montage** ; aucun type de composant ne les porte. C'est une
sous-approximation : `customElement(nom)` (tag non littéral) et les nœuds que le parcours n'ouvre pas
(`catchNode`, `matchNode`, `pendingNode`, `portalNode`…) n'ajoutent rien. Le contrôle peut donc rater un
tag, jamais en inventer un, et l'erreur d'exécution reste le filet.

Piste écartée : faire monter les tags par le canal `accumulate` (inutilisé par `@craft-ts/style`).
Elle rend le canal visible dans le type de **chaque** composant (l'élément neutre `EmptyChannels` ne
l'est plus) : 11 assertions de typage cassées et une annotation `CraftComponent<Props>` qui ne
s'assigne plus. Annulée.

Montage d'app : `mountCraftComponentOnHost(component, host, root, injector)` porte le même contrôle
(types `CraftHostVocabularyOf` / `CraftHostNodeOf` dans core). `provideCraftHost` dans une config
d'app perd le type de l'hôte (un `Provider`) : seul le montage qui reçoit l'hôte en argument peut
vérifier. `bootstrapCraft` reste sur le DOM.

Reste ouvert : typer `hyperscript.ts` lui-même par vocabulaire (aujourd'hui `HTMLElementTagNameMap`).
Peu utile tant que les vocabulaires non HTML (`textUi`) portent déjà leurs tags littéraux.

### Lot 6 — Autres hôtes — hôte texte FAIT

- **Texte / terminal** : `createCraftTextHost()` et `textUi` (`box`, `row`, `text`). Un composant
  piloté par un `craftService`, avec `forNode` et touches clavier (`press(root, 'ArrowDown')`), se dessine
  en cadre de texte ; un composant HTML est refusé (typage et exécution). Prouve qu'un même composant
  Craft tourne sur un autre runtime sans toucher à l'interpréteur.
- Serveur : `string-dom.ts` implémente déjà le contrat complet, c'est donc déjà un hôte serveur ;
  le remplacer par un arbre plus simple ne rapporte que des lignes.
- **Terminal réel (ANSI)** : `createCraftTerminalHost` + `bootstrapCraftOnHost` + `apps/demo-terminal`.
  Essayé pour de vrai : processus Node avec touches dans un tube (↓ ↓ Entrée Ctrl+C → 4 dessins, titre
  `3/4 done`, sortie 0, écran rendu), puis sous un vrai pseudo-terminal (`script`) : mode brut actif (pas
  d'écho), Entrée bascule la tâche, terminal rendu à la sortie. Le planificateur de l'app se vide seul après
  une touche, sans `flush` manuel ; un patch = un dessin (vérifié en spec).
- **Largeur, couleurs, redimensionnement** : `box({ fill: true })` prend toute la largeur donnée (celle du
  terminal à la racine, `output.columns`), une ligne trop longue est coupée par `…` (titre, `text`, colonnes
  d'un `row` qui reçoivent chacune la place laissée par les précédentes) ; `text({ color })` (7 couleurs)
  est dessiné en ANSI par le terminal et ignoré par le cadre texte ; `resize` redessine. Le cadre texte des
  tests prend une largeur en option (`frame(root, { columns })`). Essayé sous `script` à 40, 32 et 20
  colonnes ; le redimensionnement en cours de route est couvert par spec (pas reproductible sous `script`).
- Un pseudo-terminal sans taille annonce 0 colonne : traité comme « pas de largeur ».
- **Hauteur** : un écran plus haut que `output.rows` est coupé, défilé pour garder la ligne en surbrillance
  au milieu quand elle sortirait de l'écran (essayé sous `script` à 5 lignes).
- **Souris** : mode SGR (`ESC [ < b ; x ; y M`) activé dès qu'il y a une entrée (`mouse: false` pour
  l'éteindre) ; un clic gauche est tiré en `click` (avec `column` / `row`) sur l'élément le plus profond
  sous le pointeur, et remonte. La mise en page garde pour chaque ligne quels éléments occupent quelles
  colonnes (`CraftTextLine.hits`, parents d'abord). Relâchement, autres boutons et molette ignorés.
  Essayé sous `script` : un clic sur la 4ᵉ tâche la sélectionne, Entrée la coche.
- Piège rencontré (comportement existant de l'interpréteur, pas de l'hôte) : dans un handler **générateur**,
  l'action se lance par `yield*` ; un `return` de l'action ne l'exécute pas (seuls les handlers fonctions
  simples exécutent ce qu'ils renvoient).
- **Focus au clic** : un clic donne les touches à l'élément le plus proche (lui ou un parent) qui écoute
  `keydown` ou porte un `tabindex` ; sans focus, les touches vont au premier élément de l'arbre qui les
  prend (avant : au premier élément tout court, souvent un `row` sans handler) ; un focus sur un élément
  retiré de l'arbre est ignoré.
- **Défilement par boîte** : `box({ height })` ne laisse passer que `height` lignes de contenu, défilées
  pour garder la ligne en surbrillance en vue ; un cadre affiche sa position dans son bord bas (`4-8/8`).
  La surbrillance est lue sur l'élément (`inverse`), plus sur les codes ANSI.
- **Caractères larges** : CJK, pleine chasse et emoji comptent 2 cellules, marques combinantes et
  sélecteurs de variante 0 (`ɵcraftTextCellWidth`, plages courtes, pas la table Unicode entière) ; la coupe
  ne laisse jamais un caractère large à cheval sur le bord.
- Démo : ↓ borné à la dernière tâche (il ne l'était pas : Entrée visait une tâche absente), 8 tâches dans
  un cadre de 5 lignes, aide sous le cadre. Essayé sous `script` : ↓ ×6 défile (`4-8/8`), un clic dans la vue
  défilée sélectionne la bonne tâche, Entrée la coche.
- **Défilement avec mémoire** : chaque vue défilée (boîte, ou écran entier) garde sa position d'un dessin
  à l'autre et ne bouge que du nécessaire pour montrer la ligne en surbrillance, et seulement quand celle-ci
  a changé (comme une liste) ; avant, elle se recentrait et revenait en haut dès que la sélection y tenait.
- **Molette** : `wheel` (`deltaY` -1 / 1) tiré sur l'élément sous le pointeur ; sauf `preventDefault()`, il
  fait défiler la boîte défilée la plus proche (sinon l'écran), bornée aux extrémités.
- **Couleur de cadre** : `box({ color })` colore le cadre, le contenu garde ses couleurs.
- **Bug DOM trouvé en route (corrigé)** : `wheel` manquait à `HOST_EVENT_NAMES` (`host-properties.ts`) ;
  `div({ wheel: fn })` passait le typage mais `fn` était lié comme valeur réactive et appelé sans événement.
  Non-régression jsdom dans `host-event-names.spec.ts` (échouait avant). La liste de la règle ESLint
  `component-host-properties.cjs` est tenue en miroir par un test de dev-tools : `wheel` y est ajouté aussi
  (ce test m'avait signalé l'oubli).
- **Les autres événements du DOM sur un élément** : `ELEMENT_EVENT_NAMES` = `HOST_EVENT_NAMES` + les 69 autres
  noms de `GlobalEventHandlersEventMap` (`focusin`, `drop`, `transitionend`, `toggle`…, sans les `webkit*`),
  utilisé par l'élément seul (`eventNameFor`). `HOST_EVENT_NAMES`, qui décide quelles clés d'un appel de
  composant vont à l'élément racine au lieu des entrées, ne bouge pas : `progress`, `select`, `toggle`
  restent des entrées possibles. Spec jsdom : rien ne s'exécute au rendu, chaque handler reçoit son
  événement (vérifiée en échec avec l'ancienne liste ; une première version passait par coïncidence, les
  handlers étant appelés une fois au rendu comme valeurs réactives).
- **Écart antérieur relevé, non corrigé** : au typage, un appel de composant accepte déjà tous les
  événements DOM de son élément racine (`Meter({ progress })` est typé comme handler de `div`), alors qu'à
  l'exécution seul `HOST_EVENT_NAMES` est renvoyé à la racine. Épinglé par un `@ts-expect-error` commenté
  dans `host-event-names.spec.ts`. À décider : restreindre le type à `HOST_EVENT_NAMES`, ou élargir la liste.
- **Couleur de fond** : `text({ background })`, dessinée par le terminal (codes 40-47 / 100), ignorée par
  le cadre texte.
- Essayé sous `script` : molette ↓ ×3 (`1-5` → `2-6` → `4-8`, arrêt en bas), puis ↓ sélectionne une tâche
  hors de la vue et la vue revient juste ce qu'il faut (`2-6`) ; cadre en cyan.
- Limites restantes : caractères larges par plages courtes ; fond limité aux lignes de texte. OpenTUI apporterait ça ; le contrat suffit pour le brancher.

### Bascule des specs vers Node / le TestHost — FAITE pour ce qui se bascule tel quel

- 23 fichiers de spec sans environnement déclaré (donc jsdom par défaut) passaient tels quels sous
  Node : ils portent maintenant `// @vitest-environment node`. Sur ces 23 fichiers : 3,6 s → 1,9 s,
  9,7 s d'environnement cumulé en moins.
- 2 specs de rendu passées au TestHost (`match-node.spec.ts`, `component-props-batch.spec.ts`),
  avec un nouvel helper `craftTestGet(root, match)` (lève si rien ne correspond).
- Suite complète : environnement 27-28 s → **15,4 s**.
- **Environnement par défaut de `libs/component` passé à `node`** (`vitest.config.ts`) : les 18 fichiers
  qui ont besoin du DOM portent maintenant `// @vitest-environment jsdom`. Chaque spec déclare donc son
  environnement, et une nouvelle spec démarre sans jsdom.
- Durée murale de la suite inchangée (~41 s) : elle est dominée par les tests eux-mêmes (55 s cumulées,
  surtout le rejeu de debug), pas par l'environnement.
- Le reste (46 fichiers en jsdom) teste le DOM lui-même (rejeu de debug, focus, `isConnected`,
  défilement…) : à basculer au cas par cas, quand une spec ne vérifie que de la logique.

### Props de composant renvoyées à la racine — écart type/exécution RÉSOLU

- Avant : `HostProps = ElementProps<'div'>`, donc le type d'un appel de composant acceptait tous les
  événements et toutes les propriétés d'un `div`, alors que l'exécution ne renvoie à la racine que
  `HOST_EVENT_NAMES` et `HOST_PROPERTY_NAMES`. Le reste était sans effet, et une entrée nommée comme un
  événement DOM non renvoyé (`progress`, `toggle`) se faisait typer comme un handler.
- Maintenant : `HOST_EVENT_NAME_LIST` / `HOST_PROPERTY_NAME_LIST` (`as const`, host-properties.ts) donnent
  les types `HostEventName` / `HostPropertyName`, et `HostProps` est un `Pick` de ces seuls noms
  (+ `on${Capitalize}`, `class`, `style`, `attrs`, `data-*`, `aria-*`). Assertions de type dans
  `host-event-names.spec.ts`, vérifiées en échec sur l'ancien type.
- Coût : +0,5 % d'instanciations sur les specs de libs/component (7 318 014 → 7 357 102).
- Vérifié : tsc à 0 sur component, ui, docs-ui, core, demo-terminal, debug-session-dashboard,
  quickstart-effect ; démo à ses 11 erreurs antérieures ; component 694, eslint-rules 887, ui 193 verts.
  demo-stream / demo-effect : erreurs antérieures (références non construites TS6305, typage stream/effect).

### Revue de la PR #59 — corrigée

1. **Texte de l'app envoyé tel quel au terminal (P1)** : `ɵcraftTextSafe` (text-host.ts) change sauts de ligne
   et tabulations en espaces et retire les contrôles C0, DEL et C1, avant le calcul de largeur, pour les
   `text`, les nœuds texte et les titres de `box`. Une couleur inconnue est ignorée (plus de `\x1b[undefinedm`).
2. **Montage refusé à moitié (P2)** : `mountCraftComponentOnHost` retire de la racine ce qu'il y a inséré
   (ce que la racine tenait avant reste) et détruit son injecteur ; `bootstrapCraftOnHost` détruit l'injecteur
   d'app, donc les `DestroyRef` posés au démarrage tournent. Le montage DOM (`mountCraftComponent`) n'est pas
   touché.
3. **Capacités annoncées sans être déclenchées (P2)** : le terminal retire `whenIdle`, `whenVisible`, `dialog`,
   `idle`, `reveal` (repli de l'interpréteur : minuterie pour `idle`, chargement immédiat pour `viewport`) ;
   `bodyOf` rend la racine, donc un portail vers `body` est dessiné en bas de l'écran.
4. **Entrée coupée entre deux `data` (P2)** : `ɵcraftTerminalReader` garde un `TextDecoder` en flux et le début
   d'une séquence inachevée ; un `ESC` seul devient `Escape` après 30 ms sans suite.
5. **Nœuds non objets (P2)** : `CraftHost<Node extends object>` (et `CraftHostDialog`, `provideCraftHost`,
   lectures du locator).

- API de montage sur hôte, hôte texte et terminal marqués `@experimental`.
- Vérifié : component 706 (dont 12 nouvelles specs, celles de 1 et 2 vérifiées en échec sur l'ancien code),
  demo-terminal 6, tsc à 0 (component, core, ui, demo-terminal).

## Décisions à prendre

1. **Ancres** gardées (commentaires sur le DOM, objets invisibles ailleurs) plutôt que des plages
   calculées comme Effect UI : le TestHost montre que ça suffit. Recommandation : les garder.
2. Exposer `renderCraftComponentOnTestHost` tel quel, ou le fondre dans `renderCraftComponent({ host })` ?
   Recommandation : séparé. Les deux renvoient des racines de types différents (`element: Element` contre
   `root: CraftTestElement`) ; une option `host` voudrait une surcharge par hôte pour rester typée.
3. Exposer `mountCraftComponentOnHost`, `bootstrapCraftOnHost` et `createCraftTerminalHost` dans l'API
   publique (ils le sont aujourd'hui), ou les marquer `ɵ` le temps de l'expérience ?

## Conflits connus

- `interpreter.ts` a 6 lignes modifiées non commitées dans `main` ; le diff de cette branche sur ce
  fichier est large (types opaques), à rebaser tôt.
- La PR #21 (renderer à la demande) touche `interpreter.ts` et sa spec, et est en conflit avec `main`.
- `apps/framework-benchmark/*.mjs` patche des chaînes de `interpreter.ts` (prototypes) : à revoir
  s'ils sont encore utilisés.
