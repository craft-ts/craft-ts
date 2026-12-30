/**
 * `I18n.translate(...)`, the shortcut an application writes, is checked like the
 * translator it calls: same parameters, same services, same loading states and
 * exceptions. So is the member a view exposes with `craftExpose`.
 *
 * Only `tsc` reads this file (`nx run craft-ts-component:typecheck-spec`);
 * Vitest erases the types.
 *
 * Falsifiability: without the `ShortcutSignature` of `ReactiveTranslator` the
 * parameters and the obligations turn red; without `ReturnedReader` in
 * `render/vnode.ts` the obligations alone do.
 */
import {
  craftException,
  craftExpose,
  craftService,
  craftSignal as signal,
  query,
  state,
  withProviders,
} from '@craft-ts/core';
import type { ComponentDepsOf, RouteCheckedDI } from '@craft-ts/core';
import {
  createI18nRuntime,
  defineLocale,
  defineToken,
  money,
  msg,
  number,
} from '@craft-ts/i18n';
import { describe, expectTypeOf, it } from 'vitest';
import { catchNode, craftComponent, div, p } from '../index';
import type { Input } from '../index';
import type { ComponentTemplateErrors } from './component';
import type {
  CraftNodeChildrenAsyncSources,
  CraftNodeChildrenDependencies,
  CraftNodeChildrenSettledExceptions,
} from './render/vnode';

const userId = signal('a');

const { Currency, provideCurrency } = craftService(
  { name: 'Currency', providedIn: 'toProvide' },
  function* () {
    yield* state('code', 'EUR');
  },
);
const { Cart, provideCart } = craftService(
  { name: 'Cart', providedIn: 'toProvide' },
  function* () {
    yield* state('count', 1);
    yield* state('label', 'two');
  },
);
const { Users } = craftService(
  { name: 'Users', providedIn: 'global' },
  function* () {
    yield* query('count', {
      params: () => userId(),
      loader: async ({ params }) =>
        params === 'x' ? craftException({ _tag: 'USERS_FORBIDDEN' }) : { n: 1 },
    });
  },
);

const count = number('count');
const amount = money('amount', function* () {
  return { currency: yield* Currency.code() };
});
const box = defineToken({
  name: 'box',
  kind: 'box',
  format: (value: { readonly n: number }) => String(value.n),
});
const en = defineLocale('en-US', {
  plain: msg`plain`,
  items: msg`${count} items`,
  total: msg`${amount}`,
  box: msg`${box}`,
});
const runtime = createI18nRuntime({ locales: [en] });
const translate = runtime.bind(function* () {
  return;
});

const { I18n } = craftService(
  { name: 'I18n', providedIn: 'global' },
  function* () {
    const language = yield* state('language', 'en-US');
    yield* craftExpose('translate', runtime.bind(language));
  },
);
const { View } = craftService(
  { name: 'View', providedIn: 'global' },
  function* () {
    yield* craftExpose('translate', I18n.translate);
  },
);

type Checked<Component> = RouteCheckedDI<
  ComponentDepsOf<Component>,
  'I18n' | 'View' | 'Users'
>;
type Missing<Service extends string> = [
  `Missing provider for the ${Service} service in this component. Fix: withProviders(() => [provide${Service}()])`,
];
type Errors<Template> = ComponentTemplateErrors<Template>;
type Deps<Value> = keyof CraftNodeChildrenDependencies<Value>;
type Sources<Value> = CraftNodeChildrenAsyncSources<Value>;
type Codes<Value> = CraftNodeChildrenSettledExceptions<Value>;

describe('the parameters of a translation shortcut', () => {
  it('are those of the message, through the service', () => {
    /** Never called: these are claims about what compiles. */
    function _fixtures() {
      I18n.translate('plain');
      I18n.translate('items', { count: 1 });
      I18n.translate('items', { count: Cart.count });
      I18n.translate('items', {
        // @ts-expect-error `count` is a number
        count: 'one',
      });
      I18n.translate('items', {
        // @ts-expect-error a string member is not a number
        count: Cart.label,
      });
      // @ts-expect-error `count` is missing
      I18n.translate('items', {});
      // @ts-expect-error the parameters are missing
      I18n.translate('items');
      I18n.translate('items', {
        count: 1,
        // @ts-expect-error the message has no `extra`
        extra: 1,
      });
      // @ts-expect-error unknown key
      I18n.translate('unknown');
    }
    expectTypeOf(_fixtures).toBeFunction();
  });

  it('are those of the message, through a view that exposes it', () => {
    /** Never called: these are claims about what compiles. */
    function _fixtures() {
      View.translate('plain');
      View.translate('items', { count: Cart.count });
      View.translate('items', {
        // @ts-expect-error `count` is a number
        count: 'one',
      });
      // @ts-expect-error `count` is missing
      View.translate('items', {});
      // @ts-expect-error the parameters are missing
      View.translate('items');
      View.translate('items', {
        count: 1,
        // @ts-expect-error the message has no `extra`
        extra: 1,
      });
      // @ts-expect-error unknown key
      View.translate('unknown');
    }
    expectTypeOf(_fixtures).toBeFunction();
  });
});

describe('the services of a translation shortcut', () => {
  it('of a token are asked by the route', () => {
    const _service = craftComponent('ServiceToken', () =>
      p(I18n.translate('total', { amount: 1 })),
    );
    const _view = craftComponent('ViewToken', () =>
      p(View.translate('total', { amount: 1 })),
    );
    const _attribute = craftComponent('AttributeToken', () =>
      p({ title: I18n.translate('total', { amount: 1 }) }, 'x'),
    );
    const _provided = _service.pipe(withProviders(() => [provideCurrency()]));
    expectTypeOf<Checked<typeof _service>>().toEqualTypeOf<
      Missing<'Currency'>
    >();
    expectTypeOf<Checked<typeof _view>>().toEqualTypeOf<Missing<'Currency'>>();
    expectTypeOf<Checked<typeof _attribute>>().toEqualTypeOf<
      Missing<'Currency'>
    >();
    expectTypeOf<Checked<typeof _provided>>().toEqualTypeOf<true>();
  });

  it('of a reader parameter are asked by the route', () => {
    const _service = craftComponent('ServiceReader', () =>
      p(I18n.translate('items', { count: Cart.count })),
    );
    const _view = craftComponent('ViewReader', () =>
      p(View.translate('items', { count: Cart.count })),
    );
    const _provided = _view.pipe(withProviders(() => [provideCart()]));
    expectTypeOf<Checked<typeof _service>>().toEqualTypeOf<Missing<'Cart'>>();
    expectTypeOf<Checked<typeof _view>>().toEqualTypeOf<Missing<'Cart'>>();
    expectTypeOf<Checked<typeof _provided>>().toEqualTypeOf<true>();
  });

  it('are asked for a translation given as a component input too', () => {
    const Label = craftComponent(
      'Label',
      (inputs: { readonly text: Input<string> }) => p(inputs.text),
    );
    const _token = craftComponent('InputToken', () =>
      Label({ text: I18n.translate('total', { amount: 1 }) }),
    );
    const _reader = craftComponent('InputReader', () =>
      Label({ text: View.translate('items', { count: Cart.count }) }),
    );
    const _plain = craftComponent('InputPlain', () =>
      Label({ text: I18n.translate('plain') }),
    );
    expectTypeOf<Checked<typeof _token>>().toEqualTypeOf<Missing<'Currency'>>();
    expectTypeOf<Checked<typeof _reader>>().toEqualTypeOf<Missing<'Cart'>>();
    expectTypeOf<Checked<typeof _plain>>().toEqualTypeOf<true>();
  });

  it('are the service itself and those of this message only', () => {
    const _calls = () => ({
      plain: I18n.translate('plain'),
      token: I18n.translate('total', { amount: 1 }),
      view: View.translate('items', { count: Cart.count }),
    });
    type Calls = ReturnType<typeof _calls>;
    expectTypeOf<Deps<Calls['plain']>>().toEqualTypeOf<'I18n'>();
    expectTypeOf<Deps<Calls['token']>>().toEqualTypeOf<'I18n' | 'Currency'>();
    expectTypeOf<Deps<Calls['view']>>().toEqualTypeOf<'View' | 'Cart'>();
  });

  it('do not erase those of a shortcut that returns no reader', () => {
    const _plain = craftComponent('PlainShortcut', () => p(Cart.count()));
    expectTypeOf<Checked<typeof _plain>>().toEqualTypeOf<Missing<'Cart'>>();
  });
});

describe('the loading states and exceptions of a translation shortcut', () => {
  it('are those of the direct translation', () => {
    const _direct = () => translate('box', { box: Users.count.settledValue });
    const _shortcut = () =>
      I18n.translate('box', { box: Users.count.settledValue });
    const _view = () =>
      View.translate('box', { box: Users.count.settledValue });
    type Direct = ReturnType<typeof _direct>;
    type Shortcut = ReturnType<typeof _shortcut>;
    type Exposed = ReturnType<typeof _view>;
    expectTypeOf<Codes<Shortcut>>().toEqualTypeOf<'USERS_FORBIDDEN'>();
    expectTypeOf<Codes<Exposed>>().toEqualTypeOf<'USERS_FORBIDDEN'>();
    expectTypeOf<Sources<Direct>>().not.toBeNever();
    expectTypeOf<Sources<Shortcut>>().toEqualTypeOf<Sources<Direct>>();
    expectTypeOf<Sources<Exposed>>().toEqualTypeOf<Sources<Direct>>();
  });

  it('are asked by the template, and answered by a catchNode', () => {
    const _direct = () =>
      div([p(translate('box', { box: Users.count.settledValue }))]);
    const _shortcut = () =>
      div([p(I18n.translate('box', { box: Users.count.settledValue }))]);
    const _caughtDirect = () =>
      div([
        p(translate('box', { box: Users.count.settledValue })).pipe(
          catchNode.exhaustive({ USERS_FORBIDDEN: () => p('no') }),
        ),
      ]);
    const _caughtShortcut = () =>
      div([
        p(I18n.translate('box', { box: Users.count.settledValue })).pipe(
          catchNode.exhaustive({ USERS_FORBIDDEN: () => p('no') }),
        ),
      ]);
    expectTypeOf<Errors<typeof _direct>>().not.toEqualTypeOf<unknown>();
    expectTypeOf<Errors<typeof _shortcut>>().toEqualTypeOf<
      Errors<typeof _direct>
    >();
    expectTypeOf<Errors<typeof _caughtShortcut>>().toEqualTypeOf<
      Errors<typeof _caughtDirect>
    >();
    expectTypeOf<Errors<typeof _caughtShortcut>>().not.toEqualTypeOf<
      Errors<typeof _shortcut>
    >();
  });
});
