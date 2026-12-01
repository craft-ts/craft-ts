import { assertContextSatisfied, div } from '@craft-ts/component';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { visualMatrix } from '@craft-ts/style-testing';
import { registeredClasses } from '@craft-ts/style';
import { backToTop, shell } from './scroll.style.ts';
import { BackToTop } from './scroll';

const classOf = (key: string) =>
  registeredClasses().find((registered) => registered.key === key);

describe('a class states what it needs from its ancestors', () => {
  it('asks for a scroll port where the sticking happens', () => {
    // `requires` is attached to the class, not the sheet: the error then names
    // a rule rather than a file. The anchor is what sticks, so it is the anchor
    // that needs a scroll port. The scroll port itself declares the
    // scroll-state container the button reads.
    expect(classOf('backToTop-anchor')?.requires).toEqual(['scrollPort.block']);
    expect(classOf('backToTop-anchor')?.provides).toEqual([]);
    expect(classOf('backToTop-button')?.requires).toEqual([]);
  });

  it('emits nothing for the demand itself', () => {
    const rules = classOf('backToTop-anchor')?.rules ?? [];

    // A requirement is a demand, not a declaration. Emitting anything here
    // would be the component quietly fixing its own context — which is the bug
    // this whole mechanism exists to make impossible.
    expect(rules.some((rule) => rule.property.startsWith('overflow'))).toBe(
      false,
    );
  });
});

describe('the layout answers, and the answer is inseparable from its CSS', () => {
  it('lays down the overflow it claims to provide', () => {
    const main = classOf('appShell-main');

    expect(main?.provides).toEqual([
      'scrollPort.block',
      'containerType.scrollState',
    ]);
    // `overflow` is not in the property table. `provides` returning the effect
    // and the discharge in the same object is the only road to it, so claiming
    // to provide without laying the CSS is not something anyone can write.
    expect(main?.rules.map((rule) => rule.property)).toEqual([
      'overflow-block',
      'min-block-size',
      'container-type',
      'display',
      'block-size',
    ]);
  });
});

it('asserts the scroll port is provided inside the subtree without wrapping it', () => {
  const region = div({ class: shell.main }, [BackToTop()]);
  const checked = assertContextSatisfied(region);
  expect(checked).toBe(region);
  expectTypeOf(checked).toEqualTypeOf(region);

  const typeChecks = () => {
    // @ts-expect-error ERROR_unmet_context_requirement: missing scrollPort.block.
    assertContextSatisfied(div([BackToTop()]));
    div({ class: shell.main }, [
      // @ts-expect-error A provider outside the asserted subtree does not count.
      assertContextSatisfied(div([BackToTop()])),
    ]);
  };
  expect(typeChecks).toBeTypeOf('function');
});

describe('the button varies on the scroll state, and on nothing else', () => {
  it('keeps its budget to one axis', () => {
    expect(Object.keys(classOf('backToTop-button')?.axes ?? {})).toEqual([
      'scrollState.scrollable',
    ]);
    expect(visualMatrix(backToTop).map((scenario) => scenario.id)).toEqual([
      'base',
      'scrollState.scrollable=blockStart',
    ]);
    // And the shell has no axis at all: it is layout, not appearance.
    expect(visualMatrix(shell)).toHaveLength(1);
  });
});
