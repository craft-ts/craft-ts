# Catalogue des cas limites

> Fichier généré par `scripts/gen-catalog.py` à partir des titres des specs : ne pas l’éditer à la main (les entrées sans test sont dans le script).

Légende : ✅ couvert par un test qui passe · 🟡 couvert partiellement · ❌ non pris en charge (test `it.fails` / `it.todo`, ou entrée sans test) · ➖ non applicable (justifié).

## Sources de référence (commits figés)

| Dépôt | Commit |
|---|---|
| [solid](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | `408c35380a` |
| [vue core](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | `c38f697f17` |
| [preact signals](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | `d02daec302` |
| [tanstack query](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | `d6d7b71140` |
| [tanstack router](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | `fa877e3b18` |
| [todomvc](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | `ff43b02e59` |
| [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark/tree/6f78e67416fbdd6b7b014323059cb3cab42e545e) | `6f78e67416` |
| [solid-start](https://github.com/solidjs/solid-start/tree/bd18300ce2bc69aeab427378798443ed3125f94a) | `bd18300ce2` |
| [effect-smol](https://github.com/Effect-TS/effect-smol/tree/3a1128c7684e04d34d9f541f77adaac38a513056) | `3a1128c768` |
| [sigil](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | `756f666de0` |

Les liens de la colonne « Source » pointent vers l’arbre du dépôt au commit figé ci-dessus ; le nom du fichier/test d’origine est donné en texte. Les cas empruntés à React, Vue `runtime-dom`, TanStack Form et react-hook-form citent le titre usuel du test mais n’ont **pas** été vérifiés contre un clone : à confirmer avant de les citer ailleurs.

## Réactivité (noyau) (`REACT-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| REACT-01 | diamant : chaque nœud est recalculé une fois par changement, sans glitch | [sigil packages/sigil/test/signal.test.ts « runs a diamond once per change, without glitches »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/reactivity/kernel.spec.ts |
| REACT-02 | diamant + queue : le consommateur final ne voit jamais un état intermédiaire | [preact packages/core/test/signal.test.tsx « should only update every signal once (diamond graph + tail) »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-03 | diamant irrégulier + queues : une seule évaluation par nœud | [preact « should only update every signal once (jagged diamond graph + tails) »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-04 | computed paresseux : rien n’est évalué avant la première lecture | [sigil signal.test.ts « computes lazily and caches until a source changes »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/reactivity/kernel.spec.ts |
| REACT-05 | bail-out : un computed dont la valeur ne change pas ne notifie pas ses abonnés | [sigil « skips watchers whose computed inputs did not change » / vue computed.spec « should not trigger if value did not change »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/reactivity/kernel.spec.ts |
| REACT-06 | écrire la même valeur (Object.is) ne notifie pas, NaN compris | [vue effect.spec « should not be triggered when the value and the old value both are NaN »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/reactivity/kernel.spec.ts |
| REACT-07 | un computed qui reste `undefined` ne notifie pas, et `undefined` n’est pas « non initialisé » | [sigil « a computed whose value stays undefined does not notify » / preact « should consider undefined value separate from uninitialized value »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/reactivity/kernel.spec.ts |
| REACT-08 | égalité personnalisée : `equal` décide seul si une écriture se propage (mutation en place publiée) | [solid createSignal `equals` / angular craft-signal.spec](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/reactivity/kernel.spec.ts |
| REACT-09 | un computed reste vivant après avoir perdu tous ses abonnés | [vue computed.spec « computed should remain live after losing all subscribers »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/reactivity/kernel.spec.ts |
| REACT-10 | chaîne de 1000 computed : pas de dépassement de pile ni de coût exponentiel | [vue computed.spec « should not lead to exponential perf cost with deeply chained computed »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/reactivity/kernel.spec.ts |
| REACT-11 | batch : plusieurs écritures, un seul rejeu | [sigil « batches writes into one rerun » / preact « should delay writes »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/reactivity/kernel.spec.ts |
| REACT-12 | seul le batch le plus externe publie | [preact « should delay writes until outermost batch is complete »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-13 | batch : lecture de ses propres écritures, signaux et computed | [preact « should read signals written to » / « should read computed signals with updated source signals »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-14 | batch renvoie la valeur du callback et relance ses erreurs | [preact « should return the value from the callback » / « should throw errors thrown from the callback »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-15 | les effets en attente tournent même si le callback du batch lance | [preact « should run pending effects even if the callback throws »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-16 | après un batch, les écritures ne sont plus différées | [preact « should not block writes after batching completed »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-17 | écrire la valeur d’origine dans un batch ne rejoue pas l’effet | [preact « should not rerun an effect for a no-op batch assignment »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-18 | dépendances conditionnelles : la branche inactive ne déclenche plus l’effet | [vue effect.spec « should not be triggered by mutating a property, which is used in an inactive branch » / preact « should conditionally unsubscribe from signals »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-19 | dépendances conditionnelles dans un computed : se désabonne de la branche morte | [sigil « a source read many times, or again after a branch changes, is one edge »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/reactivity/kernel.spec.ts |
| REACT-20 | untracked dans un effet : la lecture n’abonne pas | [preact « untracked › should block tracking inside effects »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-21 | untracked dans un computed | [preact « untracked › should block tracking inside computed signals »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-22 | untracked : les écritures restent permises | [preact « untracked › should not cause signal assignments throw »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-23 | ordre d’exécution : les effets tournent dans l’ordre de création | [vue watch.spec « should ensure correct execution order in batch processing »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/reactivity/kernel.spec.ts |
| REACT-24 | un effet arrêté ne se rejoue plus, et peut être arrêté deux fois | [vue effect.spec « stop » / preact « should allow disposing the effect multiple times »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-25 | arrêt d’un effet à plusieurs dépendances : toutes sont libérées | [vue effect.spec « stop with multiple dependencies »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/reactivity/kernel.spec.ts |
| REACT-26 | un effet peut s’arrêter lui-même pendant son exécution | [preact « should allow disposing a running effect »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-27 | le nettoyage retourné par l’effet tourne avant le rejeu et à l’arrêt | [preact « should call the cleanup callback before the next run » / solid onCleanup](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-28 | un effet qui lance n’empêche pas les autres de tourner et se rejoue à l’écriture suivante | [sigil « a throwing watcher does not stop the others, and runs again on the next write »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/reactivity/kernel.spec.ts |
| REACT-29 | un effet imbriqué est détruit quand son parent se rejoue (arbre d’ownership) | [solid createRoot/owner, preact « should not rerun parent effect if a nested child effect… »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ❌ `it.fails` — F-01 |
| REACT-30 | un effet dont la première exécution lance ne s’abonne à rien | [preact « should not subscribe to anything if first run throws »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-31 | un computed qui lance mémorise l’erreur et ne recalcule qu’après un changement de dépendance | [preact « should store thrown errors and recompute only after a dependency changes »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-32 | une erreur dans un computed ne corrompt pas le graphe (le consommateur se rétablit) | [preact « should keep graph consistent on errors in computeds »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-33 | un effet qui écrit sa propre dépendance converge sans boucle infinie | [vue effect.spec « should avoid implicit infinite recursive loops with itself »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/reactivity/kernel.spec.ts |
| REACT-34 | écriture dans un effet lue par un autre effet : les deux convergent | [solid createEffect « effect writes to signal »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/reactivity/kernel.spec.ts |
| REACT-35 | un computed ne peut pas être écrit | [preact « should throw when writing to computeds »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-36 | cycle direct entre computed : détecté, jamais de boucle infinie | [preact « should detect simple dependency cycles »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/reactivity/kernel.spec.ts |
| REACT-37 | écrire un signal pendant le calcul d’un computed ne casse pas la cohérence du graphe | [vue computed.spec « computed side effect should be able trigger »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/reactivity/kernel.spec.ts |
| REACT-38 | Proxies réactifs profonds / stores (mutation d’objet imbriqué) | [vue core `reactivity/__tests__/reactive.spec.ts` ; solid `createStore`](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ➖ — CraftTS n’a pas de proxy : l’état est un signal de valeurs immuables (`state` + `update`). Le besoin « mutation fine » se traite par `equal` personnalisé (REACT-08). |
| REACT-39 | `readonly` / `toRaw` / `markRaw` | [vue core `reactivity/__tests__/readonly.spec.ts`](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ➖ — Sans proxy, ces utilitaires n’ont pas d’objet. |
| REACT-40 | Phases de flush des effets (`pre` / `post` / `sync`, render-effect vs effect) | [vue core `runtime-core/__tests__/apiWatch.spec.ts` « flush » ; solid `createRenderEffect`](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ❌ — Un seul ordre (création). Voir F-14. |
| REACT-41 | Reprise du propriétaire dans un callback asynchrone (`runWithOwner`, `getOwner`) | [solid `test/owner.spec.ts`](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ❌ — Dépend de l’arbre d’ownership absent du noyau. Voir F-01. |

## Rendu — listes à clé (js-framework-benchmark) (`LIST-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| LIST-01 | create 1 000 rows | [js-framework-benchmark webdriver-ts « 01_run1k »](https://github.com/krausest/js-framework-benchmark/tree/6f78e67416fbdd6b7b014323059cb3cab42e545e) | ✅ src/dom/keyed-list.spec.ts |
| LIST-02 | replace all 1 000 rows : toutes les lignes sont de nouveaux nœuds | « 02_replace1k » | ✅ src/dom/keyed-list.spec.ts |
| LIST-03 | update every 10th row : 100 lignes mises à jour, aucune ligne remontée | « 03_update10th1k_x16 » | ✅ src/dom/keyed-list.spec.ts |
| LIST-04 | select row : une seule ligne porte la classe, l’ancienne est désélectionnée | « 04_select1k » | ✅ src/dom/keyed-list.spec.ts |
| LIST-05 | swap rows (2 ↔ 999) : identité DOM conservée, pas de recréation | « 05_swap1k » | ✅ src/dom/keyed-list.spec.ts |
| LIST-06 | remove one row : un nœud retiré, les 999 autres conservés | « 06_remove-one-1k » | ✅ src/dom/keyed-list.spec.ts |
| LIST-07 | create 10 000 rows : le nombre d’insertions DOM est linéaire (≤ 5 par ligne, ×5 pour ×5 de données) | « 07_create10k » | ✅ src/dom/keyed-list.spec.ts |
| LIST-08 | append 1 000 rows à 1 000 : les 1 000 premières lignes sont conservées | « 08_create1k-after1k_x2 » | ✅ src/dom/keyed-list.spec.ts |
| LIST-09 | clear rows : le DOM est vidé et reste réutilisable | « 09_clear1k_x8 » | ✅ src/dom/keyed-list.spec.ts |
| LIST-10 | réordonner conserve la valeur saisie dans la ligne (état DOM local) | [vue/solid keyed-list « reorder preserves state »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/keyed-list.spec.ts |
| LIST-11 | réordonner conserve le focus et la sélection du champ actif | [vue core runtime-core « keyed children move keeps focus »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/keyed-list.spec.ts |
| LIST-12 | bloc `empty` : affiché pour une liste vide, retiré dès qu’une ligne arrive | [craft interpreter.spec « renders the empty block » / solid <For fallback>](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/keyed-list.spec.ts |
| LIST-13 | clés dupliquées : pas de crash, DOM cohérent avec la liste | [vue runtime-core « duplicate keys warning », solid <For> sans clé unique](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/keyed-list.spec.ts |
| LIST-14 | le même item déplacé deux fois de suite garde son nœud | [sigil examples/todos « reorder twice »](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/dom/keyed-list.spec.ts |
| LIST-15 | Variante non keyée (rendu par index) du benchmark | [js-framework-benchmark `frameworks/non-keyed`](https://github.com/krausest/js-framework-benchmark/tree/6f78e67416fbdd6b7b014323059cb3cab42e545e) | ➖ — `forNode` exige `track` : pas de mode non keyé, c’est voulu. |
| LIST-16 | Virtualisation de très longues listes | [TanStack Virtual](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ➖ — Hors périmètre d’un framework de rendu. |

## Rendu — champs contrôlés (`INPUT-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| INPUT-01 | la valeur affichée vient de la propriété `value`, pas de l’attribut | [vue runtime-dom props.spec « value » / react ReactDOMInput « should control a value in reentrant events »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |
| INPUT-02 | réécrire la même valeur ne déplace pas le curseur (insertion au milieu) | [react ReactDOMInput « should not set a value if the input stays the same » / preact controlled « cursor position »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/dom/inputs.spec.ts |
| INPUT-03 | un handler qui transforme la saisie (majuscules) : le DOM reflète l’état transformé | react « should control a value that is transformed » | ✅ src/dom/inputs.spec.ts |
| INPUT-04 | un handler qui refuse la saisie : le champ revient à l’état (« controlled revert ») | react ReactDOMInput « should restore controlled state after a rejected change » | ✅ src/dom/inputs.spec.ts |
| INPUT-05 | pendant une composition IME, la valeur n’est pas réécrite par un handler qui reformate | [react ReactDOMInput « composition » / preact « IME »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/dom/inputs.spec.ts |
| INPUT-06 | checkbox : la propriété `checked` suit l’état, et revient à l’état si le handler refuse | [react ReactDOMInput « should control checked » / vue props.spec « checked »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |
| INPUT-07 | textarea : valeur contrôlée par propriété | [vue props.spec « textarea value »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |
| INPUT-08 | select : `value` appliqué quand les options sont rendues après coup | [sigil examples/kitchen-sink FRICTION « <select value> after a remount » / react ReactDOMSelect](https://github.com/neolectron/sigil/tree/756f666de0c501d12f3df645979938a969c368f8) | ✅ src/dom/inputs.spec.ts |
| INPUT-09 | changer le type d’input réactivement conserve la valeur | [preact controlled « type change »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/dom/inputs.spec.ts |
| INPUT-10 | Édition riche `contenteditable` (sélection, historique) | react `ReactDOMInput` / ProseMirror | ➖ — Hors périmètre. |

## Rendu — attributs vs propriétés (`ATTR-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| ATTR-01 | attribut booléen faux/null/undefined est retiré, vrai est présent | [vue props.spec « boolean attributes » / solid dom-expressions](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |
| ATTR-02 | `disabled` est une propriété : faux retire l’attribut | react ReactDOMComponent « should not set boolean attributes to false » | ✅ src/dom/inputs.spec.ts |
| ATTR-03 | aria-* booléen est sérialisé "true"/"false", pas supprimé | react « aria attributes » | ✅ src/dom/inputs.spec.ts |
| ATTR-04 | class : chaîne, tableau et objet conditionnel | [vue runtime-dom modules/class.spec / solid classList](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |
| ATTR-05 | style objet : valeur retirée quand elle devient null, mise à jour sans toucher aux autres | [vue runtime-dom modules/style.spec « remove property »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |
| ATTR-06 | innerHTML brut est refusé sans sanitizer explicite (sécurité par défaut) | [react « dangerouslySetInnerHTML » / vue props.spec « innerHTML »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |
| ATTR-07 | un attribut `on*` en ligne est refusé (XSS) | react « should not allow inline event handler strings » | ✅ src/dom/inputs.spec.ts |
| ATTR-08 | URL `javascript:` refusée dans href | [react « should reject javascript: URLs » / vue « sanitize »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/inputs.spec.ts |

## Rendu — événements (`EVENT-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| EVENT-01 | un clic appelle le handler une fois, avec currentTarget = l’élément lié | [preact events.test « should only call the handler once »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/dom/events.spec.ts |
| EVENT-02 | ordre de propagation : cible d’abord, puis ancêtres (bubbling) | [react SimpleEventPlugin « bubble order » / solid delegation](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/events.spec.ts |
| EVENT-03 | stopPropagation d’un enfant empêche le handler du parent | [react « stopPropagation » / solid dom-expressions « delegated stopPropagation »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/events.spec.ts |
| EVENT-04 | un élément inséré après coup (ifNode) reçoit ses événements | [solid delegation « dynamically inserted node »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/events.spec.ts |
| EVENT-05 | après démontage, un clic sur le nœud détaché n’appelle plus le handler | [vue runtime-dom modules/events.spec « should unmount listeners »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/events.spec.ts |
| EVENT-06 | un handler qui lance n’empêche pas les frères ni l’application de continuer | react « errors in event handlers are rethrown, not swallowed » | ✅ src/dom/events.spec.ts |
| EVENT-07 | un handler qui écrit deux signaux ne provoque qu’un rendu | [react « batching of events » / preact « batch in handler »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/dom/events.spec.ts |
| EVENT-08 | submit : preventDefault est possible depuis le handler (pas de navigation) | react « submit prevents default » | ✅ src/dom/events.spec.ts |
| EVENT-09 | événements non bubblants (focus/blur) : écoutés sur la cible | [react « focus/blur » / solid « non-delegated events »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/events.spec.ts |
| EVENT-10 | un handler est remplacé quand son template change, sans double appel | [preact events.test « should update event handlers »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/dom/events.spec.ts |
| EVENT-11 | clavier : keydown reçoit `key`, et Enter/Escape sont distinguables | [todomvc spec « Escape cancels edit »](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/dom/events.spec.ts |
| EVENT-12 | Délégation d’événements au niveau du document (perf. et ordre) | [solid `dom-expressions` délégation](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ➖ — CraftTS lie un écouteur par élément ; l’ordre de propagation est celui du DOM (EVENT-02). |

## Rendu — montage conditionnel, fragments (`COND-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| COND-01 | ifNode : la branche fausse est démontée, ses effets et DestroyRef nettoyés | [solid <Show> « disposes children » / vue v-if « unmount »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/conditional.spec.ts |
| COND-02 | ifNode : une écriture sans effet sur la condition ne remonte pas la branche | [solid <Show> « keeps node identity »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/conditional.spec.ts |
| COND-03 | l’état local d’un enfant est réinitialisé après démontage puis remontage | react « state is reset on remount » | ✅ src/dom/conditional.spec.ts |
| COND-04 | fragment : une branche conditionnelle au milieu de frères garde l’ordre des nœuds | [vue rendererFragment.spec « patch fragment children »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/conditional.spec.ts |
| COND-05 | valeurs rendues : 0 s’affiche, null/undefined/false ne rendent rien | react ReactDOMServerIntegrationElements « renders falsy values » | ✅ src/dom/conditional.spec.ts |
| COND-06 | le texte est inséré comme texte (jamais interprété comme HTML) | react « escapes text content » | ✅ src/dom/conditional.spec.ts |
| COND-07 | ifNode imbriqué dans une liste : retirer la ligne démonte ses branches | [vue « v-for + v-if cleanup »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/dom/conditional.spec.ts |

## Rendu — portails (`PORTAL-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| PORTAL-01 | le contenu est rendu sous <body>, hors de l’hôte, reste réactif et est retiré au démontage | [react createPortal « renders into a different container » / solid <Portal>](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/conditional.spec.ts |
| PORTAL-02 | portail conditionnel : retiré et recréé sans doublon | [solid <Portal> « toggle »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/dom/conditional.spec.ts |
| PORTAL-03 | un clic dans le portail atteint son handler (DOM hors de l’hôte) | react « events through portals » | ✅ src/dom/conditional.spec.ts |

## Cycle de vie (`LIFE-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| LIFE-01 | destroy() libère une seule fois et est idempotent | craft lifecycle.spec « component destruction » | ✅ src/dom/conditional.spec.ts |

## Asynchrone — requêtes (`ASYNC-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| ASYNC-01 | course : une réponse lente d’un ancien paramètre n’écrase pas la plus récente | [TanStack queryObserver.test « should not update with stale data »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-02 | annulation : le chargement remplacé reçoit un abortSignal annulé | [TanStack query.test « should cancel the query when the signal is consumed »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-03 | déduplication : lire plusieurs fois et réécrire des paramètres égaux ne relance pas le chargement | [TanStack queryClient.test « fetchQuery should dedupe »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-04 | valeur conservée pendant le rechargement (keepPreviousData) et effaçable | [TanStack « keepPreviousData » / pagination](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-05 | `enabled: false` : des paramètres `undefined` ne chargent pas, puis chargent dès qu’ils existent | [TanStack useQuery « enabled »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-06 | requêtes dépendantes : la seconde attend la valeur de la première | [TanStack « dependent queries »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-07 | requêtes parallèles indépendantes : les deux chargent sans s’attendre | [TanStack useQueries](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-08 | erreur du loader : statut exception, valeur indéfinie, récupération au changement de paramètre | [TanStack query.test « should set error state »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-09 | exception métier typée : valeur absente, `exception()` exposé sans lancer | [TanStack « throwOnError »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-10 | retry avec backoff exponentiel jusqu’au succès | [TanStack retryer.test « should retry specified number of times »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-11 | retry épuisé : l’exception finale est exposée, pas de boucle infinie | [TanStack retryer.test « should stop retrying after the max »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-12 | reload() relance le chargement en gardant la valeur affichée | [TanStack « refetch keeps data »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-13 | reload() pendant un chargement : une seule valeur finale, l’ancien chargement est annulé | [TanStack query.test « cancelRefetch »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-14 | revenir à des paramètres déjà chargés réutilise le cache (staleTime) | [TanStack queryClient.test « staleTime »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-15 | rechargement périodique (`refetchInterval`) | [TanStack queryObserver.test « refetchInterval »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-16 | Rechargement au retour de focus / à la reconnexion | [query `queryClient.test.tsx` « focusManager / onlineManager »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ❌ — Focus : `insertReloadOnFocus` (injectable via `BrowserWindow`). Reconnexion (`online`) : pas de gestionnaire. Voir F-21. |
| ASYNC-17 | Requêtes infinies (`useInfiniteQuery`, pages cumulées, `fetchNextPage`) | [query `packages/query-core/src/tests/infiniteQueryBehavior.test.tsx`](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ❌ — Pas de primitive ; on cumule à la main dans un `state`. Voir F-22. |
| ASYNC-18 | une entrée inactive est ramassée après gcTime : la revisiter la recharge | [TanStack queryCache.test « gc »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/query.spec.ts |
| ASYNC-19 | File de mutations hors ligne, reprise à la reconnexion (`networkMode`) | [query `mutations.test.tsx` « paused »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ❌ — Voir F-23. |
| ASYNC-20 | Devtools de requêtes | [query `packages/query-devtools`](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ➖ — Hors périmètre du noyau ; `@craft-ts/core/devtools` existe mais n’est pas évalué ici. |

## Asynchrone — mutations (`MUT-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| MUT-01 | la mutation passe idle → loading → resolved et expose sa valeur | [TanStack mutations.test « mutate »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |
| MUT-02 | mutations qui se chevauchent : la dernière gagne, la première est annulée | [TanStack useMutation « should only keep the last result » / docs mutations « one in-flight run replaces the previous one »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |
| MUT-03 | deux mutations avec les mêmes paramètres sont deux exécutions | [TanStack mutations.test « same variables twice »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |
| MUT-04 | mutation en erreur : statut exception, pas de rejet non géré, nouvel essai possible | [TanStack useMutation « should not throw unhandled »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |
| MUT-05 | invalidation : une mutation réussie recharge la requête liée | [TanStack « invalidateQueries onSuccess »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |
| MUT-06 | mise à jour optimiste : la liste change dès le début de la mutation | [TanStack useMutation « optimistic updates via onMutate »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |
| MUT-07 | optimiste + échec : retour à l’état serveur (rollback par rechargement) | [TanStack « optimistic update rollback onError »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |
| MUT-08 | la réponse d’une mutation annulée ne met pas à jour la requête (pas de résultat périmé) | docs react-on-mutation « an aborted or superseded load cannot report a stale result » | ✅ src/async/mutation.spec.ts |

## Asynchrone — tâches interruptibles (`TASK-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| TASK-01 | cancelLoading() interrompt la tâche : abortSignal levé, résultat tardif ignoré | [effect-ui uploads « cancel an in-flight upload »](https://github.com/Effect-TS/effect-smol/tree/3a1128c7684e04d34d9f541f77adaac38a513056) | ✅ src/async/mutation.spec.ts |
| TASK-02 | relancer après annulation repart de zéro et aboutit | [effect-ui uploads « retry after cancel »](https://github.com/Effect-TS/effect-smol/tree/3a1128c7684e04d34d9f541f77adaac38a513056) | ✅ src/async/mutation.spec.ts |
| TASK-03 | destruction de l’injecteur pendant le chargement : annulation, aucune écriture tardive | [TanStack « query.destroy / unmount aborts »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/async/mutation.spec.ts |

## Routage — correspondance et search typé (`ROUTE-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| ROUTE-01 | un changement de paramètre seul garde le composant vivant et met à jour son input | [TanStack router-core « same route, new params » / craft router-outlet.spec « keeps the live component when only a path param changes »](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/router.spec.ts |
| ROUTE-02 | navigation vers une route inconnue retombe sur `**` | [TanStack « notFoundComponent »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| ROUTE-03 | search typé : décodage via codec, repli sur la valeur par défaut si invalide | [TanStack search-validator-adapters « zod validateSearch fallback »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| ROUTE-04 | Masquage de route (`mask`) et réécriture d’URL | [router `packages/router-core/tests/` « mask »](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ➖ — Aucun équivalent ni besoin identifié. |
| ROUTE-05 | Génération de routes par fichiers | [router `@tanstack/router-generator`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ➖ — Les routes sont du code (`craftRoutes`). |
| ROUTE-06 | conserver / retirer des paramètres de recherche sur les liens | [TanStack search-middleware « retainSearchParams / stripSearchParams »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |

## Routage — guards (`GUARD-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| GUARD-01 | route authentifiée : sans session, canActivate redirige vers /login et ne rend jamais la page | [TanStack authenticated-routes « beforeLoad redirect »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| GUARD-02 | route authentifiée : avec session, la page s’affiche | [TanStack authenticated-routes « logged in »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |

## Routage — navigation (`NAV-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| NAV-01 | redirectTo remplace l’entrée d’historique (pas d’entrée fantôme pour Back) | [TanStack router-core « redirect replaces »](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/router.spec.ts |
| NAV-02 | Back/Forward navigateur : popstate réaffiche la page précédente | [TanStack « history back/forward »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| NAV-03 | clic modifié (ctrl/meta/shift/alt, bouton milieu, target=_blank) non intercepté par le lien | [TanStack Link « modified click »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| NAV-04 | navigations concurrentes : la réponse tardive de l’ancienne navigation est ignorée | [TanStack router-core « latest navigation wins » / craft router-outlet-cancel.spec](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/router.spec.ts |

## Routage — loaders / pending (`LOAD-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| LOAD-01 | pending UI : la page quittée reste (stay), puis le pending apparaît, puis la cible | [TanStack pendingMs/pendingMinMs « pending component »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| LOAD-02 | navigation rapide (sous stayMs) : jamais de pending ni de page blanche | [TanStack « pendingMs avoids flash »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| LOAD-03 | resolvers parent + enfant en parallèle : durée ≈ max, pas somme | [TanStack « loaders run in parallel »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |
| LOAD-04 | données différées : le squelette s’affiche tout de suite, le contenu remplace à la résolution | [TanStack deferred-data « defer + Await »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |

## Routage — blocage (`BLOCK-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| BLOCK-01 | bloquer la navigation tant qu’un formulaire est modifié (Stay / Leave, Back inclus) | [TanStack navigation-blocking « useBlocker »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |

## Routage — lien en attente (`LINK-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| LINK-01 | les liens vers la page attendue sont marqués jusqu’à son affichage | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-02 | page affichée tout de suite : l’attribut n’est jamais rendu | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-03 | navigation dépassée : ancien lien nettoyé, fin tardive ignorée | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-04 | retour arrière et navigation par code : même URL (paramètres et ancre) | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-05 | redirection d’une garde : la cible prend le relais | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-06 | redirectTo calculé : seule la nouvelle cible reste en attente | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-07 | garde refusée (stay, écran d’exception, erreur globale, redirection) : nettoyage | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-08 | échec du chargement de la page ou des routes enfants : nettoyage | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-09 | sans route correspondante ou sans outlet : aucun lien bloqué | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-10 | la valeur `data-status` de l’application est conservée | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-11 | lien détruit pendant l’attente | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-12 | outlet imbriqué : le lien attend la page enfant | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-13 | côté serveur : attribut jamais posé | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-14 | routes enfants en chargement, navigation dépassée : la page affichée n’est pas en attente | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-15 | redirectTo calculé en cours, navigation dépassée : la page affichée n’est pas en attente | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |
| LINK-16 | retour vers une page dont les routes enfants chargent encore : de nouveau en attente | [TanStack Link `data-status`](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/routing/pending-link.spec.ts |

## Routage — scroll (`SCROLL-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| SCROLL-01 | restauration du scroll de la fenêtre au Back, et par élément (data-scroll-restoration-id) | [TanStack scroll-restoration](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |

## Routage — préchargement (`PRELOAD-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| PRELOAD-01 | précharger les données d’une route à l’intention (hover/focus) puis réutiliser à la navigation | [TanStack Link preload="intent"](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/routing/router.spec.ts |

## Port — kitchen-sink TanStack Router (`KS-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| KS-01 | la page d’accueil, la navigation par lien et le 404 | kitchen-sink « __root + index + notFound » | ✅ src/ports/kitchen-sink/kitchen-sink.spec.ts |
| KS-02 | le filtre de recherche est dans l’URL, typé, avec repli pour une page invalide | (sans source publique : cas dérivé du comportement attendu) | ✅ src/ports/kitchen-sink/kitchen-sink.spec.ts |
| KS-03 | taper dans le filtre met à jour l’URL et la liste sans remonter la page | kitchen-sink « Link search={…} » | ✅ src/ports/kitchen-sink/kitchen-sink.spec.ts |
| KS-04 | pending pendant le loader, puis détail ; l’activité différée affiche d’abord un squelette | (sans source publique : cas dérivé du comportement attendu) | ✅ src/ports/kitchen-sink/kitchen-sink.spec.ts |
| KS-05 | sans session, /secret redirige vers /login | (sans source publique : cas dérivé du comportement attendu) | ✅ src/ports/kitchen-sink/kitchen-sink.spec.ts |
| KS-06 | avec session, /secret s’affiche | (sans source publique : cas dérivé du comportement attendu) | ✅ src/ports/kitchen-sink/kitchen-sink.spec.ts |
| KS-07 | après connexion, retour à l’URL initialement demandée | authenticated-routes « redirect: location.href » | ✅ src/ports/kitchen-sink/kitchen-sink.spec.ts |

## Formulaires (`FORM-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| FORM-01 | soumission invalide : le loader n’est pas appelé, `hasAttemptedSubmit` passe à vrai | [TanStack/form FormApi.spec « onSubmit validation blocks submission »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/forms/forms.spec.ts |
| FORM-02 | validateur de longueur minimale : invalide puis valide après correction | [TanStack/form « field validators »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/forms/forms.spec.ts |
| FORM-03 | double soumission pendant l’envoi : un seul appel du loader | [react-hook-form « isSubmitting guards double submit » / TanStack/form « canSubmit »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/forms/forms.spec.ts |
| FORM-04 | exception serveur typée exposée sur le formulaire, sans lancer | [effect-ui forms « server errors map to the form »](https://github.com/Effect-TS/effect-smol/tree/3a1128c7684e04d34d9f541f77adaac38a513056) | ✅ src/forms/forms.spec.ts |
| FORM-05 | une nouvelle soumission réussie efface l’exception précédente | [TanStack/form « errors cleared on resubmit »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/forms/forms.spec.ts |
| FORM-06 | soumission interrompue par reset() : l’état revient à neuf et la réponse tardive est ignorée | [TanStack/form « reset during submit »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/forms/forms.spec.ts |
| FORM-07 | succès : le formulaire peut être réinitialisé et resoumis | [TanStack/form « submit after reset »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/forms/forms.spec.ts |
| FORM-08 | la valeur envoyée est celle validée au moment du submit, pas une modification ultérieure | react-hook-form « handleSubmit snapshot » | ✅ src/forms/forms.spec.ts |

## Port — TodoMVC (`TODO-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| TODO-01 | should focus on the todo input field | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-02 | starts with nothing | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-03 | should hide #main and #footer | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-04 | should allow me to add todo items | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-05 | should clear text input field when an item is added | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-06 | should append new items to the bottom of the list | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-07 | should trim text input | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-08 | should show #main and #footer when items added | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-09 | should allow me to mark all items as completed | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-10 | should allow me to clear the complete state of all items | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-11 | complete all checkbox should update state when items are completed / cleared | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-12 | should allow me to mark items as complete | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-13 | should allow me to un-mark items as complete | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-14 | should allow me to edit an item | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-15 | should hide other controls when editing | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-16 | should save edits on blur | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-17 | should trim entered text | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-18 | should remove the item if an empty text string was entered | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-19 | should cancel edits on escape | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-20 | should display the current number of todo items | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-21 | should display the correct text | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-22 | should remove completed items when clicked | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-23 | should be hidden when there are no items that are completed | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-24 | should persist its data | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-25 | should allow me to display active items | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-26 | should respect the back button | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-27 | should allow me to display completed items | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-28 | should allow me to display all items | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |
| TODO-29 | should highlight the currently applied filter | [tastejs/todomvc `cypress/e2e/spec.cy.js`](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a) | ✅ src/ports/todomvc/todomvc.spec.ts |

## SSR / hydratation (`SSR-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| SSR-01 | le texte dynamique est échappé dans le HTML serveur | [react ReactDOMFizzServer « escapes text » / vue ssr « escape »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/ssr/ssr.spec.ts |
| SSR-02 | deux rendus identiques produisent le même HTML (déterminisme) | react Fizz « deterministic ids » | ✅ src/ssr/ssr.spec.ts |
| SSR-03 | l’hydratation réutilise les nœuds serveur, sans désaccord ni rechargement | [solid client-hydration.spec / vue ssrHydrate « should not warn on matching DOM »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/ssr/ssr.spec.ts |
| SSR-04 | désaccord de balise : seul le sous-arbre fautif est remonté, les frères sont conservés | [vue ssrHydrate « tag mismatch » / react ReactDOMHydrationDiff](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/ssr/ssr.spec.ts |
| SSR-05 | désaccord de texte : le client corrige le contenu sans perdre l’élément | [vue ssrHydrate « text mismatch » / solid hydration-latch](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/ssr/ssr.spec.ts |
| SSR-06 | liste à clé hydratée : les lignes sont déplacées en place, pas recréées | [solid hydration « For » / vue « v-for hydration »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/ssr/ssr.spec.ts |
| SSR-07 | requêtes concurrentes : l’état d’une requête ne fuit pas dans une autre | [react Fizz « concurrent requests » / solid « multiple-instances.spec »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/ssr/ssr.spec.ts |
| SSR-08 | une source async sans politique SSR déclarée est refusée explicitement (pas de blocage silencieux) | [vue « Suspense on server » / react Fizz « missing boundary »](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/ssr/ssr.spec.ts |
| SSR-09 | `ssr: client` : le serveur rend le repli sans attendre la source, qui reste côté client | react Suspense « client-only boundary » | ✅ src/ssr/ssr.spec.ts |

## Types — code interdit (`TYPE-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| TYPE-01 | <img> sans `alt` | a11y par construction (hyperscript.spec « requires alt on img ») | ✅ src/types/forbidden.spec.ts |
| TYPE-02 | `checked` sur un input texte | react DOM types « checked only on checkbox » | ✅ src/types/forbidden.spec.ts |
| TYPE-03 | `files` sur une checkbox | (sans source publique : cas dérivé du comportement attendu) | ✅ src/types/forbidden.spec.ts |
| TYPE-04 | écrire un signal avec une valeur du mauvais type | [solid createSignal<number>](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/types/forbidden.spec.ts |
| TYPE-05 | un computed n’est pas inscriptible | [preact « should throw when writing to computeds »](https://github.com/preactjs/signals/tree/d02daec302161c6d5abff4cc8cee0abb912799d7) | ✅ src/types/forbidden.spec.ts |
| TYPE-06 | mutation : l’argument de `mutate` suit `method` | [tanstack/query useMutation<TVariables>](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/types/forbidden.spec.ts |
| TYPE-07 | query : `params` du loader est celui de la source | [tanstack/query queryFn context](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/types/forbidden.spec.ts |
| TYPE-08 | composant : input obligatoire manquant | [solid/react « required props »](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/types/forbidden.spec.ts |
| TYPE-09 | route : une exception non gérée par `handleExceptions` est refusée à l’appel | [tanstack/router « typed errors » / craft routes-ux.spec « rejects a missing code »](https://github.com/TanStack/router/tree/fa877e3b188994d902421407c71db3dca2c65c68) | ✅ src/types/forbidden.spec.ts |
| TYPE-10 | forNode : le gabarit reçoit l’item typé par la source | [solid <For each>](https://github.com/solidjs/solid/tree/408c35380adc44ceb0aad7fa011ab8421b040be6) | ✅ src/types/forbidden.spec.ts |
| TYPE-11 | state : `set` n’accepte que le type de l’état | [vue ref<T>](https://github.com/vuejs/core/tree/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) | ✅ src/types/forbidden.spec.ts |
| TYPE-12 | le type de `value()` suit le loader | [tanstack/query « TQueryFnData inference »](https://github.com/TanStack/query/tree/d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92) | ✅ src/types/forbidden.spec.ts |

## Port — Hacker News (SolidStart) (`HN-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| HN-01 | Port Hacker News (liste paginée, fil de commentaires récursif, SSR) | [solid-start `examples/hackernews`](https://github.com/solidjs/solid-start/tree/bd18300ce2bc69aeab427378798443ed3125f94a) | ❌ — Port non réalisé dans cette passe (voir « Reste à faire »). |

## Ports — exemples effect/ui (`EUI-*`)

| Id | Cas limite | Source | Statut CraftTS |
|---|---|---|---|
| EUI-01 | Ports counter / counters (effect/ui) | [effect-smol `ui-examples`](https://github.com/Effect-TS/effect-smol/tree/3a1128c7684e04d34d9f541f77adaac38a513056) | ❌ — Port non réalisé ; les mécanismes sous-jacents sont couverts par REACT-* et LIST-*. |
| EUI-02 | Port uploads interruptibles complet (effect/ui) | [effect-smol `ui-examples`](https://github.com/Effect-TS/effect-smol/tree/3a1128c7684e04d34d9f541f77adaac38a513056) | ❌ — Port non réalisé ; l’annulation/relance est couverte par TASK-01..03. |
| EUI-03 | Ports snake / file-preview / auth (effect/ui) | [effect-smol `ui-examples`](https://github.com/Effect-TS/effect-smol/tree/3a1128c7684e04d34d9f541f77adaac38a513056) | ❌ — Port non réalisé. |

## Synthèse

| Catégorie | ✅ | 🟡 | ❌ | ➖ | Total |
|---|---|---|---|---|---|
| Réactivité (noyau) | 36 | 0 | 3 | 2 | 41 |
| Rendu — listes à clé (js-framework-benchmark) | 14 | 0 | 0 | 2 | 16 |
| Rendu — champs contrôlés | 9 | 0 | 0 | 1 | 10 |
| Rendu — attributs vs propriétés | 8 | 0 | 0 | 0 | 8 |
| Rendu — événements | 11 | 0 | 0 | 1 | 12 |
| Rendu — montage conditionnel, fragments | 7 | 0 | 0 | 0 | 7 |
| Rendu — portails | 3 | 0 | 0 | 0 | 3 |
| Cycle de vie | 1 | 0 | 0 | 0 | 1 |
| Asynchrone — requêtes | 16 | 0 | 3 | 1 | 20 |
| Asynchrone — mutations | 8 | 0 | 0 | 0 | 8 |
| Asynchrone — tâches interruptibles | 3 | 0 | 0 | 0 | 3 |
| Routage — correspondance et search typé | 4 | 0 | 0 | 2 | 6 |
| Routage — guards | 2 | 0 | 0 | 0 | 2 |
| Routage — navigation | 4 | 0 | 0 | 0 | 4 |
| Routage — loaders / pending | 4 | 0 | 0 | 0 | 4 |
| Routage — lien en attente | 16 | 0 | 0 | 0 | 16 |
| Routage — blocage | 1 | 0 | 0 | 0 | 1 |
| Routage — scroll | 1 | 0 | 0 | 0 | 1 |
| Routage — préchargement | 1 | 0 | 0 | 0 | 1 |
| Port — kitchen-sink TanStack Router | 7 | 0 | 0 | 0 | 7 |
| Formulaires | 8 | 0 | 0 | 0 | 8 |
| Port — TodoMVC | 29 | 0 | 0 | 0 | 29 |
| SSR / hydratation | 9 | 0 | 0 | 0 | 9 |
| Types — code interdit | 12 | 0 | 0 | 0 | 12 |
| Port — Hacker News (SolidStart) | 0 | 0 | 1 | 0 | 1 |
| Ports — exemples effect/ui | 0 | 0 | 3 | 0 | 3 |
| **Total** | 214 | 0 | 10 | 9 | 233 |
