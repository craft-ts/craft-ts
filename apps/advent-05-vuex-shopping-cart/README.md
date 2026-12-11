# Jour 5 — Vuex « shopping-cart » (panier optimiste) → CraftTS

[Exemple officiel Vuex `examples/composition/shopping-cart`](https://github.com/vuejs/vuex/tree/bd907467b8392d6671bb115738285ff7f63d0cf6/examples/composition/shopping-cart), commit `bd907467b8392d6671bb115738285ff7f63d0cf6` (dépôt `vuejs/vuex`). La [licence MIT](LICENSE.upstream) est reproduite intégralement. Les fichiers portés sont [`store/modules/cart.js`](https://github.com/vuejs/vuex/blob/bd907467b8392d6671bb115738285ff7f63d0cf6/examples/composition/shopping-cart/store/modules/cart.js), [`store/modules/products.js`](https://github.com/vuejs/vuex/blob/bd907467b8392d6671bb115738285ff7f63d0cf6/examples/composition/shopping-cart/store/modules/products.js), [`api/shop.js`](https://github.com/vuejs/vuex/blob/bd907467b8392d6671bb115738285ff7f63d0cf6/examples/composition/shopping-cart/api/shop.js), [`currency.js`](https://github.com/vuejs/vuex/blob/bd907467b8392d6671bb115738285ff7f63d0cf6/examples/composition/shopping-cart/currency.js) et les composants `ProductList.vue` / `ShoppingCart.vue`.

C'est l'exemple « boutique » de Vuex : deux modules (`products`, `cart`), un serveur simulé qui répond en 100 ms et **refuse une commande sur deux**. L'intérêt est l'action `checkout` : elle **vide le panier avant la réponse** (UI optimiste), garde une copie `savedCartItems`, puis la **réécrit si le serveur refuse** (retour arrière). Ajouter un produit retire une unité du stock (action inter-modules) ; un produit épuisé n'est plus ajoutable ; le statut « Checkout successful. / failed. » s'efface au prochain ajout.

| Amont → portage                          | Vuex                                                                                                         | CraftTS                                                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Store                                    | `createStore({ modules: { cart, products } })`, fourni par `app.use(store)`                                  | `craftService('ShopStore', toProvide)` fourni par la page ([`shop-store.ts`](src/app/shop-page/shop-store.ts)).                                                                  |
| `products/getAllProducts`                | Action appelée par `ProductList.vue` au `setup`, `commit('setProducts')`                                     | `query('products')` à params constants, chargée à la création du service.                                                                                                        |
| `addProductToCart` (3 commits)           | `setCheckoutStatus(null)`, `pushProductToCart` / `incrementItemQuantity`, `decrementProductInventory` (root) | Méthode `addProductToCart` → `productAdded$` ; le panier (`on$` + `addItem`) et le statut (`on$` → `null`) déclarent leur réaction.                                              |
| `decrementProductInventory`              | Copie mutable du stock, décrémentée à chaque ajout, jamais rendue                                            | **Stock dérivé** : `availableStock(catalogue serveur, [panier, commande en vol])` dans `craftComputed('productRows')`.                                                           |
| `checkout` : vider avant la requête      | `savedCartItems = [...state.items]` puis `commit('setCartItems', { items: [] })`                             | Méthode `checkoutCart` → `checkoutRequested$` (payload = panier) ; le panier fait `on$(checkoutRequested$, () => set([]))`.                                                      |
| `shop.buyProducts(cb, errorCb)`          | `setTimeout(100)` + `Math.random() > 0.5 \|\| navigator.webdriver`                                           | `mutation('checkout', { method: checkoutRequested$ })` ; loader générateur : `craftSleep(100)` + `CraftRandomRuntime`, refus = `craftException('CHECKOUT_FAILED')` (`craftGen`). |
| Retour arrière                           | `errorCb` → `commit('setCartItems', { items: savedCartItems })`                                              | `insertStateReactOnMutation(checkout, { onMutationException: ({ mutationParams }) => mutationParams.items })` : la copie voyage dans les **params** de la requête.               |
| `checkoutStatus`                         | `setCheckoutStatus('successful' \| 'failed' \| null)`                                                        | `state('checkoutStatus')` : `null` sur les deux événements, `insertStateReactOnMutation(checkout, { update, onMutationException })`.                                             |
| Getters `cartProducts`, `cartTotalPrice` | Getters avec `rootState.products.all`                                                                        | `craftComputed('rows' \| 'totalLabel' \| 'isEmpty')` dans l'insertion du panier (fonctions pures `cartLines`, `totalPrice`, `currency`).                                         |
| Serveur                                  | `_products` constant : le serveur oublie chaque vente                                                        | `ShopServer` (global) garde son entrepôt ; un checkout accepté **répond avec le catalogue après la vente**, que la query prend (`insertReactOnMutation(checkout, { update })`).  |
| Issue du paiement en test                | `navigator.webdriver` force le succès                                                                        | `queryParams('simulator')` (`?checkout=random\|success\|failure`) relié à une liste « Serveur simulé ».                                                                          |

## Avant / après

Extrait réel de [`cart.js`](https://github.com/vuejs/vuex/blob/bd907467b8392d6671bb115738285ff7f63d0cf6/examples/composition/shopping-cart/store/modules/cart.js#L33-L47) :

```text
checkout ({ commit, state }, products) {
  const savedCartItems = [...state.items]
  commit('setCheckoutStatus', null)
  // empty cart
  commit('setCartItems', { items: [] })
  shop.buyProducts(
    products,
    () => commit('setCheckoutStatus', 'successful'),
    () => {
      commit('setCheckoutStatus', 'failed')
      // rollback to the cart saved before sending the request
      commit('setCartItems', { items: savedCartItems })
    }
  )
},
```

Extrait réel du portage — [`shop-store.ts`](src/app/shop-page/shop-store.ts) :

```text
const checkout = yield* mutation('checkout', {
  method: checkoutRequested$,
  loader: function* ({ params }) {
    return yield* buyProducts(params);
  },
});

const cart = yield* state('cart', NO_ITEMS, insertStatePipe(
  function* ({ update, set }) {
    yield* on$(productAdded$, (id) => update((items) => addItem(items, id)));
    // `commit('setCartItems', { items: [] })` before the request.
    yield* on$(checkoutRequested$, () => set(NO_ITEMS));
  },
  // "rollback to the cart saved before sending the request"
  insertStateReactOnMutation(checkout, {
    onMutationException: ({ mutationParams }) => mutationParams.items,
  }),
  …
));

yield* craftMethod('checkoutCart', function* () {
  checkoutRequested$.emit({
    items: yield* cart(),
    outcome: (yield* simulator()).checkout,
  });
});
```

et de [`shop-api.ts`](src/app/shop-page/shop-api.ts), où le `setTimeout` devient un générateur :

```text
const acceptOrder = craftGen(function* (order: Order) {
  const random = yield* CraftRandomRuntime();
  return checkoutSucceeds(order.outcome, random.next())
    ? true
    : craftException({ _tag: 'CHECKOUT_FAILED' });
});

export function* buyProducts(order: Order) {
  yield* craftSleep(SHOP_LATENCY_MS, { owner: 'shop-buy-products' });
  yield* acceptOrder(order);
  yield* ShopServer.warehouse.sell(order.items);
  return yield* ShopServer.warehouse();
}
```

Vuex écrit le scénario dans l'**action** : quatre `commit` ordonnés et une copie gardée dans une fermeture. CraftTS le range dans les **valeurs** : chacune dit à quel événement elle réagit (le panier se vide sur `checkoutRequested$`, se restaure sur l'échec de `checkout`), et la copie n'est plus une variable locale mais les paramètres de la requête qui a échoué. Comptes : en amont 2 actions, 6 mutations Vuex, 2 getters, 1 état `checkoutStatus` ; ici 2 `source$`, 1 `query`, 1 `mutation`, 3 `state` (+ l'entrepôt du serveur simulé et 1 `queryParams` de démo), 5 `craftComputed` et 5 réactions déclarées (`insertStateReactOnMutation` ×3, `insertReactOnMutation` ×1, `on$` ×5).

## Ce que le portage démontre

- **UI optimiste** : au clic sur « Checkout », la liste du panier disparaît, le total tombe à `$0.00` et « Paiement en cours… » s'affiche **avant** la réponse du serveur.
- **Retour arrière** : serveur réglé sur « Toujours refuser » (ou pile/face perdant), le panier revient à l'identique après 100 ms, avec « Checkout failed. » ; « Checkout » redevient actif pour réessayer.
- **Stock cohérent** : le stock affiché reste décompté pendant la requête (la commande en vol le retient), après un refus (les articles sont revenus dans le panier) et après un succès (l'entrepôt a vendu) ; « Add to cart » se désactive à 0.
- **Hasard et horloge injectés** : la latence et la pièce passent par `CraftTemporalRuntime` / `CraftRandomRuntime` ; les tests unitaires les pilotent (horloge virtuelle, `next()` fixé), une session enregistrée peut les rejouer.

## Lancer et vérifier

Depuis la racine du dépôt (`unset NO_COLOR` si le terminal le définit) :

```sh
npx nx serve advent-05-vuex-shopping-cart  # http://localhost:4245/#/shop (?checkout=failure pour forcer le refus)
npx nx lint advent-05-vuex-shopping-cart  # ESLint --max-warnings 0
npx nx typecheck advent-05-vuex-shopping-cart
npx nx architecture advent-05-vuex-shopping-cart
npx nx test advent-05-vuex-shopping-cart
npx nx build advent-05-vuex-shopping-cart
npx nx e2e advent-05-vuex-shopping-cart
npx prettier --check 'apps/advent-05-vuex-shopping-cart/**/*.{ts,mjs,json,html,md}'
```

Tests unitaires (Vitest, jsdom) : 8 tests de fonctions pures (`currency` d'origine, `addItem`, `availableStock`, `sell`, getters, pile/face `> 0.5`), 7 tests de la page montée (chargement, stock et épuisement, succès, **retour arrière**, effacement du statut et nouvel essai, ajout pendant un échec, simulateur) et 1 test de route. Un contrôle de mutation a été fait à la main : remplacer `mutationParams.items` par `stateValue` dans la réaction fait échouer 4 tests sur 16. Deux parcours Playwright Chromium (sur `vite preview`) : refus avec horloge Playwright figée pour photographier l'état optimiste, puis succès ; aucun message d'erreur console. La page a aussi été vérifiée sur `nx serve` (mode développement) par un script Playwright : panier restauré, stock `1 / 10 / 3`, aucune erreur. Le serveur MCP `page` n'était pas connecté : la vérification visuelle repose sur les captures Playwright, intégrées à l'[artefact](../../advent/artefacts/day-05.html).

## Limites

- **Serveur avec mémoire (ajout).** En amont, `_products` ne change jamais : un rechargement du catalogue après un achat rendrait tout le stock. Ici l'entrepôt (`ShopServer`, global) retire les unités vendues et le checkout renvoie le catalogue après la vente. Visible seulement si l'on rechargeait le catalogue ; l'écran se comporte comme en amont.
- **La fuite de stock d'origine est corrigée.** Pendant les 100 ms d'un checkout, le panier est vide et l'on peut ajouter un produit. Si le checkout échoue, Vuex réécrit `savedCartItems` : l'article ajouté disparaît du panier **mais son stock reste décompté** (il fuit). Le portage garde l'écrasement du panier (fidèle) mais, le stock étant dérivé, l'unité revient en stock. Un test le documente.
- **Issue du paiement réglable.** La liste « Serveur simulé » (et `?checkout=`) n'existe pas en amont ; par défaut elle vaut « Pile ou face », le comportement d'origine.
- **Affichages ajoutés** : le stock restant de chaque produit et « Paiement en cours… ». Les libellés d'origine (« Products », « Your Cart », « Add to cart », « Checkout », « Checkout failed. ») sont conservés en anglais.
- **Deux modules, un service.** `products` et `cart` vivent dans le même `craftService` : le panier lit le catalogue et le stock lit le panier, deux services se dépendraient mutuellement.

## Ce que les contrôles ont apporté

- **Architecture (`mutation-react-on`).** La première version restaurait le panier par une réaction de **state** et gardait une copie du stock décrémentée dans la query (`on$(productAdded$, update)`), fidèle à Vuex. La règle l'a refusée : « Mutation checkout has no query reacting to it ». Plutôt qu'une dérogation, le modèle a été corrigé : la query ne contient plus que ce que le serveur dit (mise à jour par la réponse du checkout) et le stock affiché devient une dérivation. Effet de bord heureux : la fuite de stock d'origine disparaît. La règle ne compte pas `insertStateReactOnMutation` (voir lacunes). `folder-layout-placement` a aussi déplacé `event-value.ts` dans `shop-page/`.
- **ESLint.** `require-primitive-derived-property` a sorti `productRows` d'un computed de service tant qu'il ne dépendait que de la query ; `require-reactive-template-bindings` et `prefer-craft-template-blocks` ont refusé `productLabel(...)` et `!inventory` dans le template → un `ProductView` calculé dans le store. `prefer-deep-yieldable-for-item` a signalé trois lectures de `row` dans le `forNode` des produits : sa suggestion (`insertDeepYieldableValue()` sur `query.value`) ne type pas les items (voir lacunes) ; la ligne est devenue un composant `ProductItem`, comme le `<li v-for>` de `ProductList.vue`.
- **Typecheck.** Un `state` initialisé à `null` est typé `null` (la constante `CheckoutStatus` est rétrécie) → fabrique `noStatus()`. Les rappels `update` / `onMutationException` qui renvoient des littéraux rétrécissent le type du state → annotés `: CheckoutStatus`. `insertReactOnMutation({ update })` exige une valeur non `undefined` alors que `mutationResource.value()` est `T | undefined` même au succès → `?? NO_PRODUCTS` (même remarque qu'au jour 3). `method: on$(source, fn)` (forme de la doc) ne compile pas pour une `mutation` ; passer la source elle-même (`method: checkoutRequested$`) fonctionne.
- **Tests.** `queryParams` sans routeur échoue avec `TypeError: location is not a function` ; il faut `provideCraftRouter([])` dans le module de test.

## Lacunes CraftTS rencontrées

- **`mutation-react-on` ignore les réactions de state.** Une mutation dont seule une `state` réagit (`insertStateReactOnMutation`, ajoutée pour ce cas précis) est signalée comme « sans réaction ». Pour un vrai retour arrière purement local, il faudrait une dérogation, que la consigne interdit.
- **Doc `mutations.md` « Triggering from an event ».** L'exemple `method: on$(deleteUserSource, (payload) => payload)` ne compile pas (TS2769, `on$` est typé comme générateur) ; `method: source$` directement, oui.
- **`insertDeepYieldableValue()` + `forNode`.** Le message de `prefer-deep-yieldable-for-item` propose cette insertion pour `query.value`, mais les items d'un `forNode(query.value, …)` restent typés `InputValue<Product>` (pas de `product.title`). Repro : `query(…, insertDeepYieldableValue())` dont la valeur est un tableau, puis `forNode(ref.value, …, (item) => span(item.title))`.
- **Rétrécissement de type des states.** `state('x', null as A | null)` étant interdit (`no-type-assertions-in-craft-code`), il faut une fabrique pour garder l'union ; les rappels des réactions rétrécissent aussi le type inféré.
- **Pas d'événement « démarrage avec params ».** `events$` émet `started` sans les params, et `insertStateReactOnMutation` ne réagit qu'aux issues. L'optimisme passe donc par une `source$` partagée entre la `mutation` (`method`) et les states (`on$`) — ce qui se lit bien, mais n'est pas décrit dans le guide.
- **`queryParams` hors routeur** : erreur cryptique (`location is not a function`) au lieu d'un message « fournissez `provideCraftRouter` ».

## Points à discuter en review

- **◆ REVIEW — Stock dérivé au lieu de la copie mutable.** Plus idiomatique (« ne dupliquez pas un état dérivé ») et corrige la fuite d'origine, mais s'écarte du code Vuex ligne à ligne. À valider comme « fidèle au comportement intéressant ».
- **◆ REVIEW — Serveur simulé avec mémoire (`ShopServer`, `providedIn: 'global'`).** Nécessaire pour que la query réagisse au checkout sans perdre les ventes ; c'est un ajout à `api/shop.js`.
- **◆ REVIEW — `pendingOrder`.** Un state de plus pour retenir le stock pendant la requête (le panier est déjà vide). On pourrait le lire depuis la mutation si elle exposait ses params en cours.
- **◆ REVIEW — Statut en `state` réactif** plutôt que dérivé de `checkout.status()` : il doit s'effacer au prochain ajout, ce que le statut de la mutation ne sait pas.
- **◆ REVIEW — Règle `mutation-react-on`** : faut-il compter `insertStateReactOnMutation` comme une réaction ? Ici, la contrainte a amélioré le modèle ; dans un cas purement local, elle forcerait une dérogation.
- **◆ REVIEW — `ProductItem`** extrait pour satisfaire `prefer-deep-yieldable-for-item` : bon découpage, mais la suggestion du message de la règle n'était pas applicable.
- **◆ REVIEW — Simulateur dans l'URL** (`queryParams`) : remplace l'astuce `navigator.webdriver` et rend l'échec démontrable ; à garder ou à cacher ?
