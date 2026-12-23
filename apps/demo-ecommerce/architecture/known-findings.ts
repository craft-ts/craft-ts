/**
 * What the architecture rules report today, exactly. This list only shrinks:
 * fix the code and remove the entry, never add one to let new code through.
 */
export const knownFindings = {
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
