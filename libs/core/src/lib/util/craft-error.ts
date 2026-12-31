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

/**
 * The error of a recording: an archive only keeps the name and the message of
 * the one that was thrown.
 */
export function ɵrestoreCraftError(recorded: unknown): Error {
  if (
    recorded &&
    typeof recorded === 'object' &&
    !(recorded instanceof Error)
  ) {
    const { name, message } = recorded as { name?: unknown; message?: unknown };
    if (typeof name === 'string' && typeof message === 'string') {
      const error = new Error(message);
      error.name = name;
      return error;
    }
  }
  return ɵtoCraftError(recorded);
}

/** The failures a source has reported, not yet met again by a `redirectTo`. */
const reportedFailures = new WeakSet<Error>();

export function ɵmarkCraftFailureReported(failure: Error): void {
  reportedFailures.add(failure);
}

/** Whether a source has just reported `error`: asked once per report. */
export function ɵtakeReportedCraftFailure(error: unknown): boolean {
  return error instanceof Error && reportedFailures.delete(error);
}
