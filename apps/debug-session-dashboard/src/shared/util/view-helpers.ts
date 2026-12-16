/** A value as the reader a template binding takes. */
export const lit = <Value>(value: Value) =>
  function* (): Generator<never, Value, never> {
    return value;
  };
