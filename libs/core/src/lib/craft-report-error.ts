/** Surfaces an error nothing can be done with, as the page does any uncaught one. */
export function reportUncaughtError(error: unknown): void {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(error);
    return;
  }
  queueMicrotask(() => {
    throw error;
  });
}

/**
 * Hands `error` to the application where something is left to do after it: a
 * handler that throws stops none of it, and what it threw is reported.
 */
export function ɵhandleCraftError(
  handler: { handleError(error: unknown): void },
  error: unknown,
): void {
  try {
    handler.handleError(error);
  } catch (thrown) {
    reportUncaughtError(thrown);
  }
}
