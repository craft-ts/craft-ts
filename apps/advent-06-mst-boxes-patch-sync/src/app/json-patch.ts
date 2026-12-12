/**
 * JSON Patch (RFC 6902), the subset MobX-State-Tree emits from `onPatch` and
 * accepts in `applyPatch`: `add`, `replace` and `remove`.
 *
 * MST derives the patches from its observable tree. A Craft state holds an
 * immutable value instead, so the patches of a change are the difference
 * between the value before and the value after: `diffJson(previous, next)`.
 * Unchanged branches keep their identity, so the walk stops at them.
 */

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

type JsonObject = { readonly [key: string]: Json };

export type JsonPatch =
  | {
      readonly op: 'add' | 'replace';
      readonly path: string;
      readonly value: Json;
    }
  | { readonly op: 'remove'; readonly path: string };

const OPS: readonly string[] = ['add', 'replace', 'remove'];

function isJsonObject(value: Json): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonArray(value: Json): value is readonly Json[] {
  return Array.isArray(value);
}

/** RFC 6901: `~` is written `~0` and `/` is written `~1`. */
function escapeToken(token: string): string {
  return token.replaceAll('~', '~0').replaceAll('/', '~1');
}

function unescapeToken(token: string): string {
  return token.replaceAll('~1', '/').replaceAll('~0', '~');
}

function child(path: string, token: string | number): string {
  return `${path}/${escapeToken(String(token))}`;
}

/** The patches that turn `previous` into `next`, in the order MST would apply them. */
export function diffJson(
  previous: Json,
  next: Json,
  path = '',
): readonly JsonPatch[] {
  if (previous === next) return [];
  if (isJsonObject(previous) && isJsonObject(next)) {
    return [
      ...Object.keys(previous)
        .filter((key) => !(key in next))
        .map((key): JsonPatch => ({ op: 'remove', path: child(path, key) })),
      ...Object.keys(next).flatMap((key): readonly JsonPatch[] =>
        key in previous
          ? diffJson(previous[key], next[key], child(path, key))
          : [{ op: 'add', path: child(path, key), value: next[key] }],
      ),
    ];
  }
  if (isJsonArray(previous) && isJsonArray(next)) {
    const common = Math.min(previous.length, next.length);
    return [
      ...previous
        .slice(0, common)
        .flatMap((item, index) =>
          diffJson(item, next[index], child(path, index)),
        ),
      ...next.slice(common).map(
        (value, offset): JsonPatch => ({
          op: 'add',
          path: child(path, common + offset),
          value,
        }),
      ),
      // Removed from the end, so every index stays valid while applying.
      ...previous.slice(common).map(
        (_, offset): JsonPatch => ({
          op: 'remove',
          path: child(path, previous.length - 1 - offset),
        }),
      ),
    ];
  }
  return [{ op: 'replace', path, value: next }];
}

function parsePath(path: string): readonly string[] | undefined {
  if (path === '') return [];
  if (!path.startsWith('/')) return undefined;
  return path.slice(1).split('/').map(unescapeToken);
}

function arrayIndex(
  token: string,
  length: number,
  op: JsonPatch['op'],
): number | undefined {
  if (op === 'add' && token === '-') return length;
  if (!/^(0|[1-9]\d*)$/.test(token)) return undefined;
  const index = Number(token);
  const last = op === 'add' ? length : length - 1;
  return index <= last ? index : undefined;
}

function applyAt(
  document: Json,
  tokens: readonly string[],
  patch: JsonPatch,
): Json | undefined {
  const [token, ...rest] = tokens;
  if (token === undefined) {
    return patch.op === 'remove' ? undefined : patch.value;
  }
  if (isJsonArray(document)) {
    const index = arrayIndex(
      token,
      document.length,
      rest.length ? 'replace' : patch.op,
    );
    if (index === undefined) return undefined;
    if (rest.length) {
      const updated = applyAt(document[index], rest, patch);
      return updated === undefined
        ? undefined
        : document.map((item, at) => (at === index ? updated : item));
    }
    if (patch.op === 'add') {
      return [
        ...document.slice(0, index),
        patch.value,
        ...document.slice(index),
      ];
    }
    if (patch.op === 'remove') return document.filter((_, at) => at !== index);
    return document.map((item, at) => (at === index ? patch.value : item));
  }
  if (isJsonObject(document)) {
    if (rest.length) {
      if (!(token in document)) return undefined;
      const updated = applyAt(document[token], rest, patch);
      return updated === undefined
        ? undefined
        : { ...document, [token]: updated };
    }
    if (patch.op === 'remove') {
      if (!(token in document)) return undefined;
      return Object.fromEntries(
        Object.entries(document).filter(([key]) => key !== token),
      );
    }
    if (patch.op === 'replace' && !(token in document)) return undefined;
    return { ...document, [token]: patch.value };
  }
  return undefined;
}

/**
 * Applies the patches in order. Like MST's `applyPatch`, a patch that does not
 * fit the document rejects the whole batch: the result is `undefined`.
 */
export function applyJsonPatches(
  document: Json,
  patches: readonly JsonPatch[],
): Json | undefined {
  return patches.reduce<Json | undefined>((current, patch) => {
    if (current === undefined) return undefined;
    const tokens = parsePath(patch.path);
    if (tokens === undefined) return undefined;
    if (tokens.length === 0 && patch.op === 'remove') return undefined;
    return applyAt(current, tokens, patch);
  }, document);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isJson(value: unknown): value is Json {
  if (value === null) return true;
  if (['boolean', 'string'].includes(typeof value)) return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  return isRecord(value) && Object.values(value).every(isJson);
}

function isJsonPatch(value: unknown): value is JsonPatch {
  if (!isRecord(value)) return false;
  const { op, path } = value;
  if (typeof op !== 'string' || !OPS.includes(op)) return false;
  if (typeof path !== 'string') return false;
  return op === 'remove' || ('value' in value && isJson(value['value']));
}

/** What crosses the wire: a message is a non-empty list of patches. */
export function isJsonPatchList(value: unknown): value is readonly JsonPatch[] {
  return Array.isArray(value) && value.length > 0 && value.every(isJsonPatch);
}

const UUID = /([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/**
 * `replace /boxes/ce9131ee…/x 120`, as upstream's `server.js` logs each
 * message, with identifiers cut to their first eight characters.
 */
export function describePatch(patch: JsonPatch): string {
  const text =
    patch.op === 'remove'
      ? `${patch.op} ${patch.path}`
      : `${patch.op} ${patch.path} ${JSON.stringify(patch.value)}`;
  return text.replace(UUID, '$1…');
}
