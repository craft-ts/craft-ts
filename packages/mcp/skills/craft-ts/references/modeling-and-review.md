# Modeling and review

## Model exclusive phases as variants

- **When:** exactly one domain phase can be active, and each phase can carry
  different data. Do not copy a query's lifecycle into another state or combine
  independent facts (e.g. an existing result and a background reload).
- **Why:** an impossible combination should be unrepresentable, and a new phase
  should require a decision at each exhaustive consumer.

```ts
// Before: both flags can be true and the receipt can be missing.
type CheckoutFlags = { editing: boolean; confirmed: boolean; receiptId?: string };

// After: only a confirmed checkout has a receipt.
type Checkout =
  | { phase: 'editing' }
  | { phase: 'confirmed'; receiptId: string };
```

## Tag failures by the recovery they require

- **When:** the caller needs different behavior for distinct failure causes.
  Keep one tag when the consumer handles the failures identically. Keep
  diagnostics as data, and translate display text at the presentation boundary.
- **Why:** typed tags can be matched exhaustively; changing a message must not
  change whether the app retries or asks the user to edit the input.

```ts
// Before: the consumer has to inspect or parse a message.
return craftException({ _tag: 'SAVE_FAILED' }, { message: reason });

// After: the consumer can branch on the typed recovery cases.
if (conflict) return craftException({ _tag: 'VERSION_CONFLICT' }, { version });
return craftException({ _tag: 'OFFLINE' });
```

Use the existing typed handlers (`catchTag`, `handleExceptions`, or
`matchNode.exhaustive`, according to who owns the reaction).

## Comment the decision, not the statement

- **When:** a constraint, ordering requirement, workaround, or rejected
  alternative would be hard to infer from the code. Remove narration that adds
  nothing; keep public contract documentation and any useful rationale.
- **Why:** a future change should preserve the reason, not just the current code.

```ts
// Before: Clear the draft.
// After: Keep the draft until save succeeds so a failed submission can be retried.
const clearDraftOnSave = insertStateReactOnMutation(save, { update: () => '' });
```
