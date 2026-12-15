// @vitest-environment jsdom
import {
  craftException,
  craftGen,
  craftService,
  mutation,
  query,
  withProviders,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { craftComponent, p } from '../index';
import type { ComponentInitializationExceptionsOf } from './types';

const storageFull = craftException({ _tag: 'STORAGE_FULL' });
const guard = craftGen(function* () {
  return storageFull;
});

describe('component initialization exceptions', () => {
  it('does not count an exception that only a mutation call can raise', () => {
    const { SaveView, provideSaveView } = craftService(
      { name: 'saveView', providedIn: 'toProvide' },
      function* () {
        yield* mutation('save', {
          method: (name: string) => name,
          loader: craftGen(function* () {
            yield* guard();
            return 'saved';
          }),
        });
      },
    );
    const component = craftComponent('saves', function* () {
      yield* SaveView();
      return p('saves');
    }).pipe(withProviders(() => [provideSaveView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<never>();
  });

  it('keeps counting an exception of a query loader that starts on mount', () => {
    const { LoadView, provideLoadView } = craftService(
      { name: 'loadView', providedIn: 'toProvide' },
      function* () {
        yield* query('load', {
          params: () => 1,
          loader: craftGen(function* () {
            yield* guard();
            return 'loaded';
          }),
        });
      },
    );
    const component = craftComponent('loads', function* () {
      yield* LoadView();
      return p('loads');
    }).pipe(withProviders(() => [provideLoadView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<'STORAGE_FULL'>();
  });
});
