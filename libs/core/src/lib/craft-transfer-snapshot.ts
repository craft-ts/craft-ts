import {
  ɵnormalizePrimitiveAddress,
  type CraftPrimitiveEntry,
  type CraftPrimitiveRegistry,
} from './craft-primitive-registry';
import {
  CraftSecurityError,
  ɵassertCraftTransferRedact,
  type CraftTransferPolicy,
  type CraftTransferRedactor,
} from './craft-security';

export const CRAFT_TRANSFER_SNAPSHOT_VERSION = 1;

export type CraftTransferQuerySnapshot = Readonly<{
  status: string;
  value?: unknown;
  error?: unknown;
}>;

export type CraftTransferSnapshot = Readonly<{
  version: number;
  values: Readonly<Record<string, unknown>>;
  queries: Readonly<Record<string, CraftTransferQuerySnapshot>>;
  /**
   * Addresses the server held without sending them: the `forNode` rows the
   * policy would have sent, and the other instances of a transferred
   * declaration. The browser counts them, so it never takes the value of one
   * instance for another's.
   */
  untransferred?: readonly string[];
}>;

export type CraftTransferCaptureOptions = Readonly<{
  readonly policy?: CraftTransferPolicy;
  /** Compatibility switch for callers that have not opted into policy yet. */
  readonly legacy?: boolean;
}>;

/** Captures only JSON-compatible state; non-serializable entries fail loudly. */
export function captureCraftTransferSnapshot(
  registry: CraftPrimitiveRegistry,
  options: CraftTransferCaptureOptions = { legacy: true },
): CraftTransferSnapshot {
  const values: Record<string, unknown> = {};
  const queries: Record<string, CraftTransferQuerySnapshot> = {};

  const entries = registry.list();
  const allowed =
    options.policy?.mode === 'allowlist'
      ? resolveAllowlist(entries, options.policy.allow ?? [])
      : undefined;
  if (allowed && options.policy?.allow) {
    reportUnmatchedEntries(entries, options.policy.allow, allowed);
  }
  const redact = options.policy?.redact;
  ɵassertCraftTransferRedact(redact);
  const redactors = redactorsByDeclaration(redact);
  /** Declarations sent to the browser without any redactor of the policy. */
  const unredacted: string[] = [];
  /** `forNode` rows the policy would have sent. */
  const rows = new Set<string>();
  // A server copies its policy at each request: only what the application wrote
  // in it keeps its identity, and lets a warning print once.
  const warnings =
    options.policy?.allow ?? options.policy?.redact ?? withheldWithoutList;

  for (const entry of entries) {
    if (!isTransferable(entry, options.policy, options.legacy, allowed)) {
      continue;
    }
    if (isSensitiveName(entry.name, () => entry.read())) {
      const address = ɵnormalizePrimitiveAddress(entry.address);
      warnOnce(
        warnings,
        allowed
          ? `CRAFT_TRANSFER_SENSITIVE_WITHHELD: "${address}" is listed in transfer.allow, but its name is treated as sensitive: it stays on the server. Remove the entry, or rename the primitive if it holds nothing secret.`
          : `CRAFT_TRANSFER_SENSITIVE_WITHHELD: "${address}" has a name treated as sensitive: it stays on the server. Rename the primitive if it holds nothing secret.`,
      );
      continue;
    }
    const declaration = ɵnormalizePrimitiveAddress(entry.address);
    // No browser can tell which row this is: its value would not be taken.
    if (entry.repeated?.()) {
      rows.add(entry.address);
      continue;
    }
    const value = readSerializableEntry(
      entry,
      options.policy?.maxDepth ?? Number.POSITIVE_INFINITY,
      redactors.get(declaration),
      (withheld) =>
        warnOnce(warnings, `CRAFT_TRANSFER_SENSITIVE_WITHHELD: ${withheld}`),
    );
    if (value === SKIP_ENTRY) continue;
    if (!redactors.has(declaration)) unredacted.push(declaration);
    if (entry.kind === 'query') {
      const error = entry.error?.();
      queries[entry.address] = {
        status: entry.status?.() ?? (value === undefined ? 'idle' : 'resolved'),
        ...(value === undefined ? {} : { value }),
        ...(options.policy || options.legacy === false
          ? {}
          : error === undefined
            ? {}
            : { error: serializeError(error) }),
      };
    } else {
      values[entry.address] = value;
    }
  }
  if (redact) reportUnmatchedRedactors(entries, redact, unredacted);

  const sent = [...Object.keys(values), ...Object.keys(queries)];
  const sentAddresses = new Set(sent);
  const sentDeclarations = new Set(sent.map(ɵnormalizePrimitiveAddress));
  const untransferred = entries
    .map((entry) => entry.address)
    .filter(
      (address) =>
        rows.has(address) ||
        (!sentAddresses.has(address) &&
          sentDeclarations.has(ɵnormalizePrimitiveAddress(address))),
    );

  return {
    version: CRAFT_TRANSFER_SNAPSHOT_VERSION,
    values,
    queries,
    ...(untransferred.length > 0 ? { untransferred } : {}),
  };
}

function serializeError(error: unknown): unknown {
  return error instanceof Error
    ? { name: error.name, message: error.message }
    : error;
}

/** Primes registrations that will be created during the first client render. */
export function primeCraftTransferSnapshot(
  registry: CraftPrimitiveRegistry,
  snapshot: CraftTransferSnapshot,
  policy?: CraftTransferPolicy,
): void {
  validateCraftTransferSnapshot(snapshot, policy);
  // Le filtrage par adresse appartient à la capture : le rejouer ici, avec
  // une politique cliente qui peut différer de celle du rendu, ferait
  // disparaître silencieusement des données légitimement transférées.
  registry.prime(
    {
      ...snapshot.values,
      ...Object.fromEntries(
        Object.entries(snapshot.queries).flatMap(([address, query]) =>
          'value' in query ? [[address, query.value]] : [],
        ),
      ),
    },
    [...Object.keys(snapshot.values), ...Object.keys(snapshot.queries)],
    snapshot.untransferred,
  );
}

/** JSON safe for embedding in an HTML script element. */
export function serializeCraftTransferSnapshot(
  snapshot: CraftTransferSnapshot,
  policy?: CraftTransferPolicy,
): string {
  validateCraftTransferSnapshot(snapshot, policy);
  const json = JSON.stringify(snapshot);
  if (policy?.maxBytes !== undefined && byteLength(json) > policy.maxBytes) {
    throw new CraftSecurityError(
      'CRAFT_TRANSFER_SNAPSHOT_TOO_LARGE',
      `Snapshot exceeds the ${policy.maxBytes}-byte limit.`,
    );
  }
  return json
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

const SKIP_ENTRY = Symbol('skip-transfer-entry');

function readSerializableEntry(
  entry: CraftPrimitiveEntry,
  maxDepth = Number.POSITIVE_INFINITY,
  redactors: readonly CraftTransferRedactor[] = [],
  report: (withheld: string) => void,
): unknown | typeof SKIP_ENTRY {
  let value: unknown;
  try {
    value = entry.read();
  } catch {
    return SKIP_ENTRY;
  }
  let redacted = copyUnlessSensitive(entry.address, value, report);
  if (redacted === SKIP_ENTRY) return SKIP_ENTRY;
  for (const redactor of redactors) {
    redacted = redactor(redacted, entry.address);
  }
  if (redacted === undefined && value !== undefined) return SKIP_ENTRY;
  assertSerializable(redacted, entry.address, new Set(), 0, maxDepth);
  return redacted;
}

/**
 * A safety net on names, not the transfer policy: it does not look for secrets
 * inside values, and a secret under any other name is sent. The policy is
 * `transfer.mode`, `transfer.allow` and `transfer.redact`.
 *
 * The verdict of each name is listed in the spec of this file.
 *
 * This pattern matches a `_`, `-` or `:` delimited part of a name. It applies
 * to every value, and to the host names of an address.
 */
const DELIMITED_SENSITIVE_NAME =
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

function isSensitiveName(name: string, read: () => unknown): boolean {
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
 * A copy of the value for the redactors, or `SKIP_ENTRY` when it sits under a
 * sensitive name or holds one. The whole entry then stays on the server: an
 * object sent without one of its keys looks complete to the browser, which
 * would not load it again.
 */
function copyUnlessSensitive(
  address: string,
  value: unknown,
  report: (withheld: string) => void,
): unknown {
  const declaration = ɵnormalizePrimitiveAddress(address);
  // The primitive's own name is judged before. This catches its hosts.
  if (DELIMITED_SENSITIVE_NAME.test(address)) {
    report(
      `"${declaration}" sits under a host with a sensitive name: it stays on the server. Rename the host if it holds nothing secret.`,
    );
    return SKIP_ENTRY;
  }
  let sensitive = false;
  const copy = copyWithoutSensitiveKeys(value, new Set(), (key) => {
    sensitive = true;
    report(
      `key "${key}" of "${declaration}" has a name treated as sensitive: the whole primitive stays on the server. Rename the key if it holds nothing secret.`,
    );
  });
  return sensitive ? SKIP_ENTRY : copy;
}

/** Walks the whole value, so that every key to rename is reported at once. */
function copyWithoutSensitiveKeys(
  value: unknown,
  seen: Set<object>,
  report: (key: string) => void,
): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) return value;
    seen.add(value);
    const result = value.map((item) =>
      copyWithoutSensitiveKeys(item, seen, report),
    );
    seen.delete(value);
    return result;
  }
  if (isRecord(value)) {
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      return value;
    }
    if (seen.has(value)) return value;
    seen.add(value);
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      // An undefined field is not sent: it withholds nothing.
      if (child !== undefined && isSensitiveName(key, () => child)) {
        report(key);
        continue;
      }
      result[key] = copyWithoutSensitiveKeys(child, seen, report);
    }
    seen.delete(value);
    return result;
  }
  return value;
}

/**
 * Une primitive n'est transférée que si la politique la nomme. Un défaut
 * ouvert ne protégerait rien : c'est l'application qui sait ce qui peut
 * atterrir dans le HTML envoyé au navigateur, pas le framework.
 */
function isTransferable(
  entry: CraftPrimitiveEntry,
  policy: CraftTransferPolicy | undefined,
  legacy: boolean | undefined,
  allowed: ReadonlySet<string> | undefined,
): boolean {
  if (entry.transfer === false) return false;
  if (!policy) return legacy !== false;
  if (policy.mode === 'legacy') return true;
  if (policy.mode === 'deny') return false;
  return allowed?.has(entry.address) === true;
}

/**
 * The live addresses an allowlist names. The `#n` ordinals of an address count
 * what was created before it, which differs from one runtime and one framework
 * version to the next: they cannot be what an entry written in source code
 * matches on. An entry therefore matches its exact address, or else the one
 * primitive sharing its ordinal-free address. With several (repeated rows),
 * none is guessed, as for a replay.
 */
function resolveAllowlist(
  entries: readonly CraftPrimitiveEntry[],
  allow: readonly string[],
): ReadonlySet<string> {
  const exact = new Set(entries.map((entry) => entry.address));
  const byDeclaration = new Map<string, string[]>();
  for (const { address } of entries) {
    const declaration = ɵnormalizePrimitiveAddress(address);
    const instances = byDeclaration.get(declaration);
    if (instances) instances.push(address);
    else byDeclaration.set(declaration, [address]);
  }

  const allowed = new Set<string>();
  for (const declared of allow) {
    if (exact.has(declared)) {
      allowed.add(declared);
      continue;
    }
    const instances = byDeclaration.get(ɵnormalizePrimitiveAddress(declared));
    if (instances?.length === 1) allowed.add(instances[0]);
  }
  return allowed;
}

function redactorsByDeclaration(
  redact: CraftTransferPolicy['redact'],
): ReadonlyMap<string, readonly CraftTransferRedactor[]> {
  const byDeclaration = new Map<string, CraftTransferRedactor[]>();
  for (const [address, redactor] of Object.entries(redact ?? {})) {
    const declaration = ɵnormalizePrimitiveAddress(address);
    const redactors = byDeclaration.get(declaration);
    if (redactors) redactors.push(redactor);
    else byDeclaration.set(declaration, [redactor]);
  }
  return byDeclaration;
}

/** Warning owner of a policy with neither `allow` nor `redact`. */
const withheldWithoutList = {};

/** Warnings already printed for a policy: a server renders it per request. */
const reportedByPolicy = new WeakMap<object, Set<string>>();

function warnOnce(owner: object, message: string): void {
  let reported = reportedByPolicy.get(owner);
  if (!reported) reportedByPolicy.set(owner, (reported = new Set()));
  if (reported.has(message)) return;
  reported.add(message);
  console.warn(message);
}

const nameOf = (declaration: string) => declaration.split(' / ').at(-1);

/**
 * A redactor that stops matching fails nothing and sends the data it was there
 * to protect. As for the allowlist, a page not rendering its primitive is
 * normal: a key is reported only when a primitive carrying its name leaves
 * with no redactor.
 */
function reportUnmatchedRedactors(
  entries: readonly CraftPrimitiveEntry[],
  redact: Readonly<Record<string, CraftTransferRedactor>>,
  unredacted: readonly string[],
): void {
  const rendered = new Set(
    entries.map((entry) => ɵnormalizePrimitiveAddress(entry.address)),
  );
  for (const key of Object.keys(redact)) {
    const declaration = ɵnormalizePrimitiveAddress(key);
    if (rendered.has(declaration)) continue;
    const exposed = unredacted.find(
      (candidate) => nameOf(candidate) === nameOf(declaration),
    );
    if (exposed === undefined) continue;
    warnOnce(
      redact,
      `CRAFT_TRANSFER_REDACT_UNMATCHED: transfer.redact key "${key}" names no primitive of this render, but one with the same name is sent to the browser unredacted. If it is the one you meant, replace the key with "${exposed}".`,
    );
  }
}

/**
 * An entry that stops matching costs the transfer without failing anything: the
 * browser fetches again, then hydration mismatches far from the cause. A page
 * simply not rendering a listed primitive is normal, so an entry is reported
 * only when a primitive carrying its name is here and stays on the server.
 */
function reportUnmatchedEntries(
  entries: readonly CraftPrimitiveEntry[],
  allow: readonly string[],
  allowed: ReadonlySet<string>,
): void {
  const leftBehind = entries
    .filter((entry) => entry.transfer !== false && !allowed.has(entry.address))
    .map((entry) => ɵnormalizePrimitiveAddress(entry.address));
  if (leftBehind.length === 0) return;

  for (const declared of allow) {
    if (allowed.has(declared)) continue;
    const declaration = ɵnormalizePrimitiveAddress(declared);
    const sameName = leftBehind.filter(
      (candidate) => nameOf(candidate) === nameOf(declaration),
    );
    if (sameName.length === 0) continue;

    const repeated = sameName.includes(declaration);
    const message = repeated
      ? `CRAFT_TRANSFER_ALLOWLIST_UNMATCHED: transfer.allow entry "${declared}" matches several instances once "#n" ordinals are ignored. None is transferred, so the browser fetches their data again. Repeated instances have no identity shared by server and browser: hold that data in one primitive above the repeated part.`
      : `CRAFT_TRANSFER_ALLOWLIST_UNMATCHED: transfer.allow entry "${declared}" names no primitive of this render, but one with the same name stays on the server and the browser fetches its data again. If it is the one you meant, replace the entry with "${sameName[0]}".`;

    warnOnce(allow, message);
  }
}

function validateCraftTransferSnapshot(
  snapshot: unknown,
  policy?: CraftTransferPolicy,
): asserts snapshot is CraftTransferSnapshot {
  if (
    !isRecord(snapshot) ||
    snapshot['version'] !== CRAFT_TRANSFER_SNAPSHOT_VERSION
  ) {
    throw new CraftSecurityError(
      'CRAFT_TRANSFER_SNAPSHOT_INVALID',
      'Unsupported or missing transfer snapshot version.',
    );
  }
  if (
    Object.keys(snapshot).some(
      (key) => !['version', 'values', 'queries', 'untransferred'].includes(key),
    )
  ) {
    throw new CraftSecurityError(
      'CRAFT_TRANSFER_SNAPSHOT_INVALID',
      'The snapshot contains unknown top-level fields.',
    );
  }
  if (!isRecord(snapshot['values']) || !isRecord(snapshot['queries'])) {
    throw new CraftSecurityError(
      'CRAFT_TRANSFER_SNAPSHOT_INVALID',
      'The snapshot must contain values and queries objects.',
    );
  }
  const untransferred = snapshot['untransferred'] ?? [];
  if (
    !Array.isArray(untransferred) ||
    untransferred.some((address) => typeof address !== 'string')
  ) {
    throw new CraftSecurityError(
      'CRAFT_TRANSFER_SNAPSHOT_INVALID',
      'The untransferred field must be a list of addresses.',
    );
  }
  untransferred.forEach(assertKnownAddress);
  const maxDepth = policy?.maxDepth ?? Number.POSITIVE_INFINITY;
  for (const [address, value] of Object.entries(snapshot['values'])) {
    assertKnownAddress(address);
    assertSerializable(value, address, new Set(), 0, maxDepth);
  }
  for (const [address, query] of Object.entries(snapshot['queries'])) {
    assertKnownAddress(address);
    if (!isRecord(query) || typeof query['status'] !== 'string') {
      throw new CraftSecurityError(
        'CRAFT_TRANSFER_SNAPSHOT_INVALID',
        `Invalid query entry at ${address}.`,
      );
    }
    if (
      Object.keys(query).some(
        (key) => !['status', 'value', 'error'].includes(key),
      ) ||
      !['idle', 'loading', 'reloading', 'resolved', 'error', 'local'].includes(
        query['status'],
      )
    ) {
      throw new CraftSecurityError(
        'CRAFT_TRANSFER_SNAPSHOT_INVALID',
        `Invalid query status or fields at ${address}.`,
      );
    }
    if ('value' in query) {
      assertSerializable(query['value'], address, new Set(), 0, maxDepth);
    }
    // Error payloads are deliberately not accepted from a secure client path.
    if (policy && 'error' in query) {
      throw new CraftSecurityError(
        'CRAFT_TRANSFER_SNAPSHOT_INVALID',
        `Query errors cannot be transferred at ${address}.`,
      );
    }
  }
  if (policy?.maxBytes !== undefined) {
    const json = JSON.stringify(snapshot);
    if (byteLength(json) > policy.maxBytes) {
      throw new CraftSecurityError(
        'CRAFT_TRANSFER_SNAPSHOT_TOO_LARGE',
        `Snapshot exceeds the ${policy.maxBytes}-byte limit.`,
      );
    }
  }
}

function assertKnownAddress(address: string): void {
  const segments = address.split(' / ');
  const last = segments.at(-1) ?? '';
  if (
    segments.some((segment) => !/^[A-Za-z][A-Za-z0-9:_#.-]*$/.test(segment)) ||
    !/^(?:state|query|mutation|asyncProcess|queryParams):[A-Za-z][A-Za-z0-9_.:-]*#\d+$/.test(
      last,
    )
  ) {
    throw new CraftSecurityError(
      'CRAFT_TRANSFER_SNAPSHOT_INVALID',
      `Unknown primitive address "${address}".`,
    );
  }
}

function isRecord(value: unknown): value is Record<string, any> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function assertSerializable(
  value: unknown,
  address: string,
  seen: Set<object>,
  depth = 0,
  maxDepth = Number.POSITIVE_INFINITY,
): void {
  if (depth > maxDepth) {
    throw new CraftSecurityError(
      'CRAFT_TRANSFER_SNAPSHOT_TOO_DEEP',
      `Transfer value "${address}" exceeds the depth limit.`,
    );
  }
  if (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return;
  }
  if (typeof value === 'bigint' || typeof value === 'function') {
    throw new Error(
      `Craft transfer value "${address}" is not JSON-serializable.`,
    );
  }
  if (typeof value !== 'object') return;
  if (seen.has(value)) {
    throw new Error(`Craft transfer value "${address}" contains a cycle.`);
  }
  if (
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== Array.prototype
  ) {
    throw new Error(
      `Craft transfer value "${address}" must contain only plain objects and arrays.`,
    );
  }
  seen.add(value);
  for (const child of Object.values(value)) {
    assertSerializable(child, address, seen, depth + 1, maxDepth);
  }
  seen.delete(value);
}
