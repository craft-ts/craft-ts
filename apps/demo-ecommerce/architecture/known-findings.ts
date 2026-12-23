/**
 * What the architecture rules report today, exactly. This list only shrinks:
 * fix the code and remove the entry, never add one to let new code through.
 */
export const knownFindings = {
  'runtime-entity-names-unique': [
    'Duplicate runtime entity name "displayLines": primitive craftComputed at apps/demo-ecommerce/src/client/cart-logs-state.ts, primitive craftComputed at apps/demo-ecommerce/src/client/store-pages.ts. Give each service and primitive a distinct name.',
    'Duplicate runtime entity name "totalLabel": primitive craftComputed at apps/demo-ecommerce/src/client/cart-logs-state.ts, primitive craftComputed at apps/demo-ecommerce/src/client/store-pages.ts. Give each service and primitive a distinct name.',
  ],
  'primitive-methods-used-once': [
    'Primitive method state:cartLines.shift is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/store-pages.ts, apps/demo-ecommerce/src/client/store-pages.ts). Create one context-specific insertion method per call site.',
    'Primitive method state:categoryDraft.edit is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts). Create one context-specific insertion method per call site.',
    'Primitive method state:categoryDraft.open is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts). Create one context-specific insertion method per call site.',
    'Primitive method state:categoryFilter.choose is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/store-pages.ts, apps/demo-ecommerce/src/client/store-pages.ts). Create one context-specific insertion method per call site.',
    'Primitive method state:deskNotice.show is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts). Create one context-specific insertion method per call site.',
  ],
  // The admin page does call them, through `const draft = desk.productDraft`, an
  // alias the graph does not follow.
  'no-unused-primitive-methods': [
    'Primitive method state:productDraft.addGroup is never used in this project (apps/demo-ecommerce/src/client/admin-desk.ts). Remove it.',
    'Primitive method state:productDraft.edit is never used in this project (apps/demo-ecommerce/src/client/admin-desk.ts). Remove it.',
    'Primitive method state:productDraft.editGroup is never used in this project (apps/demo-ecommerce/src/client/admin-desk.ts). Remove it.',
    'Primitive method state:productDraft.open is never used in this project (apps/demo-ecommerce/src/client/admin-desk.ts). Remove it.',
    'Primitive method state:productDraft.removeGroup is never used in this project (apps/demo-ecommerce/src/client/admin-desk.ts). Remove it.',
  ],
  'interactive-element-named': [
    'Interactive div is missing a literal data-craft-name (apps/demo-ecommerce/src/client/admin-page.ts).',
  ],
  'craft-effect-no-imperative-sync': [
    'craftEffect adminOverviewPoll calls query adminStore (apps/demo-ecommerce/src/client/admin-page.ts). Prefer a state sourced from those signals, or reactive query/mutation params.',
  ],
  'route-components-in-separate-files': [
    'Routes ", catalogue, formule/:productId, paiement, panier, produit/:productId" load multiple page components ("EcommerceHomePage, EcommerceCataloguePage, EcommerceFormulaPage, EcommerceCheckoutPage, EcommerceCartPage, EcommerceProductPage") from the same component file apps/demo-ecommerce/src/client/store-pages.ts. Each routed page component must have its own file.',
  ],
  'route-di-proofs': [
    'Route "" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "admin" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "catalogue" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "connexion" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "formule/:productId" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "paiement" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "panier" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "panier-logs" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
    'Route "produit/:productId" is missing its DI proof. (apps/demo-ecommerce/src/client/app.routes.ts)',
  ],
  'lazy-routes-stay-lazy': [
    'Lazy route "ecommerce:connexion (apps/demo-ecommerce/src/client/app.routes.ts)" targets apps/demo-ecommerce/src/client/account-pages.ts, but that module is statically reachable through apps/demo-ecommerce/src/client/admin-page.ts -> apps/demo-ecommerce/src/client/account-pages.ts. Remove the value import/re-export that crosses the lazy boundary, or keep the dependency behind a dynamic route import.',
  ],
} satisfies Record<string, readonly string[]>;
