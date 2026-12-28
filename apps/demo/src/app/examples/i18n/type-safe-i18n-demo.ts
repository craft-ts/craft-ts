import { withProviders, craftExpose, craftService } from '@craft-ts/core';
import {
  button,
  craftComponent,
  div,
  heading,
  label,
  option,
  p,
  section,
  select,
  span,
  strong,
} from '@craft-ts/component';
import { buttonUi } from '@craft-ts/ui/style';
import {
  ClientCurrency,
  provideClientCurrency,
  provideClientUnits,
} from './i18n.service';
import { I18n } from './i18n-runtime.service';
import { DemoCart, provideDemoCart } from './demo-cart.service';
import { example } from '../shared/example.style';

type DemoClientId = 'acme' | 'globex';

function clientIdOf(value: string): DemoClientId {
  return value === 'globex' ? 'globex' : 'acme';
}

const ORDER_DATE = new Date('2026-08-25T14:30:00Z');
const LAST_SYNC_DAYS = -2;

export const { TypeSafeI18nDemoView, provideTypeSafeI18nDemoView } =
  craftService(
    { name: 'typeSafeI18nDemoView', providedIn: 'toProvide' },
    function* () {
      yield* I18n.language();
      yield* craftExpose('translate', I18n.translate);
      yield* ClientCurrency();
    },
  );

export const TypeSafeI18nDemo = craftComponent('TypeSafeI18nDemo', () =>
  section({ class: example.page, 'aria-labelledby': 'i18n-title' }, [
    div({ class: example.stack }, [
      heading(
        {
          class: example.title,
          id: 'i18n-title',
          'aria-label': I18n.translate('page.title'),
        },
        TypeSafeI18nDemoView.translate('page.title'),
      ),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        TypeSafeI18nDemoView.translate('page.intro'),
      ),
    ]),
    div({ class: example.toolbar }, [
      label(
        { class: example.label, htmlFor: 'i18n-language' },
        TypeSafeI18nDemoView.translate('page.language'),
      ),
      select(
        'i18n-language',
        {
          class: example.select,
          id: 'i18n-language',
          value: TypeSafeI18nDemoView.language,
          'aria-label': 'Language',
          *change(event) {
            yield* TypeSafeI18nDemoView.language.change(
              event.currentTarget.value,
            );
          },
        },
        [
          option({ value: 'en-US' }, 'English'),
          option({ value: 'fr-FR' }, 'Français'),
        ],
      ),
      label({ class: example.label, htmlFor: 'i18n-client' }, 'Client'),
      select(
        'i18n-client',
        {
          class: example.select,
          id: 'i18n-client',
          value: TypeSafeI18nDemoView.clientCurrency.client,
          'aria-label': 'Client',
          *change(event) {
            yield* TypeSafeI18nDemoView.clientCurrency.client.changeClient(
              clientIdOf(event.currentTarget.value),
            );
          },
        },
        [
          option({ value: 'acme' }, 'Acme · CHF'),
          option({ value: 'globex' }, 'Globex · USD'),
        ],
      ),
    ]),
    div({ class: example.tiles }, [
      div({ class: example.box }, [
        strong({ class: example.label }, 'Money + date'),
        p(
          TypeSafeI18nDemoView.translate('page.order', {
            amount: 1234567.89,
            // The schema turns this ISO string into the `Date` the formatter
            // wants, so the call site never builds one.
            placedAt: '2026-08-25T14:30:00Z',
            weight: 12.4,
          }),
        ),
      ]),
      div({ class: example.box }, [
        strong({ class: example.label }, 'Plural + fraction'),
        p(TypeSafeI18nDemoView.translate('page.items', { count: 1.5 })),
        p(TypeSafeI18nDemoView.translate('page.items', { count: 1 })),
      ]),
      div({ class: example.box }, [
        strong({ class: example.label }, 'Reactive parameter'),
        p(
          { id: 'i18n-cart' },
          TypeSafeI18nDemoView.translate('page.cart', {
            count: DemoCart.count,
          }),
        ),
        button(
          'i18n-add',
          {
            class: buttonUi.root,
            id: 'i18n-add',
            type: 'button',
            click: DemoCart.count.add,
          },
          TypeSafeI18nDemoView.translate('page.addToCart'),
        ),
      ]),
      div({ class: example.box }, [
        strong({ class: example.label }, 'Custom token'),
        p(TypeSafeI18nDemoView.translate('page.status', { status: 'paid' })),
        p(TypeSafeI18nDemoView.translate('page.custom')),
      ]),
      div({ class: example.box }, [
        strong({ class: example.label }, 'Number profiles'),
        p(
          TypeSafeI18nDemoView.translate('page.metrics', {
            revenue: 1234567,
            visitors: 98765,
            rate: 0.27523334,
          }),
        ),
      ]),
      div({ class: example.box }, [
        strong({ class: example.label }, 'Date profiles'),
        p(
          TypeSafeI18nDemoView.translate('page.dates', {
            shortDate: ORDER_DATE,
            timestamp: ORDER_DATE,
          }),
        ),
      ]),
      div({ class: example.box }, [
        strong({ class: example.label }, 'Relative time'),
        p(
          TypeSafeI18nDemoView.translate('page.relative', {
            daysAgo: LAST_SYNC_DAYS,
          }),
        ),
      ]),
    ]),
    div({ class: example.note }, [
      span(TypeSafeI18nDemoView.translate('page.custom')),
    ]),
  ]),
).pipe(
  withProviders(() => [
    provideTypeSafeI18nDemoView(),
    provideClientCurrency(),
    provideClientUnits(),
    provideDemoCart(),
  ]),
);

export default TypeSafeI18nDemo;
