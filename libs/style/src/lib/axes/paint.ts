/**
 * What a state that must not move the page may write.
 *
 * An axis such as `asyncPhase` flips while a request is in flight: whatever it
 * styles appears and disappears at the user's expense. A property that
 * **paints** (colour, opacity, a shadow) changes pixels and nothing else; one
 * that **lays out** (a size, a margin, a `display`) changes where everything
 * after it sits. The first kind is free, the second is a layout shift waiting
 * for a slow network — so `when(asyncPhase.loading, [...])` accepts only the
 * first, and the type says so where it is written.
 *
 * The list is closed on purpose: extend it here, with a reason, not at the
 * call site. `shiftsLayout(reason, ...)` is the explicit way out.
 */
import type { Declaration } from '../props/factory.ts';

/** The painting properties, by exact CSS name. */
export const PAINT_PROPERTIES = [
  'opacity',
  'color',
  'accent-color',
  'caret-color',
  'fill',
  'stroke',
  'stroke-opacity',
  'transform',
  'translate',
  'rotate',
  'scale',
  'filter',
  'backdrop-filter',
  'box-shadow',
  'text-shadow',
  'cursor',
  'visibility',
  'pointer-events',
  'mix-blend-mode',
  'clip-path',
  'will-change',
  'border-color',
] as const;

/**
 * The painting families, by prefix. `background-*` repaints (`-color`,
 * `-image`, `-size`…), `outline-*` is drawn outside the box and takes no room,
 * `border-*-color` only recolours, and the `transition-*` / `animation-*` /
 * `text-decoration-*` longhands carry the movement and underline of a repaint.
 */
export type PaintProperty =
  | (typeof PAINT_PROPERTIES)[number]
  | `background-${string}`
  | 'outline'
  | `outline-${string}`
  | `border-${string}-color`
  | `transition-${string}`
  | 'transition'
  | `animation-${string}`
  | 'animation'
  | `text-decoration-${string}`
  | 'text-decoration';

const PAINT_PREFIXES = [
  'background-',
  'outline-',
  'transition-',
  'animation-',
  'text-decoration-',
] as const;

const PAINT_EXACT: ReadonlySet<string> = new Set<string>([
  ...PAINT_PROPERTIES,
  'outline',
  'transition',
  'animation',
  'text-decoration',
]);

/** Is this CSS property one that only paints? Custom properties are not known to. */
export function isPaintProperty(property: string): boolean {
  if (PAINT_EXACT.has(property)) return true;
  if (PAINT_PREFIXES.some((prefix) => property.startsWith(prefix))) return true;
  return /^border-[a-z-]+-color$/.test(property);
}

/**
 * A declaration its author accepts to move the layout, and says why. It travels
 * as debt (`unproven`), like every other escape hatch of the package, so the
 * graph counts it.
 */
export type LayoutShiftingDeclaration = Declaration<'opacity'> & {
  readonly shiftsLayout: true;
};

/**
 * The way out of the paint-only rule — for the rare state whose layout change is
 * the point. Pass the reason, then the declarations:
 *
 * ```ts
 * when(asyncPhase.loading, [
 *   ...shiftsLayout('The row collapses while it is being deleted.', blockSize(unit.px(0))),
 * ])
 * ```
 */
export function shiftsLayout(
  reason: string,
  ...declarations: readonly (Declaration | readonly Declaration[])[]
): readonly LayoutShiftingDeclaration[] {
  if (typeof reason !== 'string' || reason.trim() === '') {
    throw new Error(
      'CRAFT_SHIFTS_LAYOUT_REASON_REQUIRED: shiftsLayout(reason, ...) needs a non-empty reason that says why this state may move the layout.',
    );
  }
  return declarations.flat().map(
    (declaration) =>
      // Narrowing `property` to `'opacity'` is the point: it is what lets the
      // declaration through the paint-only check of `when(...)`. The mark
      // itself is a real field, the one `isLayoutShifting` reads.
      ({
        ...declaration,
        unproven: `layout shift accepted: ${reason}`,
        shiftsLayout: true as const,
      }) as LayoutShiftingDeclaration,
  );
}

export const isLayoutShifting = (declaration: Declaration): boolean =>
  'shiftsLayout' in declaration && declaration.shiftsLayout === true;

declare const PAINT_ONLY: unique symbol;

/** A point whose rules may only paint. See `asyncPhase`. */
export interface PaintOnly {
  readonly [PAINT_ONLY]?: true;
}

export type IsPaintOnly<Point> = typeof PAINT_ONLY extends keyof Point
  ? true
  : false;
