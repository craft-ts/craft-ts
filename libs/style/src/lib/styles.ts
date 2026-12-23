/**
 * `craftStyles`: a sheet whose **variant contract** is inferred, not declared,
 * and whose CSS is atomic and deduplicated.
 *
 * Two properties make the rest of the system possible:
 *
 * - Only the breakpoints **actually used** enter the contract. An axis that
 *   defines six points but which a component crosses at one does not produce
 *   six scenarios; it produces two (`base` and that one).
 * - A declaration under a condition is one **atomic class**, shared by every
 *   sheet that writes it. Output then grows with the vocabulary, not with the
 *   number of components — which is what keeps the emitted stylesheet flat as
 *   the app grows.
 *
 * Conjunction is nesting and nothing else — `when(a, [when(b, […])])`. A second
 * spelling would mean two identical components could produce two different
 * contracts.
 */
import type {
  MergeStyleChannels,
  StyleChannels,
  StyleChannelsCarrier,
} from './channels.ts';
import {
  isLayoutShifting,
  isPaintProperty,
  type AnyAxisPoint,
  type AxisPoint,
  type IsPaintOnly,
  type PaintProperty,
  type WritesSyntaxOf,
} from './axes/index.ts';
import type { VarWrite } from './css-vars.ts';
import type { ColorProvenance } from './tokens/units.ts';
import type { Declaration } from './props/factory.ts';
import type {
  Obligation,
  ObligationEntry,
  ObligationSpec,
} from './obligations.ts';

declare const VARIANTS: unique symbol;

export interface Conditional<
  Point extends AnyAxisPoint,
  Items extends readonly unknown[],
> {
  readonly kind: 'when';
  readonly at: Point;
  readonly items: Items;
}

/**
 * The pseudo-elements a sheet may style, and nothing else.
 *
 * A closed list rather than a selector fragment: `::before` written by hand is
 * a string no tool downstream can read, and a typo (`::befor`) is a rule the
 * browser drops without a word.
 */
export type PseudoElementName =
  | 'before'
  | 'after'
  | 'placeholder'
  | 'marker'
  | 'selection'
  | 'backdrop';

/**
 * Declarations applied to a pseudo-element of the element carrying the class.
 *
 * Built by `pseudo.before([...])` and its siblings. It nests like `when`, and
 * `when` nests inside it: `pseudo.before([when(tone.danger, [...])])` and
 * `when(tone.danger, [pseudo.before([...])])` emit the same rule — the
 * pseudo-element always lands last in the selector, where CSS requires it.
 */
export interface PseudoBlock<
  Name extends PseudoElementName,
  Items extends readonly unknown[],
> {
  readonly kind: 'pseudo';
  readonly element: Name;
  readonly items: Items;
}

export type SheetItem =
  | Declaration
  | readonly Declaration[]
  | ObligationEntry
  | Conditional<AnyAxisPoint, readonly any[]>
  | PseudoBlock<PseudoElementName, readonly any[]>;

/**
 * What an axis is allowed to contain.
 *
 * An unconstrained axis takes anything a sheet takes. An axis declared with
 * `writes: onlyVarsOfKind(kind.color)` takes **only** writes of that kind —
 * no properties, and no nesting, because an axis that may only repaint has
 * nothing to conjoin with. That constraint is what makes such an axis provably
 * orthogonal to the axes that move boxes, without analysing any CSS.
 */
export type AllowedItems<Point, Items = unknown> = [
  WritesSyntaxOf<Point>,
] extends [never]
  ? IsPaintOnly<Point> extends true
    ? PaintOnlyItems<Items>
    : readonly SheetItem[]
  : readonly VarWrite<WritesSyntaxOf<Point>>[];

/** The properties an item writes, however deep it nests them. */
type PropertiesIn<Item> =
  Item extends Declaration<infer Property>
    ? Property
    : Item extends Conditional<AnyAxisPoint, infer Inner>
      ? PropertiesIn<Inner[number]>
      : Item extends PseudoBlock<PseudoElementName, infer Inner>
        ? PropertiesIn<Inner[number]>
        : Item extends readonly (infer Child)[]
          ? PropertiesIn<Child>
          : never;

type LayoutPropertiesIn<Items> = Exclude<PropertiesIn<Items>, PaintProperty>;

/**
 * A state that must not move the page (`asyncPhase`) accepts the properties
 * that paint. Anything else is named in the error, with the way out.
 */
type PaintOnlyItems<Items> = [LayoutPropertiesIn<Items>] extends [never]
  ? readonly SheetItem[]
  : {
      readonly [Property in LayoutPropertiesIn<Items> as `ERROR_this_state_must_not_move_the_layout_but_it_sets_${Property}`]: 'A state that flips while a request is in flight may only paint (opacity, colour, background, transform, filter, outline, shadow, cursor, visibility). Reserve room with an asyncSlot instead, or accept the shift explicitly with shiftsLayout(reason, ...).';
    };

/** Applies declarations under a condition. Nestable, and nothing else. */
export function when<
  const Point extends AnyAxisPoint,
  const Items extends readonly SheetItem[],
>(
  at: Point,
  // The constraint is intersected on the parameter rather than placed on the
  // type parameter: as a constraint it is resolved while `Point` is still being
  // inferred, so `AllowedItems<Point>` falls back to the unconstrained branch
  // and checks nothing. On the parameter it is checked once `Point` is known.
  items: Items & AllowedItems<Point, Items>,
): Conditional<Point, Items> {
  assertLive(at, items as readonly SheetItem[]);
  assertPaintOnly(at, items as readonly SheetItem[]);
  return { kind: 'when', at, items };
}

/**
 * An intersection that no viewport can satisfy is a rule that will never apply.
 *
 * `when(above(bp.lg), [when(below(bp.sm), […])])` asks for "at least lg and
 * under sm" — dead CSS that no test will ever catch, because there is nothing
 * to see. It throws at sheet registration, which under the build plugin is a
 * build failure: the plugin imports every `*.style.ts` in Node before emitting.
 *
 * The check is a runtime one rather than a type-level one because comparing two
 * breakpoint positions in the type system needs their order as literals, and
 * `defineBreakpoints` cannot hand those back — object key order is not a tuple.
 */
function assertLive(at: AnyAxisPoint, items: readonly SheetItem[]): void {
  if (at.order === undefined) return;
  for (const item of items) {
    if (!isConditional(item)) continue;
    const inner = item.at;
    if (inner.axis !== at.axis || inner.order === undefined) continue;
    const outerFloor = at.bound === 'above';
    const innerCeiling = inner.bound === 'below';
    if (outerFloor && innerCeiling && inner.order <= at.order) {
      throw new Error(
        `craftStyles: '${at.axis}' is asked for at least '${at.point}' and below '${inner.point}' at once, which no viewport satisfies. The rule inside would never apply; drop it, or widen one of the two bounds.`,
      );
    }
  }
}

/**
 * The runtime twin of {@link PaintOnlyItems}: a sheet that got past the types
 * (a cast, plain JavaScript) still cannot ship a layout change under a state
 * that flips during a request. It throws at registration, which under the build
 * plugin is a build failure.
 */
function assertPaintOnly(at: AnyAxisPoint, items: readonly unknown[]): void {
  if (!at.paintOnly) return;
  const visit = (item: unknown): void => {
    if (Array.isArray(item)) return item.forEach(visit);
    if (isConditional(item) || isPseudoBlock(item)) return visit(item.items);
    if (!isDeclaration(item) || isLayoutShifting(item)) return;
    if (isPaintProperty(item.property)) return;
    throw new Error(
      `craftStyles: '${at.axis}.${at.point}' sets '${item.property}', which changes the layout. A state that flips while a request is in flight may only paint (opacity, colour, background, transform, filter, outline, shadow, cursor, visibility). Reserve room with an asyncSlot, or accept the shift explicitly with shiftsLayout(reason, ...).`,
    );
  };
  items.forEach(visit);
}

// ─── contract inference ─────────────────────────────────────────────────────

type PointsIn<Item> =
  Item extends Conditional<infer Point, infer Items>
    ? Point | PointsIn<Items[number]>
    : Item extends PseudoBlock<PseudoElementName, infer Items>
      ? PointsIn<Items[number]>
      : Item extends readonly (infer Child)[]
        ? PointsIn<Child>
        : never;

/** axis → the points **actually** used. Never all the points of the axis. */
export type VariantContract<Points extends AnyAxisPoint> = {
  readonly [Axis in Points['axis']]: Extract<
    Points,
    AxisPoint<Axis, string>
  >['point'];
};

type EntriesIn<Item, Kind extends string> =
  Item extends Conditional<AnyAxisPoint, infer Items>
    ? EntriesIn<Items[number], Kind>
    : Item extends readonly (infer Child)[]
      ? EntriesIn<Child, Kind>
      : Item extends {
            readonly kind: Kind;
            readonly spec: {
              readonly id: infer Id extends string;
              readonly explain: infer Explain extends string;
            };
          }
        ? Obligation<Id, Explain>
        : never;

/**
 * The channels a class declares on its own element. Keep demands and providers
 * separate here: a provider on this element can answer descendants, not a
 * demand the same element makes on its ancestors. Written against the
 * structural restatement in `channels.ts`, so a class carries it without this
 * package importing the core.
 */
export type ChannelsOfSheet<Item> = MergeStyleChannels<{
  readonly accumulate: never;
  readonly obligations: EntriesIn<Item, 'requires'>;
  readonly discharges: EntriesIn<Item, 'provides'>;
  readonly violates: EntriesIn<Item, 'violates'>;
}>;

/**
 * A branded class. At runtime it is a string — the existing renderer sets it
 * as-is — but its type carries the variants it produces and the channel it
 * opens. What typing cannot prevent (writing `class: 'badge'` by hand) the
 * `no-raw-class` Oxlint rule forbids: partial tightness buys 0 % of the
 * guarantee, not 90 %.
 */
export type CraftClass<
  Points extends AnyAxisPoint = never,
  Channels extends StyleChannels = never,
> = string &
  StyleChannelsCarrier<Channels> & {
    readonly [VARIANTS]?: Points;
  };

/** A class's contract, readable from outside — what the matrix unfolds. */
export type VariantsOf<Class> = typeof VARIANTS extends keyof Class
  ? Class extends { readonly [VARIANTS]?: infer Points }
    ? [Points] extends [AnyAxisPoint]
      ? VariantContract<Points>
      : Record<never, never>
    : Record<never, never>
  : Record<never, never>;

export type StyleSheet = Readonly<Record<string, readonly SheetItem[]>>;

export type CraftStyles<Sheet extends StyleSheet> = {
  readonly [Key in keyof Sheet]: CraftClass<
    PointsIn<Sheet[Key][number]>,
    ChannelsOfSheet<Sheet[Key][number]>
  >;
};

// ─── the atomic registry ────────────────────────────────────────────────────
// A class is a string, so it cannot carry its own rules. The registry holds
// them instead — and it is also what the build plugin reads to emit the CSS
// and the JSON dump the dependency graph consumes.

export interface AtomicRule {
  readonly className: string;
  /** Outer to inner, in nesting order. */
  readonly conditions: readonly AnyAxisPoint[];
  readonly property: string;
  readonly value: string;
  readonly unproven: string;
  /** The palette token this value came from, when it came from one. */
  readonly provenance?: ColorProvenance;
  /**
   * Set when the rule styles a pseudo-element of the element rather than the
   * element itself. A reader that paints boxes — the contrast solver — must
   * not mistake a `::before` background for the element's own.
   */
  readonly pseudoElement?: PseudoElementName;
  /** Emitted outside the cascade layers. See `StyleSheetOptions.isolated`. */
  readonly isolated?: boolean;
}

export interface RegisteredClass {
  /** `badge-root` — stable, human-readable, and the key the matrix uses. */
  readonly key: string;
  /** The space-separated atomic classes actually set on the element. */
  readonly className: string;
  readonly rules: readonly AtomicRule[];
  readonly axes: Readonly<Record<string, readonly string[]>>;
  readonly unproven: readonly string[];
  readonly requires: readonly string[];
  readonly provides: readonly string[];
  readonly violates: readonly string[];
  /**
   * Axes the sheet declared and never used. Not an error — a budget is an
   * upper bound — but it is dead weight a reader takes for a real variation,
   * so the graph reports it in wave 4.
   */
  readonly unusedAxes: readonly string[];
}

const classes = new Map<string, RegisteredClass>();
const atoms = new Map<string, AtomicRule>();
const byClassName = new Map<string, string>();
const selfStateClassNames = new Map<string, ReadonlySet<string>>();

/** Attributes used by replay to activate transient interaction styles visually. */
export const CRAFT_REPLAY_STATE_ATTRIBUTES = {
  hover: 'data-craft-replay-hover',
  focus: 'data-craft-replay-focus',
  focusVisible: 'data-craft-replay-focus-visible',
  active: 'data-craft-replay-active',
} as const;

export const registeredClasses = (): readonly RegisteredClass[] => [
  ...classes.values(),
];

/** Every distinct atomic rule in the build — the unit of deduplication. */
export const registeredAtoms = (): readonly AtomicRule[] => [...atoms.values()];

/**
 * Atomic classes whose CSS is conditioned on a state of the element itself.
 * The style registry is filled as style modules load, so the cached result is
 * invalidated whenever a new atom is registered.
 */
export function ɵcraftStyleClassesForSelfState(
  state: 'hover' | 'focus' | 'active',
): ReadonlySet<string> {
  const cached = selfStateClassNames.get(state);
  if (cached) return cached;
  const names = new Set<string>();
  for (const atom of atoms.values()) {
    if (
      atom.conditions.some(
        (point) =>
          point.driver.kind === 'selfState' && point.driver.state === state,
      )
    )
      names.add(atom.className);
  }
  selfStateClassNames.set(state, names);
  return names;
}

/** How a container's `asyncSlot` strategy seats the feedback it holds. */
export type AsyncSlotPlacement = 'over' | 'replace';

let slotAtoms: {
  size: number;
  byClass: ReadonlyMap<string, AsyncSlotPlacement>;
} = { size: -1, byClass: new Map() };

/**
 * What the `asyncSlot` an element wears says about its feedback: **`'over'`**
 * for `asyncSlot.overlay` (the data stays under the indicator), **`'replace'`**
 * for `stack`, `reserved` and `shift` (the indicator stands in for the data),
 * `undefined` when the class carries no slot. Read from the atoms the slot
 * wrote — the renderer needs no CSS, so it answers on the server too.
 */
export function ɵasyncSlotPlacementOfClass(
  className: string,
): AsyncSlotPlacement | undefined {
  if (slotAtoms.size !== atoms.size) {
    const byClass = new Map<string, AsyncSlotPlacement>();
    for (const atom of atoms.values()) {
      if (
        atom.property === '--craft-slot-position' &&
        atom.value === 'absolute'
      ) {
        byClass.set(atom.className, 'over');
      } else if (
        atom.property === '--craft-slot-display' &&
        !byClass.has(atom.className)
      ) {
        byClass.set(atom.className, 'replace');
      }
    }
    slotAtoms = { size: atoms.size, byClass };
  }
  let placement: AsyncSlotPlacement | undefined;
  for (const token of className.split(' ')) {
    const found = slotAtoms.byClass.get(token);
    if (found === 'over') return 'over';
    if (found) placement = found;
  }
  return placement;
}

/** From the rendered class string back to the sheet key, for the matrix. */
export const classKeyOf = (className: string): string | undefined =>
  byClassName.get(className);

/** Test-only: the registry is module state, and a spec must be able to reset it. */
export const resetStyleRegistry = (): void => {
  classes.clear();
  atoms.clear();
  byClassName.clear();
  selfStateClassNames.clear();
};

// ─── atomic class names ─────────────────────────────────────────────────────

const hash = (input: string): string => {
  let value = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    value ^= input.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value.toString(36).padStart(6, '0').slice(-6);
};

const slugify = (text: string): string =>
  text
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);

/**
 * The name is readable **and** collision-proof: a slug so that the DOM says
 * what it applies, a hash of the full rule so two different rules cannot land
 * on the same name after slugging. Being a pure function of the rule is what
 * makes the name identical in the Node evaluation and in the browser — the
 * build and the runtime agree without sharing anything.
 */
const atomicName = (
  conditions: readonly AnyAxisPoint[],
  property: string,
  value: string,
  pseudoElement?: PseudoElementName,
  isolated = false,
): string => {
  const scope = scopeOf(conditions, pseudoElement);
  // An isolated atom is never shared with a layered one: sharing would drag
  // an application's class out of its layer and over its own variants.
  // The point's name is not its condition: two sheets may each call a
  // breakpoint `wide` at different widths, and `below(bp.wide)` keeps the name
  // of `bp.wide`. Hashing the selector or query it opens keeps them apart.
  const opens = conditions.map((point) => point.open).join('|');
  const identity = `${isolated ? 'isolated|' : ''}${scope}[${opens}]{${property}:${value}}`;
  return `${isolated ? 'i-' : ''}${slugify(`${scope}-${property}-${value}`)}-${hash(identity)}`;
};

/**
 * What makes two rules of one class compete for the same slot: the conditions
 * they sit under, and the pseudo-element they style. `::before` and the
 * element itself never compete.
 */
const scopeOf = (
  conditions: readonly AnyAxisPoint[],
  pseudoElement?: PseudoElementName,
): string => {
  const scope = conditions
    .map((point) => `${point.axis}:${point.point}`)
    .join('|');
  return pseudoElement ? `${scope}::${pseudoElement}` : scope;
};

// ─── sheet walking ──────────────────────────────────────────────────────────

interface Walked {
  readonly isolated: boolean;
  readonly rules: AtomicRule[];
  readonly axes: Map<string, Set<string>>;
  readonly unproven: string[];
  readonly requires: string[];
  readonly provides: string[];
  readonly violates: string[];
}

export const isDeclaration = (item: unknown): item is Declaration =>
  typeof item === 'object' &&
  item !== null &&
  typeof (item as Declaration).property === 'string' &&
  typeof (item as Declaration).value === 'string';

export const isConditional = (
  item: unknown,
): item is Conditional<AnyAxisPoint, readonly SheetItem[]> =>
  typeof item === 'object' &&
  item !== null &&
  (item as { kind?: unknown }).kind === 'when';

export const isPseudoBlock = (
  item: unknown,
): item is PseudoBlock<PseudoElementName, readonly SheetItem[]> =>
  typeof item === 'object' &&
  item !== null &&
  (item as { kind?: unknown }).kind === 'pseudo';

export const isObligation = (
  item: unknown,
): item is { readonly kind: string; readonly spec: ObligationSpec<string> } =>
  typeof item === 'object' &&
  item !== null &&
  typeof (item as { spec?: unknown }).spec === 'object';

function addRule(
  walked: Walked,
  conditions: readonly AnyAxisPoint[],
  declaration: Declaration,
  pseudoElement?: PseudoElementName,
): void {
  const className = atomicName(
    conditions,
    declaration.property,
    declaration.value,
    pseudoElement,
    walked.isolated,
  );
  const rule: AtomicRule = {
    className,
    conditions,
    property: declaration.property,
    value: declaration.value,
    unproven: declaration.unproven,
    ...(declaration.provenance ? { provenance: declaration.provenance } : {}),
    ...(pseudoElement ? { pseudoElement } : {}),
    ...(walked.isolated ? { isolated: true } : {}),
  };
  // Deduplication happens here, not in the emitter: two sheets writing
  // `padding: 1rem` under the same condition converge on the same atom.
  if (!atoms.has(className)) {
    atoms.set(className, rule);
    selfStateClassNames.clear();
  }
  walked.rules.push(rule);
  if (declaration.unproven) walked.unproven.push(declaration.unproven);
}

function walk(
  items: readonly SheetItem[],
  conditions: readonly AnyAxisPoint[],
  walked: Walked,
  pseudoElement?: PseudoElementName,
): void {
  for (const item of items) {
    if (Array.isArray(item)) {
      walk(item as readonly SheetItem[], conditions, walked, pseudoElement);
      continue;
    }
    if (isConditional(item)) {
      const points = walked.axes.get(item.at.axis) ?? new Set<string>();
      points.add(item.at.point);
      walked.axes.set(item.at.axis, points);
      walk(item.items, [...conditions, item.at], walked, pseudoElement);
      continue;
    }
    if (isPseudoBlock(item)) {
      if (pseudoElement) {
        throw new Error(
          `craftStyles: '::${item.element}' is nested inside '::${pseudoElement}'. A pseudo-element has no pseudo-elements of its own; move the block up a level.`,
        );
      }
      walk(item.items, conditions, walked, item.element);
      continue;
    }
    if (isDeclaration(item)) {
      addRule(walked, conditions, item, pseudoElement);
      continue;
    }
    if (isObligation(item)) {
      if (pseudoElement) {
        throw new Error(
          `craftStyles: an obligation sits inside '::${pseudoElement}'. Obligations are about the element's context — a scroll port, a container — and a pseudo-element has none of its own; declare it on the element.`,
        );
      }
      const entry = item as {
        readonly kind: string;
        readonly spec: ObligationSpec<string>;
      };
      if (entry.kind === 'requires') walked.requires.push(entry.spec.id);
      if (entry.kind === 'violates') walked.violates.push(entry.spec.id);
      if (entry.kind === 'provides') walked.provides.push(entry.spec.id);
      if (entry.kind === 'provides' || entry.kind === 'violates') {
        // The claim and its CSS effect are inseparable: providing a scroll
        // port without laying down the overflow, or declaring a clip that
        // never clips, would be a lie the type system could not catch.
        for (const declaration of entry.spec.effect) {
          addRule(walked, conditions, declaration);
        }
      }
    }
  }
}

/**
 * A budget of axes, declared by the sheet that spends it.
 *
 * Without it a component can multiply the matrix of every page that composes
 * it, and nobody decided that: an axis added deep in a leaf shows up as a
 * doubled capture bill three levels up. Declaring the axes makes the cost a
 * choice rather than a consequence.
 *
 * The plan puts the budget on the component declaration. It lives on the
 * sheet here for the same reason the matrix takes sheets rather than
 * components: a component's classes are only knowable by rendering it, and a
 * budget that silently missed a child's sheet would read as a guarantee while
 * being none.
 */
export type AxisSet = Readonly<Record<string, AnyAxisPoint>>;

/**
 * Distributes over the union of declared sets on purpose.
 *
 * `Budget[number]` is a union, and `keyof` a union is the keys the members
 * share — none, for two different axes. Read without distributing, a budget of
 * two axes therefore declares nothing at all, and every sheet using it reports
 * every axis as out of budget. The naked parameter is what makes it distribute.
 */
type AxesOfSet<Set> = Set extends AxisSet ? Set[keyof Set]['axis'] : never;

export type DeclaredAxes<Budget extends readonly AxisSet[]> = AxesOfSet<
  Budget[number]
>;

/** The axes a sheet actually varies on, read off its declaration. */
export type PointsUsedIn<Sheet extends StyleSheet> = PointsIn<
  Sheet[keyof Sheet][number]
>['axis'];

export type WithinBudget<
  Sheet extends StyleSheet,
  Budget extends readonly AxisSet[],
> = [Budget] extends [never]
  ? // No budget declared: the sheet is unbudgeted, and nothing is checked.
    // `axes: []` is not the same thing — that declares a budget of nothing,
    // and any axis the sheet uses is then out of it.
    unknown
  : [Exclude<PointsUsedIn<Sheet>, DeclaredAxes<Budget>>] extends [never]
    ? unknown
    : {
        readonly [Axis in Exclude<
          PointsUsedIn<Sheet>,
          DeclaredAxes<Budget>
        > as `ERROR_axis_${Axis}_is_not_in_this_sheet_s_budget`]: 'Add it to the axes option, or stop varying on it. Every axis a sheet uses multiplies the visual matrix of every page that composes it.';
      };

export interface StyleSheetOptions<Budget extends readonly AxisSet[]> {
  /** The axes this sheet is allowed to vary on. */
  readonly axes?: Budget;
  /**
   * Emits the sheet **outside** the cascade layers, after them.
   *
   * For chrome a library mounts into applications it does not know — the AI
   * overlay of `@craft-ts/component`. Layered styles lose to any unlayered
   * stylesheet, so a host's `button { color: inherit }` would repaint the
   * overlay's buttons; unlayered, the overlay's classes win over the host's
   * element selectors by specificity, as its scoped CSS always did.
   *
   * Not for application sheets: an application owns its cascade, and its
   * classes belong in `craft.components`.
   */
  readonly isolated?: boolean;
}

export function craftStyles<
  const Sheet extends StyleSheet,
  const Budget extends readonly AxisSet[] = never,
>(
  prefix: string,
  sheet: Sheet,
  // The budget check rides on the **third** parameter, not the second: on the
  // sheet it would be evaluated while `Budget` is still being inferred from
  // `options`, and would check nothing. Same inference-order trap as the axis
  // write constraint, and the same fix — check where both are known.
  options: StyleSheetOptions<Budget> &
    WithinBudget<Sheet, Budget> = {} as never,
): CraftStyles<Sheet> {
  const budget = options.axes
    ? new Set(
        options.axes.flatMap((set) =>
          Object.values(set).map((point) => point.axis),
        ),
      )
    : undefined;
  const entries = Object.entries(sheet).map(([key, items]) => {
    const classKey = `${prefix}-${key}`;
    if (classes.has(classKey)) {
      throw new Error(
        `craftStyles: class '${classKey}' is already declared. Two sheets share the prefix '${prefix}'.`,
      );
    }
    const walked: Walked = {
      isolated: options.isolated === true,
      rules: [],
      axes: new Map(),
      unproven: [],
      requires: [],
      provides: [],
      violates: [],
    };
    walk(items, [], walked);

    // Within one class, a later declaration replaces an earlier one for the
    // same property under the same conditions. Keeping both would leave the
    // winner to stylesheet order — which is alphabetical here, so `font(text.xs)`
    // followed by `lineHeight(num(1))` would silently resolve the wrong way.
    // Cascade order inside a sheet must be the order that was written.
    const kept = new Map<string, AtomicRule>();
    for (const rule of walked.rules) {
      kept.set(
        `${scopeOf(rule.conditions, rule.pseudoElement)}|${rule.property}`,
        rule,
      );
    }
    const rules = [...kept.values()];
    if (budget) {
      for (const axis of walked.axes.keys()) {
        if (!budget.has(axis)) {
          throw new Error(
            `craftStyles: '${classKey}' varies on the axis '${axis}', which is not in its budget. Every axis a sheet uses multiplies the visual matrix of every page that composes it, so the cost has to be a decision: add '${axis}' to the axes option, or stop varying on it.`,
          );
        }
      }
    }

    const className = rules.map((rule) => rule.className).join(' ');
    classes.set(classKey, {
      key: classKey,
      className,
      rules,
      axes: Object.fromEntries(
        [...walked.axes].map(([axis, points]) => [axis, [...points].sort()]),
      ),
      unproven: walked.unproven,
      requires: walked.requires,
      provides: walked.provides,
      violates: walked.violates,
      unusedAxes: budget
        ? [...budget].filter((axis) => !walked.axes.has(axis)).sort()
        : [],
    });
    byClassName.set(className, classKey);
    return [key, className] as const;
  });

  return Object.fromEntries(entries) as CraftStyles<Sheet>;
}

// ─── scenario matrix ────────────────────────────────────────────────────────

export interface VisualScenario {
  /** `base|dark|md` — sorted, stable, and the name of the baseline. */
  readonly id: string;
  readonly axes: Readonly<Record<string, string>>;
}

/**
 * The **full** cartesian product. No clever reduction here: a coverage that
 * claims to be complete without being complete is worse than no coverage. The
 * one reduction already banked happens upstream — only the points actually
 * used are in the contract.
 *
 * `base` is implicit on every axis, hence the extra value: two axes with one
 * point each make four scenarios, not one.
 */
export function scenarios(...keys: readonly string[]): VisualScenario[] {
  const axes = new Map<string, Set<string>>();
  for (const key of keys) {
    const registered = classes.get(key) ?? classes.get(classKeyOf(key) ?? '');
    if (!registered) continue;
    for (const [axis, points] of Object.entries(registered.axes)) {
      const known = axes.get(axis) ?? new Set<string>();
      points.forEach((point) => known.add(point));
      axes.set(axis, known);
    }
  }

  const ordered = [...axes].sort(([left], [right]) =>
    left.localeCompare(right),
  );
  let combinations: Record<string, string>[] = [{}];
  for (const [axis, points] of ordered) {
    const values = ['base', ...[...points].sort()];
    combinations = combinations.flatMap((combination) =>
      values.map((value) => ({ ...combination, [axis]: value })),
    );
  }

  return combinations.map((combination) => ({
    id: ordered.map(([axis]) => combination[axis]).join('|') || 'base',
    axes: combination,
  }));
}

// ─── context errors ────────────────────────────────────────────────────────────────

/**
 * The error message **is** the API here.
 *
 * It has to say *where* to declare, why not elsewhere, and name the requester.
 * Verbose for a human who already knows the answer; exactly right for an agent
 * that would otherwise drop an `overflow` on the nearest parent — which is to
 * say, write the next bug.
 *
 * The message is the **key** rather than the value, unlike the `ERROR_…`
 * markers elsewhere in the repo. That is what makes it come out at the head of
 * `Property '…' is missing` instead of being buried under the printed node type.
 */
export type ContextError<Message extends string> = {
  readonly [Key in Message]: never;
};
