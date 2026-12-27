import { craftMethod } from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { craftComponent, span, type Input, type Output } from '../index';

const Row = craftComponent(
  'OptionalOutputTypedRow',
  (_: {
    pick?: Output<(id: number) => void>;
    cleared: Output<(id: number) => void> | undefined;
    label?: Input<string>;
    size?: Input<'sm' | 'md'>;
  }) => span('row', {}, 'row'),
);

// Type-only: nothing here runs.
export const calls = function* () {
  Row({ cleared: undefined });
  Row({ pick: undefined, cleared: undefined, label: undefined });
  Row({
    pick: (id) => expectTypeOf(id).toEqualTypeOf<number>(),
    cleared: undefined,
  });
  Row({
    pick: function* (id: number) {
      return id;
    },
    cleared: undefined,
  });
  Row({
    pick: yield* craftMethod('pickRow', (id: number) => id),
    cleared: undefined,
  });
  // @ts-expect-error the handler takes a number
  Row({ pick: (id: string) => id, cleared: undefined });
  // @ts-expect-error not a handler
  Row({ pick: 'pick', cleared: undefined });
  // @ts-expect-error the handler takes a number
  Row({ cleared: (id: string) => id });
  // @ts-expect-error a required output is still required, even if it may be undefined
  Row({});
  // @ts-expect-error an optional input is checked too
  Row({ cleared: undefined, size: 'xl' });
};

describe('an optional output', () => {
  it('stays a checked prop of the call', () => {
    expectTypeOf(calls).toBeFunction();
  });
});
