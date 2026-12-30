/**
 * The `Error` a resource keeps for a thrown value. A value that is not an
 * `Error` is wrapped, so that the original stays readable in `cause`.
 *
 * @internal
 */
export function ɵtoCraftError(thrown: unknown): Error {
  if (thrown instanceof Error) return thrown;
  let message: string;
  try {
    message = String(thrown);
  } catch {
    // An object without a prototype, or whose `toString` throws.
    message = 'A value that cannot be written was thrown';
  }
  return new Error(message, { cause: thrown });
}
