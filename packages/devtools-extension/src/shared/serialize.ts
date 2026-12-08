/**
 * Application values cannot cross `postMessage` as they are: a function, a
 * signal, a DOM node or a class instance with a getter that throws would make
 * the structured clone fail, and a large or cyclic graph would freeze the
 * page. Every value leaves the page as a `DevToolsValue`: JSON data, bounded
 * in depth and size, with tagged records for what JSON cannot hold.
 */
export type DevToolsValue =
  | string
  | number
  | boolean
  | null
  | Readonly<{ $t: 'undefined' }>
  | Readonly<{ $t: 'number'; v: 'NaN' | 'Infinity' | '-Infinity' | '-0' }>
  | Readonly<{ $t: 'bigint'; v: string }>
  | Readonly<{ $t: 'symbol'; v: string }>
  | Readonly<{ $t: 'function'; name: string }>
  | Readonly<{ $t: 'date'; v: string }>
  | Readonly<{ $t: 'regexp'; v: string }>
  | Readonly<{ $t: 'error'; name: string; message: string }>
  | Readonly<{ $t: 'node'; v: string }>
  | Readonly<{ $t: 'promise' }>
  | Readonly<{ $t: 'circular' }>
  | Readonly<{ $t: 'depth' }>
  | Readonly<{ $t: 'unreadable'; message: string }>
  | Readonly<{ $t: 'string'; v: string; length: number }>
  | Readonly<{ $t: 'array'; items: readonly DevToolsValue[]; length: number }>
  | Readonly<{
      $t: 'map';
      entries: readonly (readonly [DevToolsValue, DevToolsValue])[];
      size: number;
    }>
  | Readonly<{ $t: 'set'; items: readonly DevToolsValue[]; size: number }>
  | Readonly<{
      $t: 'object';
      /** The constructor name of a class instance; absent for a plain object. */
      name?: string;
      entries: readonly (readonly [string, DevToolsValue])[];
      size: number;
    }>;

export type SerializeLimits = Readonly<{
  depth: number;
  /** Items kept per array, map, set or object. */
  items: number;
  /** Characters kept per string. */
  string: number;
}>;

export const DEFAULT_LIMITS: SerializeLimits = {
  depth: 6,
  items: 100,
  string: 2000,
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A value turned into plain data that `postMessage` and JSON both accept. */
export function serializeValue(
  value: unknown,
  limits: SerializeLimits = DEFAULT_LIMITS,
): DevToolsValue {
  const ancestors = new Set<object>();

  const visit = (input: unknown, depth: number): DevToolsValue => {
    switch (typeof input) {
      case 'string':
        return input.length > limits.string
          ? {
              $t: 'string',
              v: input.slice(0, limits.string),
              length: input.length,
            }
          : input;
      case 'boolean':
        return input;
      case 'number':
        if (Number.isNaN(input)) return { $t: 'number', v: 'NaN' };
        if (input === Infinity) return { $t: 'number', v: 'Infinity' };
        if (input === -Infinity) return { $t: 'number', v: '-Infinity' };
        if (Object.is(input, -0)) return { $t: 'number', v: '-0' };
        return input;
      case 'undefined':
        return { $t: 'undefined' };
      case 'bigint':
        return { $t: 'bigint', v: input.toString() };
      case 'symbol':
        return { $t: 'symbol', v: input.toString() };
      case 'function':
        // A Craft signal is a function: what it holds is read by the hook,
        // never by calling an unknown function here.
        return { $t: 'function', name: input.name || 'anonymous' };
    }
    if (input === null) return null;
    const object = input as object;
    if (ancestors.has(object)) return { $t: 'circular' };
    if (depth >= limits.depth) return { $t: 'depth' };
    try {
      ancestors.add(object);
      return visitObject(object, depth);
    } catch (error) {
      return { $t: 'unreadable', message: errorMessage(error) };
    } finally {
      ancestors.delete(object);
    }
  };

  const visitObject = (object: object, depth: number): DevToolsValue => {
    if (object instanceof Date) {
      return {
        $t: 'date',
        v: Number.isNaN(object.getTime())
          ? 'Invalid Date'
          : object.toISOString(),
      };
    }
    if (object instanceof RegExp) return { $t: 'regexp', v: String(object) };
    if (object instanceof Error) {
      return { $t: 'error', name: object.name, message: object.message };
    }
    if (typeof Promise !== 'undefined' && object instanceof Promise) {
      return { $t: 'promise' };
    }
    if (isDomNode(object)) return { $t: 'node', v: describeNode(object) };
    if (Array.isArray(object) || ArrayBuffer.isView(object)) {
      const list = Array.from(object as ArrayLike<unknown>);
      return {
        $t: 'array',
        items: list
          .slice(0, limits.items)
          .map((item) => visit(item, depth + 1)),
        length: list.length,
      };
    }
    if (object instanceof Map) {
      const entries: (readonly [DevToolsValue, DevToolsValue])[] = [];
      for (const [key, item] of object) {
        if (entries.length >= limits.items) break;
        entries.push([visit(key, depth + 1), visit(item, depth + 1)]);
      }
      return { $t: 'map', entries, size: object.size };
    }
    if (object instanceof Set) {
      const items: DevToolsValue[] = [];
      for (const item of object) {
        if (items.length >= limits.items) break;
        items.push(visit(item, depth + 1));
      }
      return { $t: 'set', items, size: object.size };
    }
    const keys = Object.keys(object);
    const entries: (readonly [string, DevToolsValue])[] = [];
    for (const key of keys.slice(0, limits.items)) {
      let item: DevToolsValue;
      try {
        item = visit((object as Record<string, unknown>)[key], depth + 1);
      } catch (error) {
        item = { $t: 'unreadable', message: errorMessage(error) };
      }
      entries.push([key, item]);
    }
    const name = constructorName(object);
    return {
      $t: 'object',
      ...(name ? { name } : {}),
      entries,
      size: keys.length,
    };
  };

  return visit(value, 0);
}

function constructorName(object: object): string | undefined {
  const prototype = Object.getPrototypeOf(object) as object | null;
  if (prototype === null || prototype === Object.prototype) return undefined;
  const name = (prototype.constructor as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' && name !== 'Object' ? name : undefined;
}

type DomNodeLike = Readonly<{
  nodeType: number;
  nodeName: string;
  id?: string;
  className?: unknown;
}>;

function isDomNode(object: object): object is DomNodeLike {
  return (
    typeof (object as Partial<DomNodeLike>).nodeType === 'number' &&
    typeof (object as Partial<DomNodeLike>).nodeName === 'string'
  );
}

function describeNode(node: DomNodeLike): string {
  const name = node.nodeName.toLowerCase();
  const id = node.id ? `#${node.id}` : '';
  const classes =
    typeof node.className === 'string' && node.className.trim()
      ? `.${node.className.trim().split(/\s+/).join('.')}`
      : '';
  return `<${name}${id}${classes}>`;
}

/** A one-line rendering for lists and timelines, cut at `max` characters. */
export function previewValue(value: DevToolsValue, max = 80): string {
  const text = preview(value, 0);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function preview(value: DevToolsValue, depth: number): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value !== 'object') return String(value);
  const nested = (item: DevToolsValue) =>
    depth >= 1 && typeof item === 'object' && item !== null
      ? '…'
      : preview(item, depth + 1);
  switch (value.$t) {
    case 'undefined':
    case 'promise':
      return value.$t === 'promise' ? 'Promise' : 'undefined';
    case 'number':
    case 'bigint':
      return value.$t === 'bigint' ? `${value.v}n` : value.v;
    case 'symbol':
    case 'regexp':
    case 'node':
      return value.v;
    case 'date':
      return value.v;
    case 'function':
      return `ƒ ${value.name}()`;
    case 'error':
      return `${value.name}: ${value.message}`;
    case 'circular':
      return '[Circular]';
    case 'depth':
      return '[…]';
    case 'unreadable':
      return `[Unreadable: ${value.message}]`;
    case 'string':
      return `${JSON.stringify(value.v)}…`;
    case 'array':
      return `[${value.items.map(nested).join(', ')}${more(value.items.length, value.length)}]`;
    case 'set':
      return `Set(${value.size}) {${value.items.map(nested).join(', ')}}`;
    case 'map':
      return `Map(${value.size}) {${value.entries
        .map(([key, item]) => `${nested(key)} => ${nested(item)}`)
        .join(', ')}}`;
    case 'object': {
      const body = value.entries
        .map(([key, item]) => `${key}: ${nested(item)}`)
        .join(', ');
      return `${value.name ? `${value.name} ` : ''}{${body}${more(value.entries.length, value.size)}}`;
    }
  }
}

const more = (shown: number, total: number) =>
  total > shown ? `, …${total - shown} more` : '';

/** A multi-line, indented rendering for the detail pane. */
export function formatValue(value: DevToolsValue, indent = ''): string {
  if (value === null || typeof value !== 'object') return preview(value, 0);
  const inner = `${indent}  `;
  const lines = (
    items: readonly string[],
    open: string,
    close: string,
    extra: string,
  ) =>
    items.length === 0
      ? `${open}${extra.trim()}${close}`
      : `${open}\n${items.map((line) => `${inner}${line}`).join(',\n')}${extra ? `,\n${inner}${extra.trim()}` : ''}\n${indent}${close}`;
  switch (value.$t) {
    case 'array':
      return lines(
        value.items.map((item) => formatValue(item, inner)),
        '[',
        ']',
        value.length > value.items.length
          ? `…${value.length - value.items.length} more`
          : '',
      );
    case 'set':
      return `Set(${value.size}) ${lines(
        value.items.map((item) => formatValue(item, inner)),
        '{',
        '}',
        value.size > value.items.length
          ? `…${value.size - value.items.length} more`
          : '',
      )}`;
    case 'map':
      return `Map(${value.size}) ${lines(
        value.entries.map(
          ([key, item]) =>
            `${formatValue(key, inner)} => ${formatValue(item, inner)}`,
        ),
        '{',
        '}',
        value.size > value.entries.length
          ? `…${value.size - value.entries.length} more`
          : '',
      )}`;
    case 'object':
      return `${value.name ? `${value.name} ` : ''}${lines(
        value.entries.map(
          ([key, item]) => `${key}: ${formatValue(item, inner)}`,
        ),
        '{',
        '}',
        value.size > value.entries.length
          ? `…${value.size - value.entries.length} more`
          : '',
      )}`;
    default:
      return preview(value, 0);
  }
}
