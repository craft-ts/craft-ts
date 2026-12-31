import {
  assertExhaustiveRouteExceptions,
  craftRoute,
  craftRoutes,
  craftService,
  state,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { craftComponent } from './component';
import { callProps, craftGenericComponent } from './generic-component';
import { p } from './hyperscript';
import type { Input, ValidFactoryYields } from './types';

const { A } = craftService(
  { name: 'A', providedIn: 'toProvide' },
  function* () {
    yield* state('a', 1);
  },
);

declare const untyped: any;
const Screen = craftComponent('Screen', () => p('ok'));

// A route helper of an application, generic over what its check yields.
const guard = <Yielded>(check: () => Generator<Yielded, unknown, unknown>) =>
  function* () {
    yield* check();
    return true;
  };

describe('an untyped yield*', () => {
  it('is refused in a component and in a route field', () => {
    const check = () => {
      craftComponent('typed', function* () {
        yield* A();
        return p('ok');
      });
      // @ts-expect-error the yield of `any` would hide A
      craftComponent('untyped', function* () {
        yield* A();
        yield* untyped;
        return p('ok');
      });
      const { typedRoutes } = craftRoutes('typed', [
        craftRoute('typed', {
          canActivate: guard(function* () {
            yield* A();
          }),
          component: Screen,
        }),
      ]);
      assertExhaustiveRouteExceptions(typedRoutes);

      const { untypedRoutes } = craftRoutes('untyped', [
        craftRoute('untyped', {
          canActivate: function* () {
            yield* A();
            yield* untyped;
            return true;
          },
          component: Screen,
        }),
      ]);
      // @ts-expect-error the yield of `any` would hide A
      assertExhaustiveRouteExceptions(untypedRoutes);

      const { helperRoutes } = craftRoutes('helper', [
        craftRoute('helper', {
          canActivate: guard(function* () {
            yield* untyped;
          }),
          component: Screen,
        }),
      ]);
      // @ts-expect-error a generic helper is checked once its types are known
      assertExhaustiveRouteExceptions(helperRoutes);
    };
    expectTypeOf(check).toBeFunction();
  });
});

describe('the refusal of an untyped yield', () => {
  it('stays true for an annotation that yields `any`, without any `yield*`', () => {
    type Annotated = () => Generator<any, unknown, unknown>;
    expectTypeOf<
      ValidFactoryYields<Annotated>['ERROR_untyped_yield']
    >().toEqualTypeOf<'This generator yields `any` (a `yield*` of an `any` value, or a `Generator<any, …>` annotation), which hides the services it needs, so their providers are never asked for. Type the value delegated to, or what the annotation yields.'>();
  });
});

describe('a generic helper', () => {
  it('compiles around a template and an assertion', () => {
    const _template = <Yielded>(
      load: () => Generator<Yielded, void, unknown>,
    ) => {
      craftComponent('helped', function* () {
        yield* load();
        return p('ok');
      });
      craftGenericComponent(
        'helpedGeneric',
        function* <Item extends { id: string }>(_props: { item: Input<Item> }) {
          yield* load();
          return p('ok');
        },
        callProps,
      );
    };
    const _asserted = <Target extends string>(target: Target) => {
      const { genericRoutes } = craftRoutes('generic', [
        craftRoute('generic', { redirectTo: () => target }),
      ]);
      assertExhaustiveRouteExceptions(genericRoutes);
    };
    const _mixed = <Target extends string>(target: Target) => {
      const { mixedRoutes } = craftRoutes('mixed', [
        craftRoute('generic', { redirectTo: () => target }),
        craftRoute('untyped', {
          canActivate: function* () {
            yield* untyped;
            return true;
          },
          component: Screen,
        }),
      ]);
      // @ts-expect-error a concrete refusal stays beside a generic route
      assertExhaustiveRouteExceptions(mixedRoutes);
    };
    expectTypeOf([_template, _asserted, _mixed]).toBeArray();
  });
});
