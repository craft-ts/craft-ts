/**
 * What a debug session recording withholds, and how it says so.
 *
 * Whether a name is secret is decided by `@craft-ts/core`
 * (`craft-sensitive-name.ts`), for the SSR transfer and the recordings alike.
 * The filters here add only words they withheld before that classifier was
 * shared, so that nothing starts to travel. The verdict of each name for each
 * filter is listed in `debug-session-sensitive.spec.ts`.
 *
 * This is a safety net on names. It does not find a secret under another name,
 * in free text, or in a value whose shape says nothing. The protection is not
 * to record: `data-craft-sensitive`, `transfer: false` or a custom redactor.
 */
import {
  ɵisSensitiveControl,
  ɵisSensitiveFieldName,
  ɵisSensitiveName,
} from '@craft-ts/core/internal';

/** What stands for a withheld value in a recording. */
export const WITHHELD_VALUE = '[REDACTED]';

/** Withheld anywhere in a key by the recordings since before the classifier. */
export const RECORDED_SECRET_WORDS =
  /password|passwd|secret|token|authorization|cookie|api[-_]?key|private[-_]?key/i;

/** `state:userPassword#2`: a part of an address, naming `userPassword`. */
const ADDRESS_SEGMENT = /^[A-Za-z$]+:([^/]+?)(?:#\d+)?$/;
/** What holds primitives: `service:session` is a domain, not a secret. */
const HOST_SEGMENT = /^(?:service|component|route):/;

/**
 * The verdict of the shared classifier for a key or a primitive address
 * (`service:auth / state:session#1`). A boolean or `null` carries no secret.
 *
 * In an address, every primitive and method is judged. A host is judged on the
 * words recordings always withheld only: unlike the SSR transfer, a host named
 * `session` or `pass` does not empty the recording of everything under it.
 *
 * This difference is intended, do not align the two: withholding too much from
 * the transfer costs a reload in the browser, withholding too much from a
 * recording makes its replay impossible (`service:session` would lose every
 * argument of `signIn`).
 */
export function namesSensitiveData(name: string, value: unknown = ''): boolean {
  const segments = name.split(' / ');
  if (segments.length === 1 && !ADDRESS_SEGMENT.test(name))
    return ɵisSensitiveName(name, () => value);
  return segments.some((segment) =>
    HOST_SEGMENT.test(segment)
      ? RECORDED_SECRET_WORDS.test(segment)
      : ɵisSensitiveName(
          ADDRESS_SEGMENT.exec(segment)?.[1] ?? segment,
          () => value,
        ),
  );
}

/** A key of a recorded object: also the words recordings always withheld. */
export function isSensitiveRecordedKey(
  key: string,
  value: unknown = '',
): boolean {
  return RECORDED_SECRET_WORDS.test(key) || namesSensitiveData(key, value);
}

const FIELD_NAME_ATTRIBUTES = ['name', 'id', 'data-craft-name'];

/** A form field whose value stays with the person, as for the page actor. */
export function isSensitiveRecordedField(element: Element): boolean {
  // `ɵisSensitiveControl` reads the type, `autocomplete` and the
  // `data-craft-sensitive` mark; a `select` has only its names.
  return (
    ɵisSensitiveControl(element) ||
    FIELD_NAME_ATTRIBUTES.some((attribute) => {
      const name = element.getAttribute(attribute);
      return (
        !!name &&
        (RECORDED_SECRET_WORDS.test(name) || ɵisSensitiveFieldName(name))
      );
    })
  );
}

export function recordedFieldName(element: Element): string {
  return (
    FIELD_NAME_ATTRIBUTES.map((attribute) =>
      element.getAttribute(attribute),
    ).find((name) => !!name) ?? element.tagName.toLowerCase()
  );
}

const reported = new Set<string>();
const MAX_REPORTS = 200;

/**
 * Says, once per name, that a recording is incomplete. The value is never part
 * of the message.
 */
export function reportWithheld(where: string, name: string): void {
  const label = name.replace(/#\d+/g, '').slice(0, 200);
  const report = `${where} ${label}`;
  if (reported.has(report) || reported.size >= MAX_REPORTS) return;
  reported.add(report);
  console.warn(
    `CRAFT_RECORDING_SENSITIVE_WITHHELD: "${label}" (${where}) has a name treated as sensitive: its value is left out of the debug session. A replay or a resume must get it again from the live app. Rename it if it holds nothing secret.`,
  );
}

/** @internal Lets a test see a report again. */
export function ɵresetWithheldReports(): void {
  reported.clear();
}

/** A JSON Web Token, alone or inside a text: its header starts with `{"`. */
const JSON_WEB_TOKEN =
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;

/** Masks the tokens whose shape says what they are, whatever their name. */
export function maskJsonWebTokens(text: string): string {
  return text.replace(JSON_WEB_TOKEN, WITHHELD_VALUE);
}

/** A whole value, with or without its `Bearer` scheme, that is a JWT. */
export function isJsonWebToken(value: string): boolean {
  return /^(?:bearer\s+)?eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*$/i.test(
    value,
  );
}

/** `?name=value`, `&name=value`, `#name=value`. */
const QUERY_PAIR = /([?&#])([^=&#?\s]+)=([^&#\s]+)/g;

/** Masks, in a URL or route, the parameters whose name is sensitive. */
export function redactSensitiveQuery(url: string): string {
  return url.replace(
    QUERY_PAIR,
    (pair, separator: string, rawName: string, value: string) => {
      const name = decodeName(rawName);
      // The shared verdict only: a pagination cursor is needed to replay.
      if (!namesSensitiveData(name, value)) return pair;
      if (/^(?:craft-ref(?::|%3A)|%5BREDACTED|\[REDACTED)/i.test(value))
        return pair;
      reportWithheld('URL parameter', name);
      return `${separator}${rawName}=${encodeURIComponent(WITHHELD_VALUE)}`;
    },
  );
}

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name.replace(/\+/g, ' '));
  } catch {
    return name;
  }
}
