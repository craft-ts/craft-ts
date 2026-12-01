/**
 * The exposure requests a library insertion yields to expose `Outputs`, one
 * per key: `InsertionOutputs<ExposeRequestsOfRecord<{ a: A; b: B }>>` is
 * `{ a: A; b: B }`. For insertions whose exposed names are computed at runtime
 * (`insertEntities`'s `addOne` / `productsAddOne`, …), so they cannot be
 * typed by each `yield*` on its own. Same type as `ExposeRequestsOf`.
 */
export type { ExposeRequestsOf as ExposeRequestsOfRecord } from './insertion-expose-record';
