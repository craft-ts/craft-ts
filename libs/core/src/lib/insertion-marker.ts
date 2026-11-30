import { SERVICE_TRACKED_DEPS_REQUEST_MARKER } from './craft-generator-markers';

// Leaf module (imported by reactive-read, early in the module graph).

/**
 * Type-level request a library insertion yields to put a marker on its
 * outputs that is not a named member — `insertDeepYieldable('items')` carries
 * the deep-yieldable brand this way. At runtime it is a tracked-deps no-op
 * (see {@link ɵinsertionMarker}).
 */
export type CraftInsertionMarkerRequest<Marker extends object> = Readonly<{
  readonly [CRAFT_INSERTION_MARKER]: Marker;
}>;

/** Key of {@link CraftInsertionMarkerRequest}; never present at runtime. */
export const CRAFT_INSERTION_MARKER: unique symbol = Symbol(
  'craft-insertion-marker',
);

/**
 * The phantom request behind {@link CraftInsertionMarkerRequest}: a tracked
 * dependency request without dependencies, which every driver skips.
 */
export function ɵinsertionMarker<Marker extends object>(): Generator<
  CraftInsertionMarkerRequest<Marker>,
  void,
  unknown
> {
  return (function* () {
    yield {
      [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true,
      providedIn: 'global',
      resolve: () => undefined,
    } as never;
  })();
}
