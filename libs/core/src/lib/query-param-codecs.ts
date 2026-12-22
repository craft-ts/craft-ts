import {
  craftException,
  isCraftException,
  type AnyCraftException,
} from './craft-exception';
import type { QueryParamsCodec } from './query-params';
type Raw = string | string[];
type Codec<T> = QueryParamsCodec<Raw, T>;
type Schema<T> = {
  readonly '~standard': {
    readonly version: 1;
    validate(
      value: unknown,
    ):
      | { value: T; issues?: undefined }
      | { issues: readonly unknown[] }
      | PromiseLike<unknown>;
  };
};

function invalid(value: unknown, error: unknown = 'Invalid query parameter') {
  return craftException(
    { _tag: 'QueryParamDecodeError', scope: 'parse', identifier: '' },
    { key: '', value, error },
  );
}
function scalar<T>(
  parse: (s: string) => T | AnyCraftException,
  encode: (v: T) => string = String,
  eq?: Codec<T>['eq'],
): Codec<T> {
  return {
    decode(raw) {
      if (typeof raw !== 'string') return invalid(raw);
      try {
        return parse(raw);
      } catch (error) {
        return invalid(raw, error);
      }
    },
    encode,
    eq,
  };
}
const integer = (s: string) =>
  /^[+-]?\d+$/.test(s) && Number.isSafeInteger(Number(s))
    ? Number(s)
    : invalid(s);
const dateEq = (a: Date, b: Date) => a.getTime() === b.getTime();
function iso(s: string, time: boolean) {
  const date = new Date(s);
  if (
    !(
      time
        ? /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/
        : /^\d{4}-\d\d-\d\d$/
    ).test(s) ||
    !Number.isFinite(date.getTime()) ||
    new Date(s.slice(0, 10)).toISOString().slice(0, 10) !== s.slice(0, 10)
  )
    return invalid(s);
  return date;
}
function array<T>(codec: Codec<T>, separator?: string): Codec<T[]> {
  return {
    decode(raw) {
      if (separator !== undefined && Array.isArray(raw)) return invalid(raw);
      const values = Array.isArray(raw)
        ? raw
        : separator === undefined
          ? [raw]
          : raw === ''
            ? []
            : raw.split(separator);
      const result: T[] = [];
      try {
        for (const value of values) {
          const item = codec.decode(value);
          if (isCraftException(item)) return invalid(raw, item);
          result.push(item);
        }
      } catch (error) {
        return invalid(raw, error);
      }
      return result;
    },
    encode(values) {
      const result: string[] = [];
      for (const value of values) {
        const item = codec.encode(value);
        if (isCraftException(item)) return item;
        if (typeof item !== 'string')
          throw new TypeError('Expected a scalar codec');
        result.push(item);
      }
      return separator === undefined ? result : result.join(separator);
    },
    eq: (a, b) =>
      a.length === b.length &&
      a.every((v, i) => (codec.eq ? codec.eq(v, b[i]!) : v === b[i])),
  };
}
export const queryParamCodec = {
  string: () => scalar<string>((s) => s),
  integer: () => scalar<number>(integer),
  float: () =>
    scalar<number>((s) =>
      /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) &&
      Number.isFinite(Number(s))
        ? Number(s)
        : invalid(s),
    ),
  boolean: () =>
    scalar<boolean>((s) =>
      s === 'true' ? true : s === 'false' ? false : invalid(s),
    ),
  literal: <const V extends readonly string[]>(values: V) =>
    scalar<V[number]>((s) => (values.includes(s) ? s : invalid(s))),
  numberLiteral: <const V extends readonly number[]>(values: V) =>
    scalar<V[number]>((s) =>
      s.trim() && Number.isFinite(+s) && values.includes(+s) ? +s : invalid(s),
    ),
  isoDate: () =>
    scalar<Date>(
      (s) => iso(s, false),
      (d) => d.toISOString().slice(0, 10),
      dateEq,
    ),
  isoDateTime: () =>
    scalar<Date>(
      (s) => iso(s, true),
      (d) => d.toISOString(),
      dateEq,
    ),
  timestamp: () =>
    scalar<Date>(
      (s) => {
        const n = integer(s);
        return typeof n === 'number' && Number.isFinite(new Date(n).getTime())
          ? new Date(n)
          : invalid(s);
      },
      (d) => String(d.getTime()),
      dateEq,
    ),
  index: () =>
    scalar<number>(
      (s) => {
        const n = integer(s);
        return typeof n === 'number' && n > 0 ? n - 1 : invalid(s);
      },
      (n) => String(n + 1),
    ),
  arrayOf: <T>(codec: Codec<T>, separator = ',') => array(codec, separator),
  nativeArrayOf: <T>(codec: Codec<T>) => array(codec),
  json: <T>(
    validate: ((value: unknown) => T | AnyCraftException) | Schema<T>,
  ) =>
    scalar<T>(
      (s) => {
        const value: unknown = JSON.parse(s);
        if (typeof validate === 'function') {
          const result = validate(value);
          return isCraftException(result) ? invalid(s, result) : result;
        }
        const result = validate['~standard'].validate(value);
        if ('then' in result) {
          void Promise.resolve(result).catch(() => undefined);
          return invalid(s, 'Expected synchronous validation');
        }
        return result.issues ? invalid(s, result.issues) : result.value;
      },
      (v) => JSON.stringify(v),
    ),
};
