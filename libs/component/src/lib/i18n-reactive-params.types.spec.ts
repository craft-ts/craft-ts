/**
 * `p(translate('k', { count: reader }))` owes exactly what `p(reader)` owes: the
 * services, the loading states and the exceptions.
 *
 * Every claim is an equality with the direct binding, next to the concrete value
 * so that two empty answers cannot pass for a proof. Only `tsc` reads this file
 * (`nx run craft-ts-component:typecheck-spec`); Vitest erases the types.
 *
 * Falsifiability, each one checked against `@craft-ts/i18n`: without
 * `ParamMarkers` the service shortcut and the local `settledValue` turn red,
 * without the readers' own `Yielded` the translation read by a computed does,
 * without `ParamsDependencies` the services do, and without `Said` a local
 * `state` beside an async reader erases its demands.
 */
import {
  craftComputed,
  craftException,
  craftService,
  craftSignal as signal,
  mutation,
  query,
  settled,
  state,
} from '@craft-ts/core';
import {
  createI18nRuntime,
  defineLocale,
  defineToken,
  msg,
  number,
} from '@craft-ts/i18n';
import type { Equal, Expect } from 'test-type';
import { describe, expectTypeOf, it } from 'vitest';
import { catchNode, div, p } from '../index';
import type { Input } from '../index';
import type { ComponentTemplateErrors } from './component';
import type {
  CraftNodeChildrenAsyncSources,
  CraftNodeChildrenDependencies,
  CraftNodeChildrenSettledExceptions,
} from './render/vnode';

type Errors<Template> = ComponentTemplateErrors<Template>;
type Deps<Value> = keyof CraftNodeChildrenDependencies<Value>;
type Sources<Value> = CraftNodeChildrenAsyncSources<Value>;
type Codes<Value> = CraftNodeChildrenSettledExceptions<Value>;
/**
 * The three things `p(value)` reads off the value it binds, compared one by
 * one: two instantiations of a same alias would be compared on their arguments.
 */
type SameObligations<Left, Right> = [
  Equal<Deps<Left>, Deps<Right>>,
  Equal<Sources<Left>, Sources<Right>>,
  Equal<Codes<Left>, Codes<Right>>,
] extends [true, true, true]
  ? true
  : false;

const count = number('count');
const total = number('total');
// A query resolves objects, so its `settledValue` takes a token of its own.
const box = defineToken({
  name: 'box',
  kind: 'box',
  format: (value: { readonly n: number }) => String(value.n),
});
const en = defineLocale('en-US', {
  items: msg`${count} items`,
  both: msg`${count} of ${total}`,
  box: msg`${box}`,
  mixed: msg`${count} in ${box}`,
});
const runtime = createI18nRuntime({ locales: [en] });
const translate = runtime.bind(function* () {
  return;
});

const userId = signal('a');
const usersOf = function* () {
  return yield* query('users', {
    params: () => userId(),
    loader: async ({ params }) =>
      params === 'x' ? craftException({ _tag: 'USERS_FORBIDDEN' }) : { n: 1 },
  });
};

const { Users } = craftService(
  { name: 'Users', providedIn: 'toProvide' },
  function* () {
    yield* state('total', 3);
    yield* query('count', {
      params: () => userId(),
      loader: async ({ params }) =>
        params === 'x' ? craftException({ _tag: 'USERS_FORBIDDEN' }) : { n: 1 },
    });
  },
);

const { Cart } = craftService(
  { name: 'Cart', providedIn: 'toProvide' },
  function* () {
    yield* state('count', 1);
    yield* state('label', 'two');
  },
);

describe('a reader parameter keeps the obligations of the reader', () => {
  it('keeps the service of a shortcut and of an inline generator', () => {
    const direct = Cart.count;
    const shortcut = translate('items', { count: Cart.count });
    const inline = translate('items', {
      count: function* () {
        return yield* Cart.count();
      },
    });
    expectTypeOf<Deps<typeof direct>>().toEqualTypeOf<'Cart'>();
    expectTypeOf<Deps<typeof shortcut>>().toEqualTypeOf<'Cart'>();
    expectTypeOf<Deps<typeof inline>>().toEqualTypeOf<'Cart'>();
  });

  it('adds the services up across parameters', () => {
    const both = translate('both', { count: Cart.count, total: Users.total });
    expectTypeOf<Deps<typeof both>>().toEqualTypeOf<'Cart' | 'Users'>();
  });

  it('compares something: two different readers do not match', () => {
    const pending = translate('box', { box: Users.count.settledValue });
    type Plain = typeof Users.total;
    // @ts-expect-error a plain member owes neither a loading nor an exception
    type _Differs = Expect<SameObligations<typeof pending, Plain>>;
    expectTypeOf(pending).toBeFunction();
  });

  it('keeps the loading state and the exception of a shortcut', () => {
    const direct = Users.count.settledValue;
    const translated = translate('box', { box: Users.count.settledValue });
    expectTypeOf<Codes<typeof direct>>().toEqualTypeOf<'USERS_FORBIDDEN'>();
    expectTypeOf<Sources<typeof direct>>().not.toBeNever();
    type _Same1 = Expect<SameObligations<typeof translated, typeof direct>>;
  });

  it('keeps those of a local settledValue, beside an unknown-yielding one', () => {
    const _fixtures = function* () {
      const local = yield* state('local', 1);
      const users = yield* usersOf();
      const translated = translate('box', { box: users.settledValue });
      const mixed = translate('mixed', {
        count: local,
        box: users.settledValue,
      });
      type Direct = typeof users.settledValue;
      expectTypeOf<Codes<Direct>>().toEqualTypeOf<'USERS_FORBIDDEN'>();
      type _Same2 = Expect<SameObligations<typeof translated, Direct>>;
      type _Same3 = Expect<SameObligations<typeof mixed, Direct>>;
      return div([p(translated)]);
    };
    expectTypeOf<Errors<typeof _fixtures>>().not.toEqualTypeOf<unknown>();
  });

  it('keeps the idle state of a mutation', () => {
    const _fixtures = function* () {
      const save = yield* mutation('save', {
        method: (id: number) => id,
        loader: async ({ params }) => ({ n: params }),
      });
      const translated = translate('box', { box: save.settledValue });
      type Direct = typeof save.settledValue;
      expectTypeOf<Sources<Direct>>().not.toBeNever();
      type _Same4 = Expect<SameObligations<typeof translated, Direct>>;
    };
    expectTypeOf(_fixtures).toBeFunction();
  });

  it('asks the template for the same things, through a catchNode too', () => {
    const _direct = function* () {
      const users = yield* usersOf();
      const doubled = yield* craftComputed('doubled', function* () {
        return (yield* settled(users)).n * 2;
      });
      return div([p(doubled)]);
    };
    const _translated = function* () {
      const users = yield* usersOf();
      const doubled = yield* craftComputed('doubled', function* () {
        return (yield* settled(users)).n * 2;
      });
      return div([p(translate('items', { count: doubled }))]);
    };
    const _inline = function* () {
      const users = yield* usersOf();
      return div([
        p(
          translate('items', {
            count: function* () {
              return (yield* settled(users)).n * 2;
            },
          }),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof _direct>>().not.toEqualTypeOf<unknown>();
    expectTypeOf<Errors<typeof _translated>>().toEqualTypeOf<
      Errors<typeof _direct>
    >();
    expectTypeOf<Errors<typeof _inline>>().toEqualTypeOf<
      Errors<typeof _direct>
    >();

    const _caughtDirect = function* () {
      const users = yield* usersOf();
      return div([
        p(function* () {
          return (yield* settled(users)).n;
        }).pipe(catchNode.exhaustive({ USERS_FORBIDDEN: () => p('no') })),
      ]);
    };
    const _caughtTranslated = function* () {
      const users = yield* usersOf();
      return div([
        p(translate('box', { box: users.settledValue })).pipe(
          catchNode.exhaustive({ USERS_FORBIDDEN: () => p('no') }),
        ),
      ]);
    };
    expectTypeOf<Errors<typeof _caughtTranslated>>().toEqualTypeOf<
      Errors<typeof _caughtDirect>
    >();
  });

  it('keeps them when a computed reads the translation itself', () => {
    const _direct = function* () {
      const users = yield* usersOf();
      const summary = yield* craftComputed('summary', function* () {
        return String((yield* settled(users)).n);
      });
      return div([p(summary)]);
    };
    const _translated = function* () {
      const users = yield* usersOf();
      const summary = yield* craftComputed('summary', function* () {
        return yield* translate('box', { box: users.settledValue })();
      });
      return div([p(summary)]);
    };
    expectTypeOf<Errors<typeof _translated>>().toEqualTypeOf<
      Errors<typeof _direct>
    >();
  });

  it('accepts a component input and refuses a reader of another type', () => {
    /** Never called: these are claims about what compiles. */
    function _fixtures(amount: Input<number>, name: Input<string>) {
      translate('items', { count: amount });
      translate('items', {
        // @ts-expect-error a string input is not a number
        count: name,
      });
      translate('items', {
        // @ts-expect-error a string member is not a number
        count: Cart.label,
      });
    }
    expectTypeOf(_fixtures).toBeFunction();
  });
});
