/**
 * `asyncSlot`: where a loading feedback goes, and how the room for it is paid.
 *
 * A feedback that appears and disappears moves whatever sits after it — unless
 * the container decided, in advance, what the feedback takes from the layout.
 * That decision is made **once, by the container**, with one of three
 * strategies, and an `asyncStateNode` that shows a `loading` / `reloading` /
 * `busy` feedback refuses to compile without one above it:
 *
 * ```ts
 * const card = craftStyles('card', {
 *   // The feedback lies over the content; the content does not move.
 *   body: [asyncSlot.overlay],
 *   // Content and feedback share one grid cell; the cell is the larger of them.
 *   swap: [asyncSlot.stack],
 *   // A fixed room, whatever the feedback is.
 *   status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
 * });
 * ```
 *
 * It is the same mechanism as `provides(scrollPort.block)`: the helper returns
 * the CSS **and** the discharge in one object, so the claim cannot be made
 * without the CSS that backs it. The library owns the element the feedback is
 * rendered in (`data-craft-async-slot`); the container's CSS tells that element
 * how to sit — `overlay` takes it out of the flow, `reserved` clamps it to the
 * room — which is why the page cannot move whatever the feedback contains.
 *
 * `stack` also needs the **content** to join the cell (`asyncSlot.cell`), which
 * no type can check; sites in a `stack` therefore keep an end-to-end proof.
 */
import type { StyleRequirement } from './channels.ts';
import type { LengthValue } from './tokens/units.ts';
import { declaration, type Declaration } from './props/factory.ts';
import { provides, type ObligationSpec } from './obligations.ts';

/** The attribute the renderer writes on the element a slot feedback lives in. */
export const ASYNC_SLOT_ATTRIBUTE = 'data-craft-async-slot';

const EXPLAIN =
  'a loading feedback must not move the page. Declare, on an ancestor in this template, what the feedback takes from the layout: asyncSlot.overlay (laid over the content), asyncSlot.stack (stacked in the content cell) or asyncSlot.reserved({ block }) (a fixed room) — or asyncSlot.shift(reason) when moving it is intended.' as const;

export type AsyncSlotObligation = StyleRequirement<'asyncSlot', typeof EXPLAIN>;

/** What every strategy writes, so a nested slot never inherits its parent's. */
type SlotVars = {
  readonly display: string;
  readonly position: string;
  readonly insetBlock: string;
  readonly insetInline: string;
  readonly area: string;
  readonly maxBlockSize: string;
  readonly maxInlineSize: string;
  readonly overflowBlock: string;
  readonly overflowInline: string;
};

const NEUTRAL: SlotVars = {
  display: 'contents',
  position: 'static',
  insetBlock: 'auto',
  insetInline: 'auto',
  area: 'auto',
  maxBlockSize: 'none',
  maxInlineSize: 'none',
  overflowBlock: 'visible',
  overflowInline: 'visible',
};

/**
 * The custom properties the slot element reads (see `CRAFT_BASE`). Declared as
 * a list so that the container and the element cannot drift apart.
 */
export const ASYNC_SLOT_VARS = [
  ['--craft-slot-display', 'display', 'contents'],
  ['--craft-slot-position', 'position', 'static'],
  ['--craft-slot-inset-block', 'insetBlock', 'auto'],
  ['--craft-slot-inset-inline', 'insetInline', 'auto'],
  ['--craft-slot-area', 'area', 'auto'],
  ['--craft-slot-max-block-size', 'maxBlockSize', 'none'],
  ['--craft-slot-max-inline-size', 'maxInlineSize', 'none'],
  ['--craft-slot-overflow-block', 'overflowBlock', 'visible'],
  ['--craft-slot-overflow-inline', 'overflowInline', 'visible'],
] as const satisfies readonly (readonly [string, keyof SlotVars, string])[];

const varsOf = (
  overrides: Partial<SlotVars>,
  unproven = '',
): readonly Declaration[] =>
  ASYNC_SLOT_VARS.map(([name, key], index) => ({
    ...declaration(name, overrides[key] ?? NEUTRAL[key]),
    ...(index === 0 && unproven ? { unproven } : {}),
  }));

const slot = (
  effect: readonly Declaration[],
): ObligationSpec<'asyncSlot', typeof EXPLAIN> => ({
  id: 'asyncSlot',
  effect,
  explain: EXPLAIN,
});

/** A fixed room: at least one of the two axes. */
export type ReservedRoom =
  | { readonly block: LengthValue; readonly inline?: LengthValue }
  | { readonly inline: LengthValue; readonly block?: LengthValue };

export const asyncSlot = {
  /**
   * The feedback lies **over** the content: the slot element is taken out of
   * the flow (`position: absolute`, all four insets at zero) inside this
   * container, which becomes its containing block. The content keeps its place
   * and its size, whatever the feedback is. The container needs a size of its
   * own — the content's.
   */
  overlay: provides(
    slot([
      declaration('position', 'relative'),
      ...varsOf({
        display: 'block',
        position: 'absolute',
        insetBlock: '0',
        insetInline: '0',
      }),
    ]),
  ),

  /**
   * The feedback and the content share **one grid cell**: this container is a
   * grid, and its size is the larger of the two. Put `asyncSlot.cell` on the
   * content so that it joins the cell — the feedback joins it by itself.
   */
  stack: provides(
    slot([
      declaration('display', 'grid'),
      ...varsOf({ display: 'block', area: '1 / 1' }),
    ]),
  ),

  /** Puts the content in the cell a `stack` shares with its feedback. */
  cell: declaration('grid-area', '1 / 1'),

  /**
   * A **fixed room**: this container is at least `block` / `inline` big, and
   * the feedback is clamped to it, so whatever it renders cannot grow the
   * container. Use it on a container that holds the feedback and nothing that
   * changes size.
   */
  reserved: (room: ReservedRoom) =>
    provides(
      slot([
        ...(room.block
          ? [declaration('min-block-size', room.block.css)]
          : []),
        ...(room.inline
          ? [declaration('min-inline-size', room.inline.css)]
          : []),
        ...varsOf({
          display: 'block',
          ...(room.block
            ? { maxBlockSize: room.block.css, overflowBlock: 'clip' }
            : {}),
          ...(room.inline
            ? { maxInlineSize: room.inline.css, overflowInline: 'clip' }
            : {}),
        }),
      ]),
    ),

  /**
   * The explicit way out: the feedback sits in the flow and moves what follows
   * it, on purpose. The reason is the debt — it travels with the declaration,
   * the way `unsafeAssume` does — and an architecture rule keeps no proof for it.
   */
  shift: (reason: string) => {
    if (typeof reason !== 'string' || reason.trim() === '') {
      throw new Error(
        'CRAFT_ASYNC_SLOT_SHIFT_REASON_REQUIRED: asyncSlot.shift(reason) needs a non-empty reason that says why moving the layout is intended.',
      );
    }
    return provides(slot(varsOf({}, `async feedback shifts the layout: ${reason}`)));
  },
} as const;
