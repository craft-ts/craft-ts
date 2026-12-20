/**
 * `asyncSlot`: the container pays for the room of the feedback, once, and the
 * claim cannot be made without the CSS that backs it.
 *
 * Falsifiability: drop `...varsOf(…)` from `reserved` in async-slot.ts and
 * "clamps the feedback" goes red; give `overlay` a `position: static` and the
 * overlay test goes red; let `shift` accept an empty reason and the last test
 * goes red.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { asyncPhase } from './axes/index.ts';
import { ASYNC_SLOT_ATTRIBUTE, asyncSlot } from './async-slot.ts';
import { shiftsLayout } from './axes/paint.ts';
import { renderCss } from '../plugin/emit.ts';
import { registeredGlobalRules, resetGlobalRegistry } from './global/index.ts';
import { bg, display, opacity, padding, width } from './props/index.ts';
import { palette } from './tokens/palette.ts';
import { num, unit } from './tokens/units.ts';
import {
  craftStyles,
  registeredAtoms,
  registeredClasses,
  resetStyleRegistry,
  when,
  ɵasyncSlotPlacementOfClass,
} from './styles.ts';

beforeEach(() => {
  resetStyleRegistry();
  resetGlobalRegistry();
});

const declared = () =>
  Object.fromEntries(
    registeredAtoms().map((atom) => [atom.property, atom.value]),
  );

describe('a strategy is a discharge and the CSS that backs it', () => {
  it('overlay: the container is the containing block, the slot lies over it', () => {
    craftStyles('slot', { body: [asyncSlot.overlay] });
    const [registered] = registeredClasses();
    expect(registered.provides).toEqual(['asyncSlot']);
    expect(declared()).toMatchObject({
      position: 'relative',
      '--craft-slot-position': 'absolute',
      '--craft-slot-inset-block': '0',
      '--craft-slot-inset-inline': '0',
      '--craft-slot-display': 'block',
    });
  });

  it('stack: the container is a grid and the slot takes the one cell', () => {
    craftStyles('slot', { swap: [asyncSlot.stack] });
    expect(declared()).toMatchObject({
      display: 'grid',
      '--craft-slot-area': '1 / 1',
    });
  });

  it('reserved: the container has the room and the slot is clamped to it', () => {
    craftStyles('slot', {
      line: [asyncSlot.reserved({ block: unit.rem(1.5) })],
    });
    expect(declared()).toMatchObject({
      'min-block-size': '1.5rem',
      '--craft-slot-max-block-size': '1.5rem',
      '--craft-slot-overflow-block': 'clip',
      // The other axis is left alone.
      '--craft-slot-max-inline-size': 'none',
    });
  });

  it('writes every variable, so a nested slot never inherits its parent’s', () => {
    craftStyles('slot', {
      a: [asyncSlot.overlay],
      b: [asyncSlot.reserved({ inline: unit.rem(9) })],
    });
    const vars = (name: string) =>
      registeredClasses()
        .find((registered) => registered.key.endsWith(name))
        ?.rules.map((rule) => rule.property)
        .filter((property) => property.startsWith('--craft-slot-'))
        .sort();
    expect(vars('a')).toEqual(vars('b'));
    expect(vars('a')).toHaveLength(9);
  });

  it('shift: neutral slot, and the reason travels as debt', () => {
    craftStyles('slot', {
      moves: [asyncSlot.shift('the list grows on purpose')],
    });
    expect(declared()).toMatchObject({
      '--craft-slot-position': 'static',
      '--craft-slot-display': 'contents',
    });
    expect(
      registeredAtoms().some((atom) =>
        String(atom.unproven ?? '').includes('the list grows on purpose'),
      ),
    ).toBe(true);
  });

  it('shift refuses to be silent', () => {
    expect(() => asyncSlot.shift('')).toThrow(
      /CRAFT_ASYNC_SLOT_SHIFT_REASON_REQUIRED/,
    );
    expect(() => asyncSlot.shift('   ')).toThrow(
      /CRAFT_ASYNC_SLOT_SHIFT_REASON_REQUIRED/,
    );
  });

  it('the base layer styles the element the renderer marks', () => {
    const css = renderCss(registeredAtoms(), [], {
      base: true,
      globals: registeredGlobalRules(),
      keyframes: [],
    });
    expect(css).toContain(`[${ASYNC_SLOT_ATTRIBUTE}]`);
    expect(css).toMatch(/position:var\(--craft-slot-position,\s*static\)/);
    expect(css).toMatch(
      /max-block-size:var\(--craft-slot-max-block-size,\s*none\)/,
    );
  });
});

describe('the placement the renderer reads from the container class', () => {
  it('overlay lies over; stack, reserved and shift stand in; others say nothing', () => {
    const slots = craftStyles('placement', {
      over: [asyncSlot.overlay],
      stack: [asyncSlot.stack],
      room: [asyncSlot.reserved({ block: unit.rem(2) })],
      moved: [asyncSlot.shift('placement spec')],
      plain: [padding(unit.rem(1))],
    });
    expect(ɵasyncSlotPlacementOfClass(slots.over)).toBe('over');
    expect(ɵasyncSlotPlacementOfClass(slots.stack)).toBe('replace');
    expect(ɵasyncSlotPlacementOfClass(slots.room)).toBe('replace');
    expect(ɵasyncSlotPlacementOfClass(slots.moved)).toBe('replace');
    expect(ɵasyncSlotPlacementOfClass(slots.plain)).toBeUndefined();
    // Composed with other classes, the slot is still found.
    expect(ɵasyncSlotPlacementOfClass(`${slots.plain} ${slots.over}`)).toBe(
      'over',
    );
  });
});

describe('when(asyncPhase.*) only paints', () => {
  it('accepts paint, however nested', () => {
    expect(() =>
      craftStyles('paint', {
        root: [
          when(asyncPhase.loading, [
            opacity(num(0.5)),
            bg(palette.surface.raised),
          ]),
        ],
      }),
    ).not.toThrow();
  });

  it('refuses a layout property, at the type and at registration', () => {
    expect(() =>
      craftStyles('layout', {
        root: [
          // @ts-expect-error — width moves the layout: not allowed in a phase.
          when(asyncPhase.loading, [width(unit.rem(10))]),
        ],
      }),
    ).toThrow(/width/);
    expect(() =>
      craftStyles('layout2', {
        root: [
          // @ts-expect-error — display and padding both move the layout.
          when(asyncPhase.reloading, [display.none, padding(unit.rem(1))]),
        ],
      }),
    ).toThrow(/display|padding/);
  });

  it('lets an explicit, reasoned declaration through', () => {
    expect(() =>
      craftStyles('shifts', {
        root: [
          when(asyncPhase.loading, [
            ...shiftsLayout(
              'the banner is meant to push the page',
              display.none,
            ),
          ]),
        ],
      }),
    ).not.toThrow();
  });

  it('marks every point of the axis, and no other', () => {
    for (const point of Object.values(asyncPhase))
      expect(point.paintOnly).toBe(true);
  });
});
