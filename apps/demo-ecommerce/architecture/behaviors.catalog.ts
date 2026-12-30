// Generated. Do not edit: the architecture suite rewrites it with `vitest -u`.
export const behaviorCatalog = {
  "version": 1,
  "behaviors": [
    {
      "id": "command:adminView.adminStore#success",
      "kind": "command",
      "file": "src/client/admin-page.ts"
    },
    {
      "id": "method:cartLogsPageState.addProduct",
      "kind": "method",
      "file": "src/client/cart-logs-state.ts"
    },
    {
      "id": "method:cartLogsPageState.changeQuantity",
      "kind": "method",
      "file": "src/client/cart-logs-state.ts"
    },
    {
      "id": "method:cartLogsPageState.emptyCart",
      "kind": "method",
      "file": "src/client/cart-logs-state.ts"
    },
    {
      "id": "method:cartLogsPageState.removeProduct",
      "kind": "method",
      "file": "src/client/cart-logs-state.ts"
    },
    {
      "id": "mutation:adminView.adminAction#success",
      "kind": "mutation",
      "file": "src/client/admin-page.ts"
    },
    {
      "id": "mutation:cart.syncServerCart#success",
      "kind": "mutation",
      "file": "src/client/shop-state.ts"
    },
    {
      "id": "mutation:session.signInProcess#success",
      "kind": "mutation",
      "file": "src/client/shop-state.ts"
    },
    {
      "id": "mutation:session.signOutProcess#success",
      "kind": "mutation",
      "file": "src/client/shop-state.ts"
    },
    {
      "id": "mutation:storefrontView.placeOrderProcess#success",
      "kind": "mutation",
      "file": "src/client/storefront-view.ts"
    },
    {
      "id": "route:ecommerce:",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:admin",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:catalogue",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:connexion",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:formule/:productId",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:merci/:orderId",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:paiement",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:panier",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:panier-logs",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    },
    {
      "id": "route:ecommerce:produit/:productId",
      "kind": "route",
      "file": "src/client/app.routes.ts"
    }
  ]
} as const;
export type BehaviorCatalogType = typeof behaviorCatalog;
