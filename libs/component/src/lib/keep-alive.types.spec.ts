// @vitest-environment node
import { craftSignal } from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import {
  forNode,
  ifNode,
  matchNode,
  span,
  type ForOptions,
  type IfOptions,
} from '../index';

const on = craftSignal(true);
const isOn = function* () {
  return on();
};
const whenTrue = () => span('true');
const whenFalse = () => span('false');

/** Type-level only: nothing here runs. */
function contract() {
  // Accepted: with and without a false branch, with and without a name.
  ifNode('on', isOn, whenTrue, { keepAlive: true });
  ifNode('on', isOn, whenTrue, whenFalse, { keepAlive: true });
  ifNode('on', isOn, whenTrue, undefined, { keepAlive: false });
  forNode([1], { track: (value) => value, keepAlive: true }, whenTrue);
  forNode([1], { track: (value) => value, keepAlive: { max: 2 } }, whenTrue);

  // The options change nothing to what the node carries.
  expectTypeOf(ifNode('on', isOn, whenTrue, { keepAlive: true })).toEqualTypeOf(
    ifNode('on', isOn, whenTrue),
  );
  expectTypeOf(
    ifNode('on', isOn, whenTrue, whenFalse, { keepAlive: true }),
  ).toEqualTypeOf(ifNode('on', isOn, whenTrue, whenFalse));

  // @ts-expect-error: an `ifNode` holds at most its two branches: no cap.
  ifNode('on', isOn, whenTrue, { keepAlive: { max: 2 } });
  // @ts-expect-error: the same, after a false branch.
  ifNode('on', isOn, whenTrue, whenFalse, { keepAlive: { max: 2 } });
  // @ts-expect-error: a cap is a number.
  forNode([1], { track: (value) => value, keepAlive: { max: '2' } }, whenTrue);
  // @ts-expect-error: a cap object names its cap.
  forNode([1], { track: (value) => value, keepAlive: {} }, whenTrue);
  // @ts-expect-error: a condition without a name is refused with options too.
  ifNode(isOn, whenTrue, { keepAlive: true });
  // @ts-expect-error: the same, after a false branch.
  ifNode(isOn, whenTrue, whenFalse, { keepAlive: true });
  // @ts-expect-error: a `matchNode` holds no view.
  matchNode(craftSignal(undefined), '_tag', {}, { keepAlive: true });
}

describe('keepAlive type-level contract', () => {
  it('is typed where it means something', () => {
    expectTypeOf(contract).toBeFunction();
    expectTypeOf<IfOptions['keepAlive']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<ForOptions<number, number>['keepAlive']>().toEqualTypeOf<
      boolean | { readonly max: number } | undefined
    >();
  });
});
