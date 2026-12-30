import type {
  CRAFT_PROMISE_REJECTED_CODE,
  CraftPromiseRejectedPayload,
} from './craft-await';
import type {
  CRAFT_LAZY_LOAD_ERROR_CODE,
  CraftLazyLoadErrorPayload,
} from './craft-lazy';
import type {
  CRAFT_ROUTE_LOAD_ERROR_CODE,
  CraftRouteLoadErrorPayload,
} from './craft-route-load-error';

/**
 * Payload of each exception the core raises itself, by `_tag`. An operator is
 * written before its program is known: these are the only payloads it can type.
 * Add a `CRAFT_*` exception here when the core starts raising one.
 */
export type CraftTechnicalExceptionPayloads = {
  [CRAFT_PROMISE_REJECTED_CODE]: CraftPromiseRejectedPayload;
  [CRAFT_LAZY_LOAD_ERROR_CODE]: CraftLazyLoadErrorPayload;
  [CRAFT_ROUTE_LOAD_ERROR_CODE]: CraftRouteLoadErrorPayload;
};
