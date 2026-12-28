// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { craftComponent, mountCraftComponent, p } from '@craft-ts/component';
import type {
  ComponentDepsOf,
  GetServiceDependencies,
  RouteCheckedDI,
} from '@craft-ts/core';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Equal, Expect } from 'test-type';
import TypeSafeI18nDemo from './type-safe-i18n-demo';
import { I18n } from './i18n-runtime.service';
import type {
  ClientCurrency,
  DemoOrderTranslationDependencies,
} from './i18n.service';

// `page.order` formats money through `ClientCurrency` and a weight through
// `ClientUnits`; both travel with the message.
type _TranslationDependencyIsInferred = Expect<
  Equal<
    keyof DemoOrderTranslationDependencies,
    'ClientCurrency' | 'ClientUnits'
  >
>;
type _TranslationUsesClientCurrencyContract = Expect<
  Equal<
    DemoOrderTranslationDependencies['ClientCurrency'],
    GetServiceDependencies<typeof ClientCurrency>
  >
>;

const ORDER_PARAMS = {
  amount: 1234.5,
  placedAt: '2026-08-25T14:30:00Z',
  weight: 12.4,
} as const;

const _BrokenI18nDemo = craftComponent('BrokenI18nDemo', function* () {
  const { translate } = yield* I18n();
  return p(translate('page.order', { ...ORDER_PARAMS }));
});

type _MissingTranslationProviderIsReported = Expect<
  Equal<
    RouteCheckedDI<
      ComponentDepsOf<typeof _BrokenI18nDemo>,
      'I18n',
      never,
      'the i18n demo without its local providers'
    >,
    [
      'Missing provider for the ClientCurrency service in the i18n demo without its local providers. Fix: withProviders(() => [provideClientCurrency()])',
      'Missing provider for the ClientUnits service in the i18n demo without its local providers. Fix: withProviders(() => [provideClientUnits()])',
    ]
  >
>;

// The same translation bound to an attribute must be checked the same way.
const _BrokenAttributeDemo = craftComponent(
  'BrokenAttributeDemo',
  function* () {
    const { translate } = yield* I18n();
    return p({ title: translate('page.order', { ...ORDER_PARAMS }) }, 'order');
  },
);

type _MissingProviderIsReportedFromAnAttribute = Expect<
  Equal<
    RouteCheckedDI<
      ComponentDepsOf<typeof _BrokenAttributeDemo>,
      'I18n',
      never,
      'an attribute binding'
    >,
    [
      'Missing provider for the ClientCurrency service in an attribute binding. Fix: withProviders(() => [provideClientCurrency()])',
      'Missing provider for the ClientUnits service in an attribute binding. Fix: withProviders(() => [provideClientUnits()])',
    ]
  >
>;
type _DemoProviderSatisfiesTranslationDependency = Expect<
  Equal<RouteCheckedDI<ComponentDepsOf<typeof TypeSafeI18nDemo>, 'I18n'>, true>
>;

describe('TypeSafeI18nDemo', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    document.documentElement.lang = '';
  });

  it('switches every translated value and updates the document language', () => {
    const host = document.createElement('div');
    const secondHost = document.createElement('div');
    document.body.append(host, secondHost);
    const mounted = mountCraftComponent(
      TypeSafeI18nDemo,
      host,
      CraftTestBed.inject(CraftInjector),
    );
    const secondMounted = mountCraftComponent(
      TypeSafeI18nDemo,
      secondHost,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();

    expect(host.textContent).toContain('Type-safe i18n playground');
    expect(host.textContent).toContain('1.5 items are in the order.');
    expect(host.textContent).toContain('CHF');
    // The weight token resolves the client's unit system…
    expect(host.textContent).toContain('kg');
    // …and the date token received an ISO string that its schema parsed.
    expect(host.textContent).toContain('August 25, 2026');

    const language = host.querySelector<HTMLSelectElement>('#i18n-language');
    expect(language).not.toBeNull();
    if (language) {
      language.value = 'fr-FR';
      language.dispatchEvent(new Event('change', { bubbles: true }));
    }
    CraftTestBed.tick();

    expect(host.textContent).toContain('Démonstration de l’i18n typée');
    expect(secondHost.textContent).toContain('Démonstration de l’i18n typée');
    expect(host.textContent).toContain('1,5 article est dans la commande.');
    expect(host.textContent).toContain('Payée');
    expect(document.documentElement.lang).toBe('fr-FR');

    const cart = () => host.querySelector('#i18n-cart')?.textContent;
    expect(cart()).toBe('Votre panier contient 1 article.');
    host.querySelector<HTMLButtonElement>('#i18n-add')?.click();
    CraftTestBed.tick();
    expect(cart()).toBe('Votre panier contient 2 articles.');

    const client = host.querySelector<HTMLSelectElement>('#i18n-client');
    expect(client).not.toBeNull();
    if (client) {
      client.value = 'globex';
      client.dispatchEvent(new Event('change', { bubbles: true }));
    }
    CraftTestBed.tick();

    expect(host.textContent).toContain('$US');
    expect(host.textContent).toContain('lb');
    expect(secondHost.textContent).toContain('CHF');
    expect(secondHost.textContent).toContain('kg');

    mounted.destroy();
    secondMounted.destroy();
  });
});
