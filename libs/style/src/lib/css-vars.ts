/**
 * CSS custom properties, typed by the `@property` grammar.
 *
 * Static → a class at build time. Dynamic → a typed custom property. No class
 * is ever computed at runtime: a value that depends on a signal goes through
 * `assign(v.x, …)`, never through a concatenated class string. That split is
 * what keeps the visual matrix finite — a variable is not an axis.
 */
import type { VAR_VALUE } from './assign.ts';
import type { AnyKind, CssVarRole, CssVarSpec, ValueOf } from './kinds.ts';
import type { ColorProvenance } from './tokens/units.ts';

export interface CssVarDeclaration {
  readonly name: `--${string}`;
  readonly syntax: string;
  readonly inherits: boolean;
  readonly initialValue: string;
  readonly role: CssVarRole;
  /**
   * Where the initial value came from, when it came from a palette token.
   *
   * The static solver reads a variable nobody wrote as its registered initial
   * value; without this, that branch of a report loses the token name exactly
   * where it is most useful — a variable falling back to its initial is
   * usually the case somebody did not think about.
   */
  readonly initialProvenance?: ColorProvenance;
}

declare const VAR_SYNTAX: unique symbol;
export declare const VAR_WRITE: unique symbol;

/**
 * A declaration that writes a custom property, carrying the kind it writes.
 *
 * The syntax rides on the type so that an axis constrained to `<color>` can be
 * checked at the call site of `when`, instead of by reading the emitted CSS
 * afterwards and hoping.
 */
export type VarWrite<Syntax extends string = string> = {
  readonly property: string;
  readonly value: string;
  readonly unproven: string;
  readonly provenance?: ColorProvenance;
  /**
   * **Required**, not optional. An optional marker brands nothing: a plain
   * declaration would satisfy `VarWrite<'<color>'>` structurally, and an axis
   * constrained to colours would accept `p(space(6))` while looking correct.
   * The same trap as an optional phantom on a primitive base, one level up.
   */
  readonly [VAR_WRITE]: Syntax;
};

/**
 * A variable token **carries its kind's brand**: the token of a `<color>`
 * variable is a `ColorValue`, so `color(v.ink)` needs no conversion and
 * `p(v.ink)` does not compile. It is not a generic bag of strings.
 */
export type CssVarToken<Value, Syntax extends string = string> = Value & {
  readonly declaration: CssVarDeclaration;
  /** Inference site for `assign`; nothing reads it at runtime. */
  readonly [VAR_VALUE]?: Value;
  /** Inference site for the axis write constraint. */
  readonly [VAR_SYNTAX]?: Syntax;
  /** The fallback is typed against the same kind: `.or(space(4))` will not compile. */
  or(fallback: Value): Value;
};

export type AnySpec = CssVarSpec<string, any>;

export type CssVarTokens<Specs extends Readonly<Record<string, AnySpec>>> = {
  readonly [Key in keyof Specs]: CssVarToken<
    Specs[Key]['initial'],
    Specs[Key]['syntax']
  >;
};

/**
 * Units a registered `initial-value` may not use.
 *
 * `@property` requires the initial value to be **computationally independent**:
 * it must not depend on the font size or the viewport. `initial-value: 1rem`
 * therefore makes the whole `@property` rule invalid, and the browser drops it
 * *silently* — the variable stops being registered, `var(--x)` resolves to
 * nothing, and the declaration that reads it computes to zero. Every test stays
 * green because nothing threw.
 *
 * Found the hard way on the design-system demo: the colours were registered and
 * the lengths were not, and the only symptom was buttons with no padding.
 */
const RELATIVE_UNIT =
  /\d\s*(r?em|ex|ch|cap|ic|r?lh|[sld]?v(w|h|i|b|min|max))\b/i;

const cssText = (value: unknown): string =>
  String((value as { readonly css?: unknown }).css ?? value);

const declared = new Map<string, CssVarDeclaration>();
/** The value only tells one declaration of a prefix from the next. */
const prefixes = new Map<string, object>();

/** For the dev server support only, see `dev-modules.ts`. */
export const ɵvarRegistries = (): readonly Map<string, unknown>[] => [
  declared,
  prefixes,
];

/** Every custom property declared so far — the emitter's `@property` input. */
export const registeredVars = (): readonly CssVarDeclaration[] => [
  ...declared.values(),
];

/** Test-only: the registry is module state, and a spec must be able to reset it. */
export const resetCssVarRegistry = (): void => {
  declared.clear();
  prefixes.clear();
};

/**
 * The name `--{prefix}-{key}` is **derived**, never retyped — which is what
 * makes a mismatch between the declared name and the read name impossible.
 *
 * Two sheets sharing a prefix is an error rather than a merge: silently
 * merging would let one component's `--card-bg` be redefined by another's,
 * which is exactly the class of bug this package exists to remove.
 */
export function cssVars<const Specs extends Readonly<Record<string, AnySpec>>>(
  prefix: string,
  specs: Specs,
): CssVarTokens<Specs> {
  if (prefixes.has(prefix)) {
    throw new Error(
      `cssVars: prefix '${prefix}' is already declared. Two sheets sharing a prefix would redefine each other's variables; pick a prefix per sheet.`,
    );
  }
  prefixes.set(prefix, {});
  const { tokens, declarations } = defineVarTokens(prefix, specs);
  for (const declaration of declarations) {
    declared.set(declaration.name, declaration);
  }
  return tokens;
}

/**
 * `cssVars` without the registry: the tokens and their `@property` blocks,
 * handed back instead of recorded.
 *
 * The global foundation needs typed variables that exist whether or not a
 * style module was evaluated — the emitter writes their `@property` blocks
 * itself, when the foundation is on. Registering them would make every dump
 * and every spec that resets the registry depend on import order.
 *
 * The other reader is an **adapter** for a host page that does not use
 * CraftTS: it declares the contract its views read with `cssVars`, and fills
 * it on `:root` (`craftGlobalStyles` + `set`) from the host's variables, read
 * through these tokens so CraftTS never registers a variable the host owns.
 * A view never reads them itself — it imports the contract. See the style
 * guide, "Variables owned by the host page".
 */
export function defineVarTokens<
  const Specs extends Readonly<Record<string, AnySpec>>,
>(
  prefix: string,
  specs: Specs,
): {
  readonly tokens: CssVarTokens<Specs>;
  readonly declarations: readonly CssVarDeclaration[];
} {
  const declarations: CssVarDeclaration[] = [];
  const tokens = Object.entries(specs).map(([key, spec]) => {
    const name = `--${prefix}-${key}` as `--${string}`;
    // `many` and `csv` take a list: space separated for `+`, comma for `#`.
    const initialValue = Array.isArray(spec.initial)
      ? spec.initial.map(cssText).join(spec.syntax.endsWith('#') ? ', ' : ' ')
      : cssText(spec.initial);
    if (spec.syntax.includes('length') && RELATIVE_UNIT.test(initialValue)) {
      throw new Error(
        `cssVars: '${name}' registers a <length> with the initial value '${initialValue}', which is not computationally independent. @property refuses relative units there, and the browser drops the whole registration without a word — the variable then resolves to nothing wherever it is read. Give the initial value an absolute unit (unit.px(...)) and keep the relative one for what writes the variable.`,
      );
    }
    if (initialValue.includes('var(')) {
      throw new Error(
        `cssVars: '${name}' registers the initial value '${initialValue}', which reads another variable. @property requires a computationally independent initial value and refuses var(). Give '${name}' the value itself (a palette token, unit.px(...)), and point it at the other variable in a sheet: set(${prefix}.${key}, other.variable).`,
      );
    }
    const initialProvenance = (
      spec.initial as { readonly provenance?: ColorProvenance }
    ).provenance;
    const declaration: CssVarDeclaration = {
      name,
      syntax: spec.syntax,
      inherits: spec.inherits,
      initialValue,
      role: spec.role,
      ...(initialProvenance ? { initialProvenance } : {}),
    };
    declarations.push(declaration);

    // The token inherits the initial value's shape — its brand, its role —
    // but **not** its provenance. `bg(theme.raised)` emits `var(--ds-raised)`,
    // and what that resolves to depends on which theme rule won; reporting the
    // initial token's name there would name a colour the element may not be
    // painted in. The declaration keeps `initialProvenance` for the one case
    // where the initial value really is what applies, and the static solver
    // decides which case it is.
    const { provenance: _initialProvenance, ...shape } =
      spec.initial as object as { provenance?: unknown };
    const token = {
      ...shape,
      css: `var(${name})`,
      declaration,
      or: (fallback: { readonly css: string }) => ({
        ...shape,
        css: `var(${name}, ${fallback.css})`,
      }),
    };
    return [key, token] as const;
  });

  return {
    tokens: Object.fromEntries(tokens) as unknown as CssVarTokens<Specs>,
    declarations,
  };
}

/** The `@property` block for one declaration, for the emitter. */
export const propertyRule = (declaration: CssVarDeclaration): string =>
  `@property ${declaration.name} { syntax: "${declaration.syntax}"; inherits: ${declaration.inherits}; initial-value: ${declaration.initialValue}; }`;

/**
 * Writes a variable **statically**, as part of a sheet.
 *
 * This is how an axis paints: `when(tone.danger, [set(v.bg, palette.accent.danger)])`
 * emits one atomic rule that assigns the custom property, and the base rule
 * that reads it never changes. The alternative — a class per tone per property —
 * multiplies the atoms by the number of tones for no gain.
 */
export function set<Value, Syntax extends string>(
  token: {
    readonly [VAR_VALUE]?: Value;
    readonly [VAR_SYNTAX]?: Syntax;
    readonly declaration: CssVarDeclaration;
  },
  value: Value & {
    readonly css: string;
    readonly unproven?: string;
    readonly provenance?: ColorProvenance;
  },
): VarWrite<Syntax> {
  // The marker is a declared symbol: nothing is written at runtime, and the
  // object stays an ordinary declaration the sheet walker already understands.
  return {
    property: token.declaration.name,
    value: value.css,
    unproven: value.unproven ?? '',
    ...(value.provenance ? { provenance: value.provenance } : {}),
  } as unknown as VarWrite<Syntax>;
}

export { assign } from './assign.ts';
export type { CssVarRole, ValueOf, AnyKind };
