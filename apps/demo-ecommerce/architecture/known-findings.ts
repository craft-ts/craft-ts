/**
 * What the architecture rules report today, exactly. This list only shrinks:
 * fix the code and remove the entry, never add one to let new code through.
 */
export const knownFindings = {
  'primitive-methods-used-once': [
    'Primitive method state:cartLines.shift is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/cart-page.ts, apps/demo-ecommerce/src/client/cart-page.ts). Create one context-specific insertion method per call site.',
    'Primitive method state:categoryDraft.edit is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts). Create one context-specific insertion method per call site.',
    'Primitive method state:categoryDraft.open is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/admin-page.ts, apps/demo-ecommerce/src/client/admin-page.ts). Create one context-specific insertion method per call site.',
    'Primitive method state:categoryFilter.choose is reused at multiple call sites (directly or through an alias/template context) (apps/demo-ecommerce/src/client/catalogue-page.ts, apps/demo-ecommerce/src/client/catalogue-page.ts). Create one context-specific insertion method per call site.',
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
  'craft-effect-no-imperative-sync': [
    'craftEffect adminOverviewPoll calls query adminStore (apps/demo-ecommerce/src/client/admin-page.ts). Prefer a state sourced from those signals, or reactive query/mutation params.',
  ],
} satisfies Record<string, readonly string[]>;
