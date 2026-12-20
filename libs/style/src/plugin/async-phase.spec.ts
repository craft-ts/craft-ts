/**
 * `asyncPhase`: the phase of the async resources an element is bound to, as a
 * state axis. The renderer writes `data-async-phase`; a class styles it.
 *
 * Falsifiability: change the selector in `standard.ts` to another attribute
 * and "emits on data-async-phase" goes red; move a static declaration under
 * `when(motion.reduced, …)` in the sheet below and "keeps the static feedback"
 * goes red.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASYNC_PHASES,
  asyncPhase,
  motion,
  STANDARD_AXES,
} from '../lib/axes/index.ts';
import {
  craftStyles,
  registeredAtoms,
  registeredClasses,
  resetStyleRegistry,
  when,
} from '../lib/styles.ts';
import { resetCssVarRegistry } from '../lib/css-vars.ts';
import { opacity, prop } from '../lib/props/index.ts';
import { num, unit } from '../lib/tokens/units.ts';
import {
  animate,
  easing,
  keyframes,
  registeredKeyframes,
  resetKeyframesRegistry,
  transitions,
} from '../lib/animation.ts';
import {
  registeredGlobalRules,
  resetGlobalRegistry,
} from '../lib/global/index.ts';
import { renderCss } from './emit.ts';

beforeEach(() => {
  resetStyleRegistry();
  resetCssVarRegistry();
  resetKeyframesRegistry();
  resetGlobalRegistry();
});

const css = () =>
  renderCss(registeredAtoms(), [], {
    base: true,
    globals: registeredGlobalRules(),
    keyframes: registeredKeyframes(),
  });

describe('the asyncPhase axis', () => {
  it('has one point per CraftResourceStatus, each reachable by an attribute driver', () => {
    const { slow: _slow, ...phases } = asyncPhase;
    expect(Object.keys(phases).sort()).toEqual([...ASYNC_PHASES].sort());
    expect([...ASYNC_PHASES].sort()).toEqual([
      'exception',
      'idle',
      'loading',
      'local',
      'reloading',
      'resolved',
    ]);
    for (const point of Object.values(phases)) {
      expect(STANDARD_AXES).toContain(point);
      expect(point.driver).toEqual({
        kind: 'setAttribute',
        name: 'data-async-phase',
        value: point.point,
      });
    }
  });

  it('has a slow tier laid over the phase, on its own attribute', () => {
    expect(STANDARD_AXES).toContain(asyncPhase.slow);
    expect(asyncPhase.slow.driver).toEqual({
      kind: 'setAttribute',
      name: 'data-async-slow',
      value: '',
    });
    craftStyles('apSlow', {
      root: [
        when(asyncPhase.loading, [opacity(num(0.4))]),
        when(asyncPhase.slow, [opacity(num(0.2))]),
      ],
    });
    const out = css();
    // Next to the phase, not instead of it: both rules can apply at once.
    expect(out).toContain("[data-async-phase='loading']");
    expect(out).toContain('[data-async-slow]');
    const [root] = registeredClasses();
    expect(root.axes).toEqual({
      asyncPhase: ['loading'],
      asyncPhaseSlow: ['slow'],
    });
  });

  it('emits on data-async-phase, one value at a time', () => {
    craftStyles('ap', {
      root: [
        when(asyncPhase.loading, [opacity(num(0.4))]),
        when(asyncPhase.reloading, [opacity(num(0.55))]),
      ],
    });
    const out = css();
    expect(out).toContain("[data-async-phase='loading']");
    expect(out).toContain("[data-async-phase='reloading']");
    const [root] = registeredClasses();
    expect(root.axes).toEqual({ asyncPhase: ['loading', 'reloading'] });
  });

  it('keeps the static feedback under reduced motion and removes only the movement', () => {
    const sweep = keyframes('apSweep', {
      from: [opacity(num(1))],
      to: [opacity(num(0.4))],
    });
    craftStyles('apMotion', {
      root: [
        ...transitions([prop.opacity], { duration: unit.ms(160) }),
        when(asyncPhase.reloading, [
          opacity(num(0.55)),
          ...animate(sweep, {
            duration: unit.ms(1000),
            easing: easing.easeInOut,
            iterations: 'infinite',
          }),
        ]),
      ],
    });
    const out = css();
    // The static look is unconditional on motion: no `prefers-reduced-motion`
    // rule of the class touches the opacity.
    expect(out).toMatch(/\[data-async-phase='reloading'\][^}]*opacity:0\.55/);
    expect(out).not.toMatch(
      /prefers-reduced-motion[^{]*\{[^}]*data-async-phase/,
    );
    // The foundation collapses every animation and transition, important.
    expect(out).toContain(
      '@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation-duration:0.01ms !important}}',
    );
  });

  it('lets a class give reduced motion its own static look explicitly', () => {
    craftStyles('apExplicit', {
      root: [
        when(asyncPhase.reloading, [
          opacity(num(0.55)),
          when(motion.reduced, [opacity(num(0.7))]),
        ]),
      ],
    });
    expect(css()).toContain('@media (prefers-reduced-motion: reduce)');
    expect(registeredClasses()[0].axes).toEqual({
      asyncPhase: ['reloading'],
      motion: ['reduced'],
    });
  });
});
