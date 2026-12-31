/**
 * Typed custom properties.
 *
 * Falsifiability check (run by hand when `.or` changes): widen its parameter to
 * `unknown` and the "the fallback is typed against the same kind" rejection
 * goes green. Confirmed red before this file was committed, then put back.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  assign,
  cssVars,
  propertyRule,
  resetCssVarRegistry,
} from './css-vars.ts';
import { csv, kind, many } from './kinds.ts';
import { palette } from './tokens/palette.ts';
import { space } from './tokens/scales.ts';
import { unit } from './tokens/units.ts';
import { math } from './values.ts';
import { bg, color, p } from './props/index.ts';

beforeEach(resetCssVarRegistry);

describe('a variable declares itself the way @property does', () => {
  it('emits syntax, inherits and initial-value', () => {
    const v = cssVars('card', {
      ink: kind.color(palette.text.strong),
      pad: kind.length(unit.px(16)),
    });

    expect(propertyRule(v.ink.declaration)).toBe(
      '@property --card-ink { syntax: "<color>"; inherits: false; initial-value: #111318; }',
    );
    expect(propertyRule(v.pad.declaration)).toContain('syntax: "<length>"');
    expect(propertyRule(v.pad.declaration)).toContain('initial-value: 16px');
  });

  it('derives the name instead of retyping it', () => {
    const v = cssVars('card', { ink: kind.color(palette.text.strong) });

    expect(v.ink.declaration.name).toBe('--card-ink');
    expect(color(v.ink).value).toBe('var(--card-ink)');
  });

  it('carries the kind, so a token is usable where its values are', () => {
    const v = cssVars('card', {
      ink: kind.color(palette.text.strong),
      pad: kind.length(unit.px(16)),
    });

    color(v.ink);
    bg(v.ink);
    p(v.pad);

    // @ts-expect-error a <color> variable is not a length
    p(v.ink);
    // @ts-expect-error and a <length> variable is not a colour
    bg(v.pad);

    expect(v.ink.declaration.role).toBe('text');
  });

  it('types the fallback against the same kind', () => {
    const v = cssVars('card', { ink: kind.color(palette.text.strong) });

    expect(color(v.ink.or(palette.text.muted)).value).toBe(
      'var(--card-ink, #5b6472)',
    );

    // @ts-expect-error the fallback is typed against the same kind
    v.ink.or(space(4));
  });
});

describe('a registered initial value must be computationally independent', () => {
  it('refuses a relative unit instead of letting the browser drop the rule', () => {
    // `@property` rejects `initial-value: 1rem` and drops the *whole*
    // registration without a word. The variable then resolves to nothing
    // wherever it is read, and the declaration computes to zero — with every
    // test still green. Found on the design-system demo, where the colours were
    // registered and the lengths were not.
    expect(() => cssVars('bad', { pad: kind.length(space(4)) })).toThrow(
      /computationally independent/,
    );
    // The message has to say what to do instead, not only what is wrong.
    expect(() => cssVars('bad2', { pad: kind.length(unit.rem(1)) })).toThrow(
      /unit\.px/,
    );
  });

  it('leaves colours and percentages alone', () => {
    expect(() =>
      cssVars('fine', {
        ink: kind.color(palette.text.strong),
        ratio: kind.percentage(unit.pct(0)),
        pad: kind.length(unit.px(8)),
      }),
    ).not.toThrow();
  });
});

describe('an initial value cannot read another variable', () => {
  it('refuses it at the declaration, naming both variables', () => {
    const theme = cssVars('theme', {
      ink: kind.color(palette.text.strong),
      gap: kind.length(unit.px(8)),
    });

    expect(() =>
      // @ts-expect-error a variable is not an initial value
      cssVars('badge', { ink: kind.color(theme.ink) }),
    ).toThrow(/'--badge-ink'.*'var\(--theme-ink\)'.*set\(/s);
  });

  it('refuses a variable hidden in a fallback or a math function', () => {
    const theme = cssVars('theme', { gap: kind.length(unit.px(8)) });

    expect(() =>
      cssVars('a', { gap: kind.length(theme.gap.or(unit.px(4))) }),
    ).toThrow(/computationally independent/);
    expect(() =>
      cssVars('b', { gap: kind.length(math.max(theme.gap, unit.px(4))) }),
    ).toThrow(/computationally independent/);
  });
});

describe('a list kind registers each of its values', () => {
  it('separates them the way its syntax does', () => {
    const v = cssVars('list', {
      pads: many(kind.length)([unit.px(1), unit.px(2)]),
      inks: csv(kind.color)([palette.text.strong, palette.text.muted]),
    });

    expect(v.pads.declaration.initialValue).toBe('1px 2px');
    expect(v.inks.declaration.initialValue).toBe('#111318, #5b6472');
  });

  it('refuses a variable inside the list', () => {
    const theme = cssVars('theme', { gap: kind.length(unit.px(8)) });

    expect(() => cssVars('list', { pads: many(kind.length)([theme.gap]) })).toThrow(
      /computationally independent/,
    );
  });
});

describe('two sheets cannot share a prefix', () => {
  it('refuses the second one instead of merging', () => {
    cssVars('card', { ink: kind.color(palette.text.strong) });

    // Merging would let one component's --card-ink be redefined by another's,
    // which is exactly the class of bug this package exists to remove.
    expect(() =>
      cssVars('card', { bg: kind.color(palette.surface.page) }),
    ).toThrow(/already declared/);
  });
});

describe('assign is the only gateway to the dynamic side', () => {
  it('produces an inline style the existing renderer already understands', () => {
    const v = cssVars('card', { ink: kind.color(palette.text.strong) });

    expect(assign(v.ink, palette.accent.danger)).toEqual({
      '--card-ink': '#a11b1b',
    });

    // @ts-expect-error a length cannot be written into a <color> variable
    assign(v.ink, space(4));
  });
});
