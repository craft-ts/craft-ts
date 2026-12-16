/**
 * Data cases derived from an Effect Schema.
 *
 * The matrix enumerates *conditions*; `contentCases` crosses *data* into it. A
 * Schema already says most of what that data can be, so three different things
 * are derived from it, and they are not mixed:
 *
 * - **discrete** (literals, booleans, optional, nullable, arrays, unions) is
 *   enumerated — chance would miss a literal one run out of n;
 * - **continuous** (string length, number) is bisected between the bounds the
 *   schema declares — see `transitions.ts`;
 * - **random** values are for invariants only (`sampleCases`): they are valid,
 *   seeded, and claim no coverage.
 *
 * The schema is the one the application already hands to CraftTS:
 * `Schema.toStandardSchemaV1` returns the very object it was given, so the
 * structure is still there — export it, and pass it here.
 *
 * Published as `@craft-ts/style-testing/schema-cases`, not from the main entry:
 * it loads `effect`, which producing an attestation must not require.
 */
import { Schema, SchemaAST } from 'effect';
import { FastCheck } from 'effect/testing';
import type { AnyAxisPoint } from '@craft-ts/style';
import type { LayoutSignature } from './digest.ts';
import {
  findTransitions,
  magnitudeGrid,
  type TransitionSearch,
} from './transitions.ts';

/**
 * An Effect Schema, or the Standard Schema an application passes to `query`, a
 * server function… `T` is read from either side, so it survives a value typed
 * as a bare Standard Schema.
 */
export type CaseSchema<T> =
  | Schema.Schema<T>
  | {
      readonly '~standard': {
        readonly vendor: string;
        readonly types?: { readonly output: T } | undefined;
      };
    };

export interface DataCase<T = unknown> {
  /** `status=pending`, `lines=empty`, `title@len=34`. */
  readonly id: string;
  /** Schema path the case varies: `status`, `lines[].label`, `''` for root. */
  readonly path: string;
  readonly value: T;
}

/**
 * How a field shows on screen: a state axis (`defineStateAxis`), whose point
 * names are matched against the field value, or a `branch()` name, whose side
 * is the truthiness of the value (an empty array is `false`).
 */
export type SchemaBinding =
  | Readonly<Record<string, AnyAxisPoint>>
  | string
  | {
      readonly branch: string;
      readonly when?: (value: unknown) => boolean;
    };

export interface ContinuousSpec {
  /** Narrow, or supply, a bound the schema does not declare. */
  readonly min?: number;
  readonly max?: number;
  /**
   * Strings only. `words` (default) wraps like prose; `chars` is one unbroken
   * token, the worst case for overflow.
   */
  readonly text?: 'words' | 'chars';
}

export interface SchemaCasesOptions {
  readonly seed?: number;
  /** Item count of the `many` array case, clamped to the schema bounds. */
  readonly many?: number;
  readonly bind?: Readonly<Record<string, SchemaBinding>>;
  readonly continuous?:
    | readonly string[]
    | Readonly<Record<string, ContinuousSpec>>;
}

export interface ContinuousDomain<T = unknown> {
  readonly path: string;
  /** `len`: the number is a string length. `value`: the number is the value. */
  readonly unit: 'len' | 'value';
  readonly min: number;
  readonly max: number;
  /** The field itself at `n`. */
  readonly fieldAt: (n: number) => string | number;
  /** The whole data value with the field set at `n`. Throws if invalid. */
  readonly valueAt: (n: number) => T;
}

export interface SchemaCoverage {
  /** Axis points no data case reaches. */
  readonly gaps: readonly { path: string; axis: string; point: string }[];
  /** Branch sides no data case reaches. */
  readonly branchGaps: readonly {
    path: string;
    branch: string;
    side: boolean;
  }[];
  /** Literals of a bound field that its axis has no point for. */
  readonly unboundLiterals: readonly {
    path: string;
    axis: string;
    literal: string;
  }[];
}

export interface SchemaCases<T> {
  readonly cases: readonly DataCase<T>[];
  /** Overrides the schema refuses (cross-field checks): reported, not hidden. */
  readonly skipped: readonly { id: string; path: string }[];
  readonly coverage: SchemaCoverage;
  readonly domains: Readonly<Record<string, ContinuousDomain<T>>>;
}

/** Annotation asking for word-like text: `.annotate({ visualText: 'words' })`. */
export const VISUAL_TEXT = 'visualText';

const ITEM = '[]';
const DELETE = Symbol('delete');

type Segments = readonly string[];

const joinPath = (segments: Segments): string =>
  segments.reduce(
    (path, segment) =>
      segment === ITEM
        ? `${path}${ITEM}`
        : path
          ? `${path}.${segment}`
          : segment,
    '',
  );

/** FNV-1a: one seed per path, so adding a field moves no other field's value. */
const seedFor = (seed: number, key: string): number => {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${key}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  return hash | 0;
};

interface Constraint {
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: boolean;
  exclusiveMaximum?: boolean;
  integer?: boolean;
}

/**
 * The bounds of a node, read from the generation constraint every built-in
 * check carries (`isMaxLength`, `isBetween`, `isNonEmpty`, `isInt`, …).
 */
const constraintOf = (ast: SchemaAST.AST): Constraint => {
  const out: Constraint = {};
  const visit = (check: SchemaAST.Check<never>) => {
    const constraint = check.annotations?.arbitrary?.constraint;
    if (constraint) {
      const { minLength, maxLength, integer, ordered } = constraint;
      if (minLength !== undefined) {
        out.minLength = Math.max(out.minLength ?? minLength, minLength);
      }
      if (maxLength !== undefined) {
        out.maxLength = Math.min(out.maxLength ?? maxLength, maxLength);
      }
      if (integer) out.integer = true;
      const { minimum, maximum } = ordered ?? {};
      if (
        typeof minimum === 'number' &&
        (out.minimum === undefined || minimum >= out.minimum)
      ) {
        out.minimum = minimum;
        out.exclusiveMinimum = ordered?.exclusiveMinimum === true;
      }
      if (
        typeof maximum === 'number' &&
        (out.maximum === undefined || maximum <= out.maximum)
      ) {
        out.maximum = maximum;
        out.exclusiveMaximum = ordered?.exclusiveMaximum === true;
      }
    }
    if (check._tag === 'FilterGroup') check.checks.forEach(visit);
  };
  ast.checks?.forEach((check) => visit(check as SchemaAST.Check<never>));
  return out;
};

interface Alternatives {
  absent: boolean;
  nullable: boolean;
  literals: unknown[];
  others: SchemaAST.AST[];
}

/** A union flattened into what can be enumerated and what cannot. */
const alternativesOf = (ast: SchemaAST.AST): Alternatives => {
  const out: Alternatives = {
    absent: SchemaAST.isOptional(ast),
    nullable: false,
    literals: [],
    others: [],
  };
  const visit = (node: SchemaAST.AST) => {
    switch (node._tag) {
      case 'Union':
        node.types.forEach(visit);
        break;
      case 'Undefined':
        out.absent = true;
        break;
      case 'Null':
        out.nullable = true;
        break;
      case 'Literal':
        out.literals.push(node.literal);
        break;
      case 'Enum':
        out.literals.push(...node.enums.map(([, value]) => value));
        break;
      case 'Boolean':
        out.literals.push(true, false);
        break;
      default:
        out.others.push(node);
    }
  };
  visit(ast);
  out.literals = [...new Set(out.literals)];
  return out;
};

const isStruct = (ast: SchemaAST.AST): ast is SchemaAST.Objects =>
  ast._tag === 'Objects' && ast.indexSignatures.length === 0;

const isList = (ast: SchemaAST.AST): ast is SchemaAST.Arrays =>
  ast._tag === 'Arrays' && ast.elements.length === 0 && ast.rest.length === 1;

const clamp = (value: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Math.min(Math.max(value, min), max);

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/**
 * One long text, sliced: `textOf(seed, n)` is a prefix of `textOf(seed, n + 1)`
 * up to its last character, which is what makes bisecting on `n` meaningful.
 */
const textOf = (
  seed: number,
  length: number,
  mode: 'words' | 'chars',
): string => {
  let state = seed >>> 0 || 1;
  const next = (bound: number) => {
    // xorshift32 — a text filler needs to be stable, not random.
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state % bound;
  };
  let text = '';
  let word = 2 + next(8);
  while (text.length < length) {
    if (mode === 'words' && word === 0) {
      text += ' ';
      word = 2 + next(8);
    } else {
      text += LETTERS[next(LETTERS.length)];
      word -= 1;
    }
  }
  // A trailing space would collapse on screen and trip `isTrimmed`.
  return text.endsWith(' ') ? `${text.slice(0, -1)}a` : text;
};

const sample = (ast: SchemaAST.AST, seed: number): unknown => {
  const arbitrary = Schema.toArbitrary(
    Schema.make<Schema.Schema<unknown>>(ast),
  )(FastCheck);
  const values = FastCheck.sample(arbitrary, { seed, numRuns: 20 });
  // An empty string as a base value would hide the very field it stands for.
  return values.find((value) => value !== '') ?? values[0];
};

/** A valid value with every optional field present and one item per array. */
const baseOf = (
  ast: SchemaAST.AST,
  segments: Segments,
  seed: number,
): unknown => {
  const path = joinPath(segments);
  if (ast._tag === 'Union') {
    const { literals, others, nullable } = alternativesOf(ast);
    if (literals.length) return literals[0];
    const [first] = others;
    if (first) return baseOf(first, segments, seed);
    return nullable ? null : undefined;
  }
  if (isStruct(ast)) {
    return Object.fromEntries(
      ast.propertySignatures.map(({ name, type }) => [
        name,
        baseOf(type, [...segments, String(name)], seed),
      ]),
    );
  }
  if (isList(ast)) {
    const { minLength, maxLength } = constraintOf(ast);
    return Array.from({ length: clamp(1, minLength, maxLength) }, (_, index) =>
      baseOf(
        ast.rest[0] as SchemaAST.AST,
        [...segments, ITEM],
        index === 0 ? seed : seedFor(seed, `${path}:${index}`),
      ),
    );
  }
  if (
    ast._tag === 'String' &&
    SchemaAST.resolveAt<string>(VISUAL_TEXT)(ast) === 'words'
  ) {
    const { minLength, maxLength } = constraintOf(ast);
    return textOf(
      seedFor(seed, path),
      clamp(16, minLength, maxLength),
      'words',
    );
  }
  return sample(ast, seedFor(seed, path));
};

/** Copy of `root` with the value at `segments` replaced, or removed. */
const setAt = (root: unknown, segments: Segments, next: unknown): unknown => {
  const [head, ...rest] = segments;
  if (head === undefined) return next;
  if (head === ITEM) {
    return [setAt((root as readonly unknown[])[0], rest, next)];
  }
  const copy = { ...(root as Record<string, unknown>) };
  if (rest.length === 0 && next === DELETE) delete copy[head];
  else copy[head] = setAt(copy[head], rest, next);
  return copy;
};

const getAll = (root: unknown, segments: Segments): readonly unknown[] => {
  const [head, ...rest] = segments;
  if (head === undefined) return [root];
  if (head === ITEM) {
    return Array.isArray(root)
      ? root.flatMap((item) => getAll(item, rest))
      : [];
  }
  return getAll(
    (root as Record<string, unknown> | null | undefined)?.[head],
    rest,
  );
};

/** The field naming each member of a union of structs, when there is one. */
const discriminantOf = (
  members: readonly SchemaAST.Objects[],
): { name: string; labels: string[] } | undefined => {
  for (const { name } of members[0]?.propertySignatures ?? []) {
    const labels = members.map((member) => {
      const type = member.propertySignatures.find(
        (property) => property.name === name,
      )?.type;
      return type?._tag === 'Literal' ? String(type.literal) : undefined;
    });
    if (
      labels.every((label) => label !== undefined) &&
      new Set(labels).size === labels.length
    ) {
      return { name: String(name), labels: labels as string[] };
    }
  }
  return undefined;
};

interface Candidate {
  readonly id: string;
  readonly path: string;
  readonly value: unknown;
}

interface Field {
  readonly segments: Segments;
  readonly literals: Set<unknown>;
  readonly others: SchemaAST.AST[];
  /** A value in which this field exists, to set it in. */
  readonly root: unknown;
}

const enumerate = (
  schemaAst: SchemaAST.AST,
  base: unknown,
  seed: number,
  many: number,
) => {
  const candidates: Candidate[] = [];
  const fields = new Map<string, Field>();

  const visit = (
    ast: SchemaAST.AST,
    segments: Segments,
    root: unknown,
    prefix: string,
  ): void => {
    const path = joinPath(segments);
    const { absent, nullable, literals, others } = alternativesOf(ast);
    const field = fields.get(path) ?? {
      segments,
      literals: new Set<unknown>(),
      others,
      root,
    };
    literals.forEach((literal) => field.literals.add(literal));
    fields.set(path, field);

    const add = (at: string, label: string, next: unknown) =>
      candidates.push({
        id: `${prefix}${at || '$'}=${label}`,
        path,
        value: setAt(root, segments, next),
      });

    if (absent && segments.length) add(path, 'absent', DELETE);
    if (nullable) add(path, 'null', null);
    const choices =
      literals.length + others.length + Number(nullable) + Number(absent);
    // A lone literal (a tag) has nothing to vary.
    if (choices > 1) {
      for (const literal of literals) add(path, String(literal), literal);
    }

    if (others.length > 1) {
      const structs = others.filter(isStruct);
      const tag =
        structs.length === others.length ? discriminantOf(structs) : undefined;
      others.forEach((member, index) => {
        const label = tag?.labels[index] ?? `member${index}`;
        const at = tag ? joinPath([...segments, tag.name]) : path;
        const value = baseOf(member, segments, seed);
        add(at, label, value);
        inside(
          member,
          segments,
          setAt(root, segments, value),
          `${prefix}${at || '$'}=${label}/`,
        );
      });
      return;
    }

    const [only] = others;
    if (!only) return;
    if ((absent || nullable) && !literals.length) {
      add(path, 'present', baseOf(only, segments, seed));
    }
    inside(only, segments, root, prefix);
  };

  const inside = (
    ast: SchemaAST.AST,
    segments: Segments,
    root: unknown,
    prefix: string,
  ): void => {
    if (isStruct(ast)) {
      for (const { name, type } of ast.propertySignatures) {
        visit(type, [...segments, String(name)], root, prefix);
      }
      return;
    }
    if (!isList(ast)) return;

    const path = joinPath(segments);
    const item = ast.rest[0] as SchemaAST.AST;
    const { minLength = 0, maxLength = Number.MAX_SAFE_INTEGER } =
      constraintOf(ast);
    const list = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        baseOf(
          item,
          [...segments, ITEM],
          index === 0 ? seed : seedFor(seed, `${path}:${index}`),
        ),
      );
    const add = (label: string, count: number) =>
      candidates.push({
        id: `${prefix}${path || '$'}=${label}`,
        path,
        value: setAt(root, segments, list(count)),
      });
    if (minLength === 0) add('empty', 0);
    if (minLength <= 1 && maxLength >= 1) add('one', 1);
    const count = clamp(many, minLength, maxLength);
    if (count > 1) add('many', count);
    if (maxLength >= 1) visit(item, [...segments, ITEM], root, prefix);
  };

  visit(schemaAst, [], base, '');
  return { candidates, fields };
};

const truthy = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : value !== undefined && value !== null && value !== false && value !== '';

const coverageOf = (
  bind: Readonly<Record<string, SchemaBinding>>,
  fields: ReadonlyMap<string, Field>,
  cases: readonly DataCase[],
): SchemaCoverage => {
  const gaps: SchemaCoverage['gaps'][number][] = [];
  const branchGaps: SchemaCoverage['branchGaps'][number][] = [];
  const unboundLiterals: SchemaCoverage['unboundLiterals'][number][] = [];

  for (const [path, binding] of Object.entries(bind)) {
    const field = fields.get(path);
    if (!field) {
      throw new Error(
        `schemaCases: bound path '${path}' is not in the schema (known: ${[...fields.keys()].filter(Boolean).join(', ')}).`,
      );
    }
    const values = cases.flatMap(({ value }) => getAll(value, field.segments));

    if (typeof binding === 'string' || typeof binding['branch'] === 'string') {
      const name =
        typeof binding === 'string' ? binding : (binding['branch'] as string);
      const when =
        (typeof binding === 'string'
          ? undefined
          : (binding as { when?: (value: unknown) => boolean }).when) ?? truthy;
      const sides = new Set(values.map((value) => when(value)));
      for (const side of [true, false]) {
        if (!sides.has(side)) branchGaps.push({ path, branch: name, side });
      }
      continue;
    }

    const points = Object.values(
      binding as Readonly<Record<string, AnyAxisPoint>>,
    );
    const reached = new Set(values.map(String));
    for (const { axis, point } of points) {
      if (!reached.has(point)) gaps.push({ path, axis, point });
    }
    const known = new Set(points.map(({ point }) => point));
    const axis = points[0]?.axis ?? path;
    for (const literal of field.literals) {
      if (!known.has(String(literal))) {
        unboundLiterals.push({ path, axis, literal: String(literal) });
      }
    }
  }

  return { gaps, branchGaps, unboundLiterals };
};

const domainOf = <T>(
  path: string,
  field: Field,
  spec: ContinuousSpec,
  seed: number,
  isValid: (value: unknown) => boolean,
): ContinuousDomain<T> => {
  const [node] = field.others;
  if (
    !node ||
    field.others.length !== 1 ||
    (node._tag !== 'String' && node._tag !== 'Number')
  ) {
    throw new Error(
      `schemaCases: '${path}' is not a string or a number, so it has no continuous domain.`,
    );
  }
  const constraint = constraintOf(node);
  const unit = node._tag === 'String' ? 'len' : 'value';

  // The bisection walks integers, so number bounds are rounded inwards.
  const declaredMin =
    unit === 'len'
      ? (constraint.minLength ?? 0)
      : constraint.minimum === undefined
        ? undefined
        : constraint.exclusiveMinimum
          ? Math.floor(constraint.minimum) + 1
          : Math.ceil(constraint.minimum);
  const declaredMax =
    unit === 'len'
      ? constraint.maxLength
      : constraint.maximum === undefined
        ? undefined
        : constraint.exclusiveMaximum
          ? Math.ceil(constraint.maximum) - 1
          : Math.floor(constraint.maximum);

  const min =
    declaredMin === undefined
      ? spec.min
      : Math.max(declaredMin, spec.min ?? declaredMin);
  const max =
    declaredMax === undefined
      ? spec.max
      : Math.min(declaredMax, spec.max ?? declaredMax);
  if (min === undefined || max === undefined || min > max) {
    throw new Error(
      `schemaCases: '${path}' has no finite domain (min ${min}, max ${max}). Declare the bound on the schema, or pass it in 'continuous'.`,
    );
  }

  const text =
    unit === 'len'
      ? textOf(seedFor(seed, path), max, spec.text ?? 'words')
      : '';
  const fieldAt = (n: number): string | number => {
    if (unit === 'value') return n;
    const slice = text.slice(0, n);
    return slice.endsWith(' ') ? `${slice.slice(0, -1)}a` : slice;
  };

  return {
    path,
    unit,
    min,
    max,
    fieldAt,
    valueAt: (n) => {
      const value = setAt(field.root, field.segments, fieldAt(n));
      if (!isValid(value)) {
        throw new Error(
          `schemaCases: '${path}' at ${unit}=${n} is refused by the schema (a pattern or a cross-field check).`,
        );
      }
      return value as T;
    },
  };
};

const effectSchema = <T>(
  schema: CaseSchema<T>,
  caller: string,
): Schema.Schema<T> => {
  if (Schema.isSchema(schema)) return schema as Schema.Schema<T>;
  const vendor = (schema as { '~standard'?: { vendor?: string } })['~standard']
    ?.vendor;
  throw new Error(
    `${caller}: this schema comes from '${vendor ?? 'unknown'}', not from Effect Schema. A Standard Schema only validates; there is no structure to derive cases from.`,
  );
};

/** Enumerates the discrete data cases of a schema, and reports what they miss. */
export function schemaCases<T>(
  input: CaseSchema<T>,
  options: SchemaCasesOptions = {},
): SchemaCases<T> {
  const schema = effectSchema(input, 'schemaCases');
  const seed = options.seed ?? 1;
  const ast = SchemaAST.toType(schema.ast);
  const isValid = Schema.is(schema);

  let base = baseOf(ast, [], seed);
  // A refinement across fields can refuse a field-by-field base.
  if (!isValid(base)) base = sample(schema.ast, seed);

  const { candidates, fields } = enumerate(ast, base, seed, options.many ?? 3);

  const cases: DataCase<T>[] = [];
  const skipped: { id: string; path: string }[] = [];
  const seen = new Map<string, number>();
  for (const { id, path, value } of candidates) {
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    const unique = count ? `${id}~${count}` : id;
    if (isValid(value)) cases.push({ id: unique, path, value: value as T });
    else skipped.push({ id: unique, path });
  }

  const continuous: Readonly<Record<string, ContinuousSpec>> = Array.isArray(
    options.continuous,
  )
    ? Object.fromEntries(options.continuous.map((path) => [path, {}]))
    : ((options.continuous ?? {}) as Record<string, ContinuousSpec>);
  const domains = Object.fromEntries(
    Object.entries(continuous).map(([path, spec]) => {
      const field = fields.get(path);
      if (!field) {
        throw new Error(
          `schemaCases: continuous path '${path}' is not in the schema.`,
        );
      }
      return [path, domainOf<T>(path, field, spec, seed, isValid)];
    }),
  );

  return {
    cases,
    skipped,
    coverage: coverageOf(options.bind ?? {}, fields, cases),
    domains,
  };
}

/** The record `contentCases` takes: case id → value. */
export const toContentCases = <T>(
  cases: readonly DataCase<T>[],
): Readonly<Record<string, T>> =>
  Object.fromEntries(cases.map(({ id, value }) => [id, value]));

export interface ThresholdOptions {
  readonly grid?: readonly number[];
  readonly gridSize?: number;
  readonly precision?: number;
}

/**
 * Both sides of every layout threshold of a continuous field, as data cases.
 *
 * `measure` renders the data and returns its layout signature.
 */
export async function thresholdCases<T>(
  domain: ContinuousDomain<T>,
  measure: (value: T, n: number) => LayoutSignature | Promise<LayoutSignature>,
  options: ThresholdOptions = {},
): Promise<{
  readonly cases: readonly DataCase<T>[];
  readonly search: TransitionSearch;
}> {
  const { min, max, path, unit } = domain;
  const size = options.gridSize ?? 8;
  // Numbers also tip on digit counts, which a uniform grid walks past.
  const grid =
    options.grid ??
    (unit === 'value'
      ? [
          ...new Set([
            ...magnitudeGrid(min, max),
            ...Array.from({ length: size + 1 }, (_, index) =>
              Math.round(min + ((max - min) * index) / size),
            ),
          ]),
        ].sort((left, right) => left - right)
      : undefined);
  const search = await findTransitions((n) => measure(domain.valueAt(n), n), {
    axis: `${path}@${unit}`,
    min,
    max,
    gridSize: size,
    ...(grid ? { grid } : {}),
    ...(options.precision ? { precision: options.precision } : {}),
  });
  const points = [
    ...new Set(search.transitions.flatMap(({ before, at }) => [before, at])),
  ];
  return {
    search,
    cases: points.map((n) => ({
      id: `${path}@${unit}=${n}`,
      path,
      value: domain.valueAt(n),
    })),
  };
}

export interface SampleOptions {
  readonly samples?: number;
  readonly seed?: number;
}

/**
 * Seeded random values, for invariants (no overflow, no overlap) only. The same
 * seed gives the same values; they claim no coverage.
 */
export function sampleCases<T>(
  input: CaseSchema<T>,
  options: SampleOptions = {},
): readonly DataCase<T>[] {
  const { samples = 20, seed = 1 } = options;
  const schema = effectSchema(input, 'sampleCases');
  const arbitrary = Schema.toArbitrary(schema)(FastCheck);
  return FastCheck.sample(arbitrary, { seed, numRuns: samples }).map(
    (value, index) => ({
      id: `sample=${index}`,
      path: '',
      value: value as T,
    }),
  );
}
