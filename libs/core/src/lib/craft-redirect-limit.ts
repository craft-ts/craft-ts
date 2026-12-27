/**
 * How many redirections may follow each other before one of them reaches a
 * page. Browsers stop an HTTP redirection chain at the same count.
 */
export const ɵCRAFT_MAX_REDIRECTS = 20;

export const ɵredirectLoopError = (addresses: readonly string[]): Error =>
  new Error(
    `Stopped after ${ɵCRAFT_MAX_REDIRECTS} redirections in a row, the last ones ` +
      `through ${addresses.slice(-4).join(' → ')}. A \`redirectTo\` or a ` +
      'guard sends back to an address that redirects again.',
  );
