/**
 * What the architecture rules report today, exactly. This list only shrinks:
 * fix the code and remove the entry, never add one to let new code through.
 */
export const knownFindings = {
  'craft-effect-no-imperative-sync': [
    'craftEffect adminOverviewPoll calls query adminStore (apps/demo-ecommerce/src/client/admin-page.ts). Prefer a state sourced from those signals, or reactive query/mutation params.',
  ],
} satisfies Record<string, readonly string[]>;
