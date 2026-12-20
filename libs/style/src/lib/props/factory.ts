/**
 * What the generated table is made of.
 *
 * Two shapes, and no third: a closed keyword set is a namespace object, a
 * typed value is a callable. A typo is `Property 'inlineFlexx' does not exist`,
 * never a CSS rule the browser drops on the floor.
 *
 * No signature here takes `string`. That is not a convention to remember, it is
 * what `props.spec.ts` measures generically over every export of the generated
 * file — the only form of the check that survives a regeneration.
 */
import type {
  AngleValue,
  ColorProvenance,
  ColorValue,
  CssStringValue,
  IdentValue,
  IntegerValue,
  LengthPercentageValue,
  LengthValue,
  NumberValue,
  PercentValue,
  TimeValue,
  UrlValue,
} from '../tokens/units.ts';

export interface Declaration<Property extends string = string> {
  readonly property: Property;
  readonly value: string;
  /** Carried over from `unsafeLength`: the debt travels with the declaration. */
  readonly unproven: string;
  /**
   * Set when the value came from a palette token.
   *
   * It rides on the declaration rather than being looked up later from the CSS
   * text, because by then the only thing left is `#8a5a00` — and two tokens
   * are allowed to hold the same hexadecimal string. A reverse lookup would
   * have to pick one of them, and would be right half the time.
   */
  readonly provenance?: ColorProvenance;
}

export type TerminalName =
  | 'length'
  | 'percentage'
  | 'lengthPercentage'
  | 'number'
  | 'integer'
  | 'angle'
  | 'time'
  | 'color'
  | 'ident'
  | 'string'
  | 'url';

export interface TerminalValues {
  readonly length: LengthValue;
  readonly percentage: PercentValue;
  readonly lengthPercentage: LengthPercentageValue;
  readonly number: NumberValue;
  readonly integer: IntegerValue;
  readonly angle: AngleValue;
  readonly time: TimeValue;
  readonly color: ColorValue;
  readonly ident: IdentValue;
  readonly string: CssStringValue;
  readonly url: UrlValue;
}

/** `min-content` reads as `minContent`; the CSS keyword itself is never retyped. */
export type Camel<Name extends string> =
  Name extends `${infer Head}-${infer Tail}`
    ? `${Head}${Capitalize<Camel<Tail>>}`
    : Name;

export type KeywordMembers<
  Keywords extends string,
  Property extends string = string,
> = {
  readonly [Keyword in Keywords as Camel<Keyword>]: Declaration<Property>;
};

export type ValueProp<
  Terminals extends TerminalName,
  Keywords extends string,
  Property extends string = string,
> = ((value: TerminalValues[Terminals]) => Declaration<Property>) &
  KeywordMembers<Keywords, Property>;

const camel = (name: string): string =>
  name.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());

export const declaration = <const Property extends string>(
  property: Property,
  value: string,
): Declaration<Property> => ({
  property,
  value,
  unproven: '',
});

const members = (
  property: string,
  keywords: readonly string[],
): Record<string, Declaration> =>
  Object.fromEntries(
    keywords.map((keyword) => [camel(keyword), declaration(property, keyword)]),
  );

export function keywordProp<
  const Property extends string,
  const Keywords extends readonly string[],
>(
  property: Property,
  keywords: Keywords,
): KeywordMembers<Keywords[number], Property> {
  return members(property, keywords) as KeywordMembers<
    Keywords[number],
    Property
  >;
}

export function valueProp<
  const Property extends string,
  const Terminals extends readonly TerminalName[],
  const Keywords extends readonly string[],
>(
  property: Property,
  _terminals: Terminals,
  keywords: Keywords,
): ValueProp<Terminals[number], Keywords[number], Property> {
  const set = (value: {
    readonly css: string;
    readonly unproven: string;
    readonly provenance?: ColorProvenance;
  }) => ({
    property,
    value: value.css,
    unproven: value.unproven,
    ...(value.provenance ? { provenance: value.provenance } : {}),
  });
  return Object.assign(
    set,
    members(property, keywords),
  ) as unknown as ValueProp<Terminals[number], Keywords[number], Property>;
}

declare const PROPERTY_NAME: unique symbol;

/**
 * A property *name*, for the places that name a property instead of setting it.
 *
 * The brand is **required**, not optional: an optional phantom on a string base
 * brands nothing, and `global.inherit('whatever')` would compile.
 */
export type PropertyToken<Name extends string = string> = Name & {
  readonly [PROPERTY_NAME]: true;
};

export const propertyName = <const Name extends string>(
  name: Name,
): PropertyToken<Name> => name as PropertyToken<Name>;

/**
 * The CSS-wide keywords, as tokens applied to a named property.
 *
 * `global.inherit(prop.color)` and never `color('inherit')`: a helper that
 * accepted the literal would be a helper that accepts a string, and the
 * conformance spec would be right to fail it.
 */
const globalValue = (keyword: string) => (property: PropertyToken) =>
  declaration(property, keyword);

export const global = {
  inherit: globalValue('inherit'),
  initial: globalValue('initial'),
  unset: globalValue('unset'),
  revert: globalValue('revert'),
  revertLayer: globalValue('revert-layer'),
} as const;
