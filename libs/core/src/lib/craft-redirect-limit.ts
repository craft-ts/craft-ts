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

/** A `redirectTo` function answered the address it was asked for. */
export const ɵredirectBackError = (addresses: readonly string[]): Error =>
  new Error(
    `[craft router] Redirection loop: ${addresses.join(' → ')}. A ` +
      '`redirectTo` function answered the address it was asked for, which ' +
      "leads nowhere: answer another address, or '' to stay.",
  );

export const ɵnavigateWhenLoopError = (reactions: readonly string[]): Error =>
  new Error(
    `Stopped after ${ɵCRAFT_MAX_REDIRECTS} automatic navigations in a row, the ` +
      `last ones through ${reactions.slice(-4).join(' → ')}. A \`navigateWhen\` ` +
      'leads to a page whose own `navigateWhen` leads back.',
  );
