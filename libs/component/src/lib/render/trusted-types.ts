/**
 * Trusted Types: under `require-trusted-types-for 'script'`, a browser refuses
 * a plain string as HTML or as the address of a script. The renderer therefore
 * hands it values made by its own policies, after its own checks.
 *
 * Two names, so that a CSP can allow what was sanitized without allowing
 * `unsafeHtml`. Nothing here may be exported by the package: whoever holds a
 * policy can write any HTML.
 */
type TrustedPolicyName = 'craft-ts' | 'craft-ts#unsafe';

/**
 * The browser returns opaque objects. They are typed as strings because their
 * only use is to be given, unread, to the DOM in place of one.
 */
interface TrustedPolicy {
  createHTML(value: string): string;
  createScriptURL(value: string): string;
}

interface TrustedTypesFactory {
  createPolicy(name: string, rules: TrustedPolicy): TrustedPolicy;
}

const unchanged: TrustedPolicy = {
  createHTML: (value) => value,
  createScriptURL: (value) => value,
};

const policies = new Map<TrustedPolicyName, TrustedPolicy>();

/**
 * Created on first use: a page that never shows raw HTML asks for nothing. The
 * browser refuses a policy its CSP does not name; the plain string is then
 * given to the DOM, which decides, and the console names the missing policy.
 */
function policyOf(name: TrustedPolicyName): TrustedPolicy {
  const known = policies.get(name);
  if (known) return known;
  const { trustedTypes } = globalThis as {
    readonly trustedTypes?: TrustedTypesFactory;
  };
  // A server has none, and may serve a DOM with one later in the same process.
  if (!trustedTypes) return unchanged;
  const created = createPolicy(trustedTypes, name);
  policies.set(name, created);
  return created;
}

function createPolicy(
  trustedTypes: TrustedTypesFactory,
  name: TrustedPolicyName,
): TrustedPolicy {
  try {
    return trustedTypes.createPolicy(name, unchanged);
  } catch {
    return unchanged;
  }
}

/** For HTML `sanitizedHtml` rebuilt, or the empty string. */
export const trustedHtml = (value: string): string =>
  policyOf('craft-ts').createHTML(value);

/** For `unsafeHtml`, once the security policy allowed it. */
export const trustedUnsafeHtml = (value: string): string =>
  policyOf('craft-ts#unsafe').createHTML(value);

/** For the address of a script, once its origin was checked. */
export const trustedScriptUrl = (value: string): string =>
  policyOf('craft-ts').createScriptURL(value);
