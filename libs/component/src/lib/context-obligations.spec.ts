import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftStyles, provides, requires, scrollPort } from '@craft-ts/style';
import {
  assertContextSatisfied,
  craftComponent,
  div,
  forNode,
  ifNode,
  sealComponent,
  span,
} from '../index';

const layout = craftStyles('contextObligationsTest', {
  request: [requires(scrollPort.block)],
  provider: [provides(scrollPort.block)],
});

const Child = craftComponent('ContextObligationsChild', {}, function* () {
  return span({ class: layout.request }, 'Sticky');
});
const Intermediate = craftComponent('ContextObligationsIntermediate', {}, () =>
  div(Child()),
);
const SealedIntermediate = sealComponent(Intermediate);

const choose = function* () {
  return Math.random() > 0.5;
};

describe('assertContextSatisfied', () => {
  it('preserves the inferred output and uses only providers inside the asserted region', () => {
    const region = div({ class: layout.provider }, [Intermediate()]);
    const checked = assertContextSatisfied(region);
    expect(checked).toBe(region);
    expectTypeOf(checked).toEqualTypeOf(region);

    if (false) {
      // @ts-expect-error A surrounding ancestor is outside this assertion.
      div({ class: layout.provider }, assertContextSatisfied(Intermediate()));
    }
  });

  it('finds unmet obligations through fragments, components and control flow', () => {
    const siblings = [div({ class: layout.provider }), Child()] as const;
    const alternatives = ifNode(
      'contextBranch',
      choose,
      () => div({ class: layout.provider }),
      () => Child(),
    );
    const loop = forNode([1], { track: (id) => id }, () => Child());

    const region = div({ class: layout.provider }, [alternatives, loop]);
    expect(assertContextSatisfied(region)).toBe(region);
    if (false) {
      // @ts-expect-error A sibling is not an ancestor.
      assertContextSatisfied(siblings);
      // @ts-expect-error A provider in another branch is not an ancestor.
      assertContextSatisfied(alternatives);
      // @ts-expect-error Requirements propagate through loop items.
      assertContextSatisfied(loop);
      // @ts-expect-error sealComponent preserves unanswered context requirements.
      assertContextSatisfied(SealedIntermediate());
    }
  });
});
