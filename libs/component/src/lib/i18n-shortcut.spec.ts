// @vitest-environment jsdom
/**
 * A translation called through a service shortcut, or through the member a view
 * exposes, rendered: the token's service and the reader parameter are read in
 * the component, and both are followed.
 */
import {
  craftExpose,
  craftMethod,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';
import {
  createI18nRuntime,
  defineLocale,
  defineLocaleLike,
  money,
  msg,
  number,
} from '@craft-ts/i18n';
import { describe, expect, it } from 'vitest';
import { button, craftComponent, div, p } from '../index';
import { renderCraftComponent } from './testing';

const { Currency, provideCurrency } = craftService(
  { name: 'Currency', providedIn: 'toProvide' },
  function* () {
    yield* state('code', 'CHF', function* ({ set }) {
      yield* craftMethod('change', (next: string) => set(next));
    });
  },
);
const { Cart } = craftService(
  { name: 'Cart', providedIn: 'global' },
  function* () {
    yield* state('count', 1, function* ({ set }) {
      yield* craftMethod('fill', () => set(3));
    });
  },
);

const count = number('count');
const amount = money('amount', function* () {
  return { currency: yield* Currency.code() };
});
const en = defineLocale('en-US', { line: msg`${count} for ${amount}` });
const fr = defineLocaleLike(en, 'fr-FR', {
  line: msg`${count} pour ${amount}`,
});

const { I18n } = craftService(
  { name: 'I18n', providedIn: 'global' },
  function* () {
    const runtime = createI18nRuntime({ locales: [en, fr] });
    const language = yield* state('language', 'en-US', function* ({ set }) {
      yield* craftMethod('french', function* () {
        runtime.setLocale('fr-FR');
        yield* set('fr-FR');
      });
    });
    yield* craftExpose('translate', runtime.bind(language));
  },
);
const { View } = craftService(
  { name: 'View', providedIn: 'global' },
  function* () {
    yield* craftExpose('translate', I18n.translate);
  },
);

const Page = craftComponent('ShortcutPage', () =>
  div([
    p(
      { class: 'service' },
      I18n.translate('line', { count: Cart.count, amount: 4 }),
    ),
    p(
      { class: 'view' },
      View.translate('line', { count: Cart.count, amount: 4 }),
    ),
    button({ id: 'fill', click: Cart.count.fill }, 'fill'),
    button(
      {
        id: 'dollar',
        *click() {
          yield* Currency.code.change('USD');
        },
      },
      'dollar',
    ),
    button(
      {
        id: 'french',
        *click() {
          yield* I18n.language.french();
        },
      },
      'french',
    ),
  ]),
);

describe('a translation called through a shortcut', () => {
  it('renders and follows the parameter, the token and the language', async () => {
    const Provided = Page.pipe(withProviders(() => [provideCurrency()]));
    const view = await renderCraftComponent(Provided);
    const texts = () =>
      ['service', 'view'].map((name) =>
        view.element
          .querySelector(`.${name}`)
          ?.textContent?.replace(/[\u00a0\u202f]/g, ' '),
      );
    const click = async (id: string) => {
      view.element.querySelector<HTMLButtonElement>(`#${id}`)?.click();
      await view.flush();
    };
    expect(texts()).toEqual(['1 for CHF 4.00', '1 for CHF 4.00']);
    await click('fill');
    expect(texts()).toEqual(['3 for CHF 4.00', '3 for CHF 4.00']);
    await click('dollar');
    expect(texts()).toEqual(['3 for $4.00', '3 for $4.00']);
    await click('french');
    expect(texts()).toEqual(['3 pour 4,00 $US', '3 pour 4,00 $US']);
  });

  it('fails without the provider the types ask for', async () => {
    await expect(
      (async () => {
        // @ts-expect-error `Currency` has no provider
        await renderCraftComponent(Page);
      })(),
    ).rejects.toThrow(/Currency/);
  });
});
