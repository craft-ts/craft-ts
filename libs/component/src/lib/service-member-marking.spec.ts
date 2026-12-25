import {
  CraftInjector,
  craftExpose,
  craftService,
  craftSignal,
  craftUse,
  runInCraftContext,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { ifNode, p } from '../index';

describe('a sibling signal used as an ifNode condition', () => {
  it('is accepted when a service method returned it', () => {
    const { Page } = craftService(
      { name: 'Page', providedIn: 'global' },
      function* () {
        const isOpen = craftSignal(true);
        yield* craftExpose('isOpen', isOpen);
        yield* craftExpose('openState', () => isOpen);
      },
    );

    const injector = CraftInjector.create({ providers: [] });
    runInCraftContext(injector, () => {
      const condition = craftUse(Page.openState());
      // The types already refuse it: a returned signal carries no name there.
      // @ts-expect-error: only untyped code reaches this condition.
      const node = ifNode(condition, () => p('open'));
      expect(node.conditionName).toBe('isOpen');
    });
  });
});
