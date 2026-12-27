import { describe, expectTypeOf, it } from 'vitest';
import {
  provideCraftFieldValueControl,
  craftSignal,
  withProviders,
} from '@craft-ts/core';
import { craftComponent, div } from '../index';

// A provider typed `CraftServiceProvider`, a recursive type: walking it for
// exceptions and yields must end (TS5114 before).
const control = craftComponent('ValueControlHost', () => div('control')).pipe(
  withProviders(() => [
    provideCraftFieldValueControl(() => ({ value: craftSignal('') })),
  ]),
);

describe('a component providing a CraftServiceProvider', () => {
  it('type checks', () => {
    expectTypeOf(control).toBeFunction();
  });
});
