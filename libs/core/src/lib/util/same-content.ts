/**
 * Whether two values hold the same content: what decides that a query's new
 * `params` are the ones it already loaded.
 *
 * Arrays, plain objects and dates are compared by content. Everything else —
 * class instances, Map, Set, functions, files — by reference: what they hold
 * may not be visible from outside. A doubt answers "different", which loads
 * once more than needed; the opposite would keep a stale value on screen.
 */
export function sameContent(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || compare(a, b, 0, { left: MAX_VALUES });
}

/** Past these bounds, a cycle or a very large value counts as different. */
const MAX_DEPTH = 100;
const MAX_VALUES = 100_000;

function compare(
  a: unknown,
  b: unknown,
  depth: number,
  budget: { left: number },
): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null ||
    depth === MAX_DEPTH ||
    (budget.left -= 1) < 0
  ) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(a);
  if (prototype !== Object.getPrototypeOf(b)) return false;

  if (prototype === Array.prototype) {
    const left = a as readonly unknown[];
    const right = b as readonly unknown[];
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!compare(left[index], right[index], depth + 1, budget)) return false;
    }
    return true;
  }
  if (prototype === Date.prototype) {
    return Object.is((a as Date).getTime(), (b as Date).getTime());
  }
  if (prototype !== Object.prototype && prototype !== null) return false;

  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  if (
    Object.getOwnPropertySymbols(a).length > 0 ||
    Object.getOwnPropertySymbols(b).length > 0
  ) {
    return false;
  }
  for (const key of keys) {
    if (
      !Object.prototype.propertyIsEnumerable.call(b, key) ||
      !compare(Reflect.get(a, key), Reflect.get(b, key), depth + 1, budget)
    ) {
      return false;
    }
  }
  return true;
}
