/** Own properties of a function that an assignment cannot overwrite. */
const FUNCTION_PROPERTIES = ['name', 'length', 'caller', 'arguments'] as const;

/**
 * `Object.assign` for a ref that is a function: a member named `name`,
 * `length`, `caller` or `arguments` is defined, since assigning it throws.
 */
export function assignMembers(target: object, members: object): void {
  const rest: Record<PropertyKey, unknown> = { ...members };
  for (const key of FUNCTION_PROPERTIES) {
    if (!Object.hasOwn(rest, key)) continue;
    Object.defineProperty(target, key, {
      value: rest[key],
      enumerable: true,
      configurable: true,
      writable: true,
    });
    delete rest[key];
  }
  Object.assign(target, rest);
}
