// @vitest-environment jsdom
import { CraftInjector, craftMethod } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region di-token
import { craftExpose, craftService, state } from '@craft-ts/core';
import {
  button,
  craftComponent,
  withProviders,
  div,
  p,
} from '@craft-ts/component';
import {
  createI18nRuntime,
  defineCatalog,
  defineLocale,
  defineToken,
  msg,
} from '@craft-ts/i18n';

type UnitSystem = 'metric' | 'imperial';

const { Units } = craftService(
  { name: 'Units', providedIn: 'global' },
  function* () {
    yield* state('system', 'metric' as UnitSystem, function* ({ set }) {
      yield* craftMethod('useImperial', () => set('imperial'));
    });
  },
);

// No `format`: the unit does not exist until the service has answered, so the
// token declares a resolver instead of a standalone formatter.
const weight = defineToken({
  name: 'weight',
  kind: 'weight',
  resolveFormatter: function* () {
    const units = yield* Units();
    const unit = (yield* units.system()) === 'imperial' ? 'pound' : 'kilogram';
    return (value: number, context) =>
      new Intl.NumberFormat(context.locale, { style: 'unit', unit }).format(
        unit === 'pound' ? value * 2.20462 : value,
      );
  },
});

const en = defineLocale(
  'en-US',
  defineCatalog({ order: { line: msg`Shipping ${weight}.` } }),
);
const { ShippingLineView, provideShippingLineView } = craftService(
  { name: 'shippingLineView', providedIn: 'toProvide' },
  function* () {
    // Created by the service, not when the module loads: its active locale
    // belongs to this injector, never to every request of a server.
    const runtime = createI18nRuntime({ locales: [en] });
    const units = yield* Units();
    yield* craftExpose('translate', runtime.bind(units.system));
  },
);

const ShippingLine = craftComponent('ShippingLine', () =>
  div([
    p(ShippingLineView.translate('order.line', { weight: 12 })),
    button(
      'imperial',
      {
        type: 'button',
        click: function* () {
          yield* (yield* Units()).system.useImperial();
        },
      },
      'Imperial',
    ),
  ]),
).pipe(withProviders(() => [provideShippingLineView()]));
// #endregion di-token

describe('guide/i18n/tokens.md #di-token', () => {
  it('formats through the unit system resolved from the injector', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const mounted = mountCraftComponent(
      ShippingLine,
      host,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();
    expect(host.textContent).toContain('kg');

    host.querySelector<HTMLButtonElement>('button')?.click();
    CraftTestBed.tick();
    expect(host.textContent).toContain('lb');

    mounted.destroy();
  });
});
