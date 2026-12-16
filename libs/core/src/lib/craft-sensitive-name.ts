/**
 * The one place of CraftTS that decides whether a NAME holds a secret. The SSR
 * transfer (`craft-transfer-snapshot.ts`), the page actor and the debug session
 * recordings of `@craft-ts/ai` all ask here: a second pattern elsewhere is how
 * a camelCase name once travelled with its value.
 *
 * The verdict of each name, with its reason, is listed in
 * `craft-transfer-snapshot.spec.ts` (`WITHHELD` and `SENT`). The verdict of each
 * recording filter of `@craft-ts/ai` for the same names is listed in
 * `libs/ai/src/lib/debug-session-sensitive.spec.ts`.
 *
 * It reads names only: it cannot see a secret inside a value.
 */

/**
 * A safety net on names, not the transfer policy: it does not look for secrets
 * inside values, and a secret under any other name is sent. The policy is
 * `transfer.mode`, `transfer.allow` and `transfer.redact`.
 *
 * This pattern matches a `_`, `-` or `:` delimited part of a name. It applies
 * to every value, and to the host names of an address.
 */
export const DELIMITED_SENSITIVE_NAME =
  /(?:^|[_:-])(pass(?:word)?|secret|token|api[-_]?key|authorization|cookie|session|private[-_]?key)(?:$|[_:-])/i;

/*
 * The rest reads the words of a name (`accessToken`, `auth.token`), and judges
 * what the name is about: its last word. `accessToken` is a token,
 * `tokenExpiresAt` is a date.
 */
const SECRET_NOUNS = new Set([
  'password',
  'passwords',
  'passwd',
  'passcode',
  'pwd',
  'secret',
  'secrets',
  'token',
  'jwt',
  'credential',
  'credentials',
  'cookie',
]);
/** `passwordHash` or `secretAnswer` still hold the secret. */
const STILL_THE_SECRET = new Set([
  'answer',
  'confirm',
  'confirmation',
  'digest',
  'hash',
  'header',
  'string',
  'value',
]);
/** `nextPageToken` is a cursor, `colorToken` a design value. */
const PUBLIC_TOKENS = new Set([
  'cancellation',
  'color',
  'continuation',
  'css',
  'design',
  'font',
  'next',
  'page',
  'pagination',
  'size',
  'spacing',
  'theme',
]);
/** `tokens` alone is too often design, lexer or LLM tokens. */
const AUTHENTICATION_TOKENS = new Set([
  'access',
  'api',
  'auth',
  'bearer',
  'id',
  'refresh',
  'session',
]);
/** `key` alone names a storage entry or a cache key. */
const SECRET_KEYS = new Set([
  'api',
  'encryption',
  'private',
  'secret',
  'signing',
]);

function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((word) => word.replace(/\d+$/, ''))
    .filter((word) => word !== '');
}

function namesASecret(name: string): boolean {
  const words = wordsOf(name);
  while (words.length > 1 && STILL_THE_SECRET.has(words[words.length - 1])) {
    words.pop();
  }
  const [beforeQualifier = '', qualifier = '', noun = ''] = [
    '',
    '',
    ...words,
  ].slice(-3);
  if (noun === 'token') return !PUBLIC_TOKENS.has(qualifier);
  if (noun === 'tokens') return AUTHENTICATION_TOKENS.has(qualifier);
  if (noun === 'key' || noun === 'keys') {
    return (
      SECRET_KEYS.has(qualifier) ||
      (qualifier === 'access' && beforeQualifier === 'secret')
    );
  }
  // `travelAuthorization` is a business record.
  if (noun === 'authorization') {
    return qualifier === '' || qualifier === 'proxy';
  }
  return SECRET_NOUNS.has(noun);
}

export function isSensitiveName(name: string, read: () => unknown): boolean {
  if (DELIMITED_SENSITIVE_NAME.test(name)) return true;
  if (!namesASecret(name)) return false;
  let value: unknown;
  try {
    value = read();
  } catch {
    return true;
  }
  // `showPassword: true` or `accessToken: null` can carry no secret.
  return typeof value !== 'boolean' && value !== null;
}

/**
 * What a form field says and a state key does not: one-time codes, card and
 * bank numbers. `otp` or `iban` are too ambiguous as keys, not on an `<input>`.
 */
const FIELD_SECRET_NAME =
  /(?:password|passcode|passwd|mot.?de.?passe|\botp\b|one.?time|2fa|mfa|totp|secret|token|api.?key|cvc|cvv|card.?number|iban)/i;

/** The `name`, `id` or `data-craft-name` of a form field. */
export function isSensitiveFieldName(name: string): boolean {
  return FIELD_SECRET_NAME.test(name) || isSensitiveName(name, () => '');
}
