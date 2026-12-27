import { describe, expect, it } from 'vitest';
import { div } from './hyperscript';
import { ifNode } from './if-node';

describe('ifNode condition names', () => {
  it('takes a name first for a condition that carries none', () => {
    const anonymous = function* () {
      return true;
    };

    const node = ifNode('ready', anonymous, () => div([]));
    const _rejected = () => {
      // @ts-expect-error a generator has no name: ifNode('ready', ...)
      ifNode(anonymous, () => div([]));
    };

    expect(node.conditionName).toBe('ready');
    expect(_rejected).toThrow(/named Craft reactive value/);
  });
});
