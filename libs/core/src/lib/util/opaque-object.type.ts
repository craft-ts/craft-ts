/**
 * Objects a model holds as a value: their members are not model properties.
 *
 * Every other object is a model node, whether it is declared with `type` or
 * `interface` (which has no implicit index signature, so it cannot be told
 * apart with `Record<string, unknown>`).
 */
export type ɵOpaqueObject =
  | ((...args: never[]) => unknown)
  | (abstract new (...args: never[]) => unknown)
  | Date
  | RegExp
  | Promise<unknown>
  | ReadonlyMap<unknown, unknown>
  | ReadonlySet<unknown>
  | WeakMap<object, unknown>
  | WeakSet<object>
  | ArrayBuffer
  | ArrayBufferView
  | Blob
  | URL;
