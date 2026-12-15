// @vitest-environment jsdom
import {
  afterRecomputation,
  asyncProcess,
  craftException,
  craftGen,
  craftService,
  mutation,
  query,
  signalSource,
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

  it('does not count an exception that only an asyncProcess method call can raise', () => {
    const { RunView, provideRunView } = craftService(
      { name: 'runView', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('run', {
          method: (name: string) => name,
          loader: craftGen(function* () {
            yield* guard();
            return 'ran';
          }),
        });
      },
    );
    const component = craftComponent('runs', function* () {
      yield* RunView();
      return p('runs');
    }).pipe(withProviders(() => [provideRunView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<never>();
  });

  it('does not count an exception that only an asyncProcess source emission can raise', () => {
    const { ReactView, provideReactView } = craftService(
      { name: 'reactView', providedIn: 'toProvide' },
      function* () {
        const trigger = signalSource<{ name: string }>('trigger');
        yield* asyncProcess('react', {
          method: afterRecomputation(trigger, ({ name }) => name),
          loader: craftGen(function* () {
            yield* guard();
            return 'ran';
          }),
        });
      },
    );
    const component = craftComponent('reacts', function* () {
      yield* ReactView();
      return p('reacts');
    }).pipe(withProviders(() => [provideReactView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<never>();
  });

  it('keeps counting an exception of an asyncProcess whose params start it on mount', () => {
    const { AutoView, provideAutoView } = craftService(
      { name: 'autoView', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('auto', {
          params: () => 1,
          loader: craftGen(function* () {
            yield* guard();
            return 'ran';
          }),
        });
      },
    );
    const component = craftComponent('autos', function* () {
      yield* AutoView();
      return p('autos');
    }).pipe(withProviders(() => [provideAutoView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<'STORAGE_FULL'>();
  });

  it('does not count an exception that only a query method call can raise', () => {
    const { CallView, provideCallView } = craftService(
      { name: 'callView', providedIn: 'toProvide' },
      function* () {
        yield* query('call', {
          method: (name: string) => name,
          loader: craftGen(function* () {
            yield* guard();
            return 'called';
          }),
        });
      },
    );
    const component = craftComponent('calls', function* () {
      yield* CallView();
      return p('calls');
    }).pipe(withProviders(() => [provideCallView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<never>();
  });
});
