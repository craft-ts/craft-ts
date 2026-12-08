/**
 * The symbols and markers a service carries: type-level brand keys, runtime
 * metadata keys, the abstract / requirement markers and the sentinels of the
 * service runtime.
 */

export declare const SERVICE_HELPER_DEPENDENCIES: unique symbol;
export declare const SERVICE_YIELD_METADATA: unique symbol;
export declare const SERVICE_META_DATA_TYPE: unique symbol;
export declare const SERVICE_APP_START_CALLBACK_YIELDED: unique symbol;

export const SERVICE_EXPOSURE_TOKEN_MARKER = Symbol(
  'service-exposure-token-marker',
);
export const SERVICE_RUNTIME_META = Symbol('service-runtime-meta');
export const SERVICE_RUNTIME_META_GLOBAL = Symbol.for(
  '@craft-ts/core/service-runtime-meta',
);
export const SERVICE_RUNTIME_DEFINITION = Symbol('service-runtime-definition');

export const ABSTRACT_SERVICE_MARKER = Symbol('abstract-service-marker');
export const SERVICE_REQUIREMENT_MARKER = Symbol('service-requirement-marker');
export const SERVICE_REQUIREMENT_TOKEN = Symbol('service-requirement-token');

export const PROVIDED_ELSEWHERE =
  'Provided elsewhere #warn-check-docs:inputs' as const;

export const OMIT_INPUTS_BINDINGS = Symbol('craft-ts.omit-inputs-bindings');

export const SERVICE_INPUT_SOURCE = Symbol('craft-service-input-source');

/** Internal absence marker; provided null and undefined remain service values. */
export const ɵSERVICE_NOT_FOUND = Symbol('CraftService.notFound');
