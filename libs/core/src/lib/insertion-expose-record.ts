import type { CraftExposeRequest } from './craft-primitive-gen';
import type { CraftInsertionMarkerRequest } from './insertion-marker';
import { ɵinsertionExposeRequest } from './insertion-runtime';

/**
 * What an insertion yields to expose every member of `Shape` under its key —
 * the `Yielded` of a library insertion whose API is computed at once
 * (`insertSelect`, `insertFormAttributes`, …). Symbol keys are not exposed:
 * type-level markers go through `ɵinsertionMarker` instead.
 */
export type ExposeRequestsOf<Shape> = {
  [K in keyof Shape & string]: CraftExposeRequest<K, Shape[K]>;
}[keyof Shape & string];

/**
 * Yields one expose request per own enumerable string key of `record`, so a
 * library insertion that builds its API as a record exposes it like a
 * hand-written `yield* craftExpose(name, value)` sequence.
 */
export function* ɵexposeInsertionRecord<Shape extends object>(
  record: Shape,
): Generator<ExposeRequestsOf<Shape>, void, unknown> {
  for (const [name, ref] of Object.entries(record)) {
    yield ɵinsertionExposeRequest(name, ref) as ExposeRequestsOf<Shape>;
  }
}

/**
 * The yields of NESTED insertions (a form's insertions, a selection's, …) that
 * the enclosing library insertion forwards at the type level: their
 * dependencies, never their exposures nor their markers — those belong to the
 * nested API, not to the primitive the library insertion is inserted in.
 */
export type ɵNestedInsertionYields<Yielded> = Exclude<
  Yielded,
  CraftExposeRequest<string, any> | CraftInsertionMarkerRequest<object>
>;
