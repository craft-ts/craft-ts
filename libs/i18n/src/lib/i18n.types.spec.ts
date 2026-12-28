/**
 * The four guarantees `@craft-ts/i18n` advertises, proved at the type level.
 *
 * They are all compile-time claims, so a runtime assertion cannot check them:
 * every one of them is a `@ts-expect-error` that must stay red, plus an
 * `Expect<Equal<…>>` pinning the type it produces when it is green.
 *
 * This file is only meaningful under
 * `node tools/tsc.mjs -p libs/i18n/tsconfig.spec.json --noEmit`, which is what
 * `nx run craft-ts-i18n:typecheck-spec` runs. Vitest erases types; it would
 * report every fixture below as passing whatever the compiler thought.
 *
 * Falsifiability: each `@ts-expect-error` was confirmed to turn into an
 * "Unused '@ts-expect-error' directive" when the guarantee it names is removed.
 */
import { describe, expect, it } from 'vitest';
import type { Equal, Expect } from 'test-type';
import { craftService, state } from '@craft-ts/core';
import type {
  ComponentDepsOf,
  GetDeps,
  RouteCheckedDI,
  ServiceTrackingMetadata,
  ServiceYieldRequest,
} from '@craft-ts/core';
import {
  createI18nRuntime,
  defineCatalog,
  defineLocale,
  defineLocaleLike,
  money,
  msg,
  number,
  plural,
  dateLong,
  type StaticTranslationKey,
  type TokenSchema,
  type TranslationKey,
  type TranslationDependencies,
  type TranslationParams,
} from '../index';

const count = number('count');
const amount = money('amount', undefined, { currency: 'EUR' });
type ClientCurrencyRequest = ServiceYieldRequest<
  'toProvide',
  { readonly code: 'CHF' },
  ServiceTrackingMetadata<
    'ClientCurrency',
    'toProvide',
    { readonly code: 'CHF' },
    never
  >
>;
declare const ClientCurrency: () => Generator<
  ClientCurrencyRequest,
  { readonly code: 'CHF' },
  unknown
>;
const clientAmount = money('clientAmount', function* () {
  const currency = yield* ClientCurrency();
  return {
    currency: currency.code,
    minimumFractionDigits: 2,
  };
});

const enCatalog = defineCatalog({
  order: {
    total: msg`Order total ${amount}.`,
    heading: msg`Your order`,
    items: plural(count, {
      one: msg`${count} item is in the order.`,
      other: msg`${count} items are in the order.`,
    }),
  },
});

const en = defineLocale('en-US', enCatalog);
const fr = defineLocaleLike(en, 'fr-FR', {
  order: {
    total: msg`Total de la commande : ${amount}.`,
    heading: msg`Votre commande`,
    items: plural(count, {
      one: msg`${count} article est dans la commande.`,
      many: msg`${count} articles sont dans la commande.`,
      other: msg`${count} articles sont dans la commande.`,
    }),
  },
});

const locales = [en, fr] as const;
const runtime = createI18nRuntime({ locales, defaultLocale: 'en-US' });

const diLocale = defineLocale(
  'en-US',
  defineCatalog({
    order: msg`Order total ${clientAmount}.`,
  }),
);
const diRuntime = createI18nRuntime({ locales: [diLocale] });
const diTranslate = diRuntime.bind(function* () {
  return;
});
const _diReader = diTranslate('order', { clientAmount: 1234.5 });
type DiReaderDeps = ComponentDepsOf<typeof _diReader>;

// ─── 1a. a parameter may be a Craft reader ──────────────────────────────────

const { Cart } = craftService(
  { name: 'Cart', providedIn: 'toProvide' },
  function* () {
    yield* state('count', 1);
    yield* state('label', 'one');
  },
);

const readerLocale = defineLocale('en-US', {
  plain: msg`${count} items`,
  priced: msg`${count} items for ${clientAmount}`,
});
const readerRuntime = createI18nRuntime({ locales: [readerLocale] });
const readerTranslate = readerRuntime.bind(function* () {
  return;
});

const _plainReader = readerTranslate('plain', { count: Cart.count });
type _ReaderParameterIsADependency = Expect<
  Equal<keyof ComponentDepsOf<typeof _plainReader>, 'Cart'>
>;

const _pricedReader = readerTranslate('priced', {
  count: Cart.count,
  clientAmount: 2,
});
type PricedComponentDeps = GetDeps<{
  deps: ComponentDepsOf<typeof _pricedReader>;
  provided: Record<never, never>;
  publicProperties: Record<never, never>;
}>;
type _BothProvidersAreAsked = Expect<
  Equal<keyof ComponentDepsOf<typeof _pricedReader>, 'Cart' | 'ClientCurrency'>
>;
type _RouteReportsBothMissingProviders = Expect<
  Equal<
    RouteCheckedDI<PricedComponentDeps, never, never, 'translation'>[number],
    | 'Missing provider for the Cart service in translation. Fix: withProviders(() => [provideCart()])'
    | 'Missing provider for the ClientCurrency service in translation. Fix: withProviders(() => [provideClientCurrency()])'
  >
>;

/** Never called. */
export function* _readerParameterFixtures() {
  const local = yield* state('local', 1);
  const word = yield* state('word', 'one');

  readerTranslate('plain', { count: local });
  readerTranslate('priced', { count: Cart.count, clientAmount: local });
  readerTranslate('plain', {
    count: function* () {
      return yield* Cart.count();
    },
  });

  readerTranslate('plain', {
    // @ts-expect-error a reader of a string is not a number
    count: word,
  });
  readerTranslate('plain', {
    // @ts-expect-error a string member is not a number
    count: Cart.label,
  });
  readerTranslate('plain', {
    // @ts-expect-error an inline reader of a string is not a number
    count: function* () {
      return yield* word();
    },
  });
  // @ts-expect-error the parameter stays required
  readerTranslate('plain', {});
  // @ts-expect-error the message needs its parameters
  readerTranslate('plain');
  readerTranslate('plain', {
    count: Cart.count,
    // @ts-expect-error a parameter the message does not have
    total: Cart.count,
  });
  // @ts-expect-error an unknown key
  readerTranslate('unknown', { count: Cart.count });
  // @ts-expect-error `t` is synchronous and reads no reader
  readerRuntime.t('plain', { count: local });
  // @ts-expect-error neither does `translate`
  readerRuntime.translate('plain', { count: Cart.count });
}

// ─── 1. the key set is a closed union ───────────────────────────────────────

type Keys = TranslationKey<(typeof locales)[number]>;
type _KeysAreClosed = Expect<
  Equal<Keys, 'order.total' | 'order.heading' | 'order.items'>
>;

type _TranslationDependenciesAreInferred = Expect<
  Equal<
    keyof TranslationDependencies<typeof diLocale, 'order'>,
    'ClientCurrency'
  >
>;
type _ReaderCarriesDependencies = Expect<
  Equal<keyof DiReaderDeps, 'ClientCurrency'>
>;
type DiComponentDeps = GetDeps<{
  deps: DiReaderDeps;
  provided: Record<never, never>;
  publicProperties: Record<never, never>;
}>;
type _MissingProviderFailsAtRouteBoundary = Expect<
  Equal<
    RouteCheckedDI<DiComponentDeps, never, never, 'translation'>,
    [
      'Missing provider for the ClientCurrency service in translation. Fix: withProviders(() => [provideClientCurrency()])',
    ]
  >
>;

// ─── 1b. `t` only accepts the keys it can actually render ───────────────────

type _DiKeyIsNotAStaticKey = Expect<
  Equal<StaticTranslationKey<typeof diLocale>, never>
>;
type _StaticKeysStayAvailable = Expect<
  Equal<StaticTranslationKey<(typeof locales)[number]>, Keys>
>;

/** Never called: `t` has no injection context, so a DI key is not one of its keys. */
export function _tRejectsADependentKey(): void {
  // @ts-expect-error `order` resolves ClientCurrency; it needs a bound translator.
  diRuntime.t('order', { clientAmount: 1234.5 });
}

// ─── 1c. a schema declares what the call site passes ────────────────────────

declare const isoDate: TokenSchema<Date, string>;

/** Never called: the catalogue below exists for its type only. */
function _schemaCatalogue() {
  const placedAt = dateLong('placedAt', isoDate);
  return defineLocale('en-US', { order: msg`Placed on ${placedAt}.` });
}
type SchemaLocale = ReturnType<typeof _schemaCatalogue>;

type _SchemaInputIsTheParameterType = Expect<
  Equal<TranslationParams<SchemaLocale, 'order'>, { placedAt: string }>
>;
type _SchemaTokenCarriesNoDependency = Expect<
  Equal<keyof TranslationDependencies<SchemaLocale, 'order'>, never>
>;

/**
 * Never called.
 *
 * Every fixture below is a compile-time claim, and several of them would throw
 * at run time if they executed — `defineLocale` validates, `t` rejects an
 * unknown key. Keeping them inside a function nobody calls is what lets the
 * same file be both a `tsc` fixture and a Vitest module.
 */
export function _typeFixtures(): void {
  // @ts-expect-error 'order.totl' is not a key of the catalogue
  runtime.t('order.totl', { amount: 1 });

  // @ts-expect-error a group is not a message; only leaves are keys
  runtime.t('order');

  // ─── 2. parameters are typed by their token ─────────────────────────────────

  type TotalParams = TranslationParams<(typeof locales)[number], 'order.total'>;
  type _TotalParamsAreTyped = Expect<Equal<TotalParams, { amount: number }>>;

  // @ts-expect-error a currency amount is a number, not a Date
  runtime.t('order.total', { amount: new Date() });

  // @ts-expect-error the parameter is named by its token; 'total' is not it
  runtime.t('order.total', { total: 1234.5 });

  // @ts-expect-error a message with parameters cannot be called without them
  runtime.t('order.total');

  // ─── 3. a locale must have the same keys and the same parameters ────────────

  defineLocaleLike(en, 'fr-FR', {
    // @ts-expect-error 'order.heading' is missing, so the catalogue is not
    // compatible with the reference locale
    order: {
      total: msg`Total de la commande : ${amount}.`,
      items: plural(count, {
        one: msg`${count} article est dans la commande.`,
        many: msg`${count} articles sont dans la commande.`,
        other: msg`${count} articles sont dans la commande.`,
      }),
    },
  });

  defineLocaleLike(en, 'fr-FR', {
    order: {
      // @ts-expect-error the reference message has no parameter of this name
      total: msg`Total de la commande : ${count}.`,
      heading: msg`Votre commande`,
      items: plural(count, {
        one: msg`${count} article est dans la commande.`,
        many: msg`${count} articles sont dans la commande.`,
        other: msg`${count} articles sont dans la commande.`,
      }),
    },
  });

  // ─── 4. a plural must carry every category its locale requires ──────────────

  // French needs `one`, `many` and `other`.
  defineLocale('fr-FR', {
    items: plural(count, {
      one: msg`${count} article.`,
      many: msg`${count} articles.`,
      other: msg`${count} articles.`,
    }),
  });

  defineLocale('pl-PL', {
    // @ts-expect-error Polish also requires 'few' and 'many'
    items: plural(count, {
      one: msg`${count} pozycja.`,
      other: msg`${count} pozycji.`,
    }),
  });
}

describe('the i18n contract, at the type level', () => {
  it('is proved by the compiler, not by this assertion', () => {
    // The four fixtures above are the test. This keeps the file a valid Vitest
    // module so it runs in the same suite, and pins the runtime side of the
    // key set at the same time.
    expect(runtime.t('order.heading')).toBe('Your order');
    expect(runtime.t('order.items', { count: 1 })).toBe(
      '1 item is in the order.',
    );
    expect(fr.id).toBe('fr-FR');
  });

  it('refuses an incomplete plural at runtime as well', () => {
    expect(() =>
      defineLocale('pl-PL', {
        items: plural(count, {
          one: msg`${count} pozycja.`,
          other: msg`${count} pozycji.`,
        }),
      } as never),
    ).toThrow('plural category');
  });
});
