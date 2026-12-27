/**
 * Trusted Types: under `require-trusted-types-for 'script'`, a browser refuses
 * a plain string as the text of any `<script>`, even one it never runs. The
 * JSON-LD of a page is therefore written through this policy.
 *
 * It accepts JSON and nothing else, so it cannot make code out of a string. Not
 * exported by the package all the same.
 *
 * The browser returns an opaque object, typed as a string because its only use
 * is to be given, unread, to the DOM in place of one.
 */
interface JsonLdPolicy {
  createScript(value: string): string;
}

interface TrustedTypesFactory {
  createPolicy(name: string, rules: JsonLdPolicy): JsonLdPolicy;
}

const jsonOnly: JsonLdPolicy = {
  createScript: (value) => {
    JSON.parse(value);
    return value;
  },
};

let policy: JsonLdPolicy | undefined;

/** Without Trusted Types, or when the CSP refuses the policy: the plain text. */
export function trustedJsonLd(value: string): string {
  policy ??= createPolicy();
  return policy.createScript(value);
}

function createPolicy(): JsonLdPolicy {
  const { trustedTypes } = globalThis as {
    readonly trustedTypes?: TrustedTypesFactory;
  };
  try {
    return trustedTypes?.createPolicy('craft-ts#json-ld', jsonOnly) ?? jsonOnly;
  } catch {
    return jsonOnly;
  }
}
