// Leaf module: the symbols tagging the requests a craft generator yields.
// Kept free of imports so modules loaded early (reactive-read, the host
// signals) can build such requests without importing the generator runtime.

export const SERVICE_YIELD_REQUEST_MARKER = Symbol(
  'service-yield-request-marker',
);
export const SERVICE_DEPENDENCY_ACCESS_MARKER = Symbol(
  'service-dependency-access-marker',
);
export const SERVICE_APP_START_REQUEST_MARKER = Symbol(
  'service-app-start-request-marker',
);
export const SERVICE_TRACKED_DEPS_REQUEST_MARKER = Symbol(
  'service-tracked-deps-request-marker',
);
/**
 * Carried, beside the tracked-deps marker, by the request a NAMED primitive
 * yields: `{ name, ref }` is exposed on the enclosing `craftService` (see
 * `collectExposed`). Every other driver ignores it.
 */
export const CRAFT_EXPOSE_MARKER = Symbol('craft-expose-marker');
export const GUARD_AWAIT_REQUEST_MARKER = Symbol('guard-await-request-marker');
