// @vitest-environment jsdom
import {
  abstract,
  craftComputed,
  craftException,
  craftService,
  query,
  settled,
  withProviders,
} from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  customElement,
  div,
  hydrateCraft,
  p,
  provideCraftRootComponent,
  renderCraft,
  span,
  type Input,
} from '../index';

const { HostCart } = craftService(
  { name: 'HostCart', providedIn: 'global' },
  function* () {
    const cart = yield* query('cart', {
      params: () => true as const,
      loader: async (): Promise<string> => 'cart',
    });
    yield* craftComputed('label', function* () {
      return yield* settled(cart);
    });
  },
);

describe('customElement as the root of a component', () => {
  afterEach(() => document.body.replaceChildren());

  it('wears the host properties of the caller and is reused by hydration', async () => {
    const click = vi.fn();
    const Icon = craftComponent(
      'HostIcon',
      (inputs: { label: Input<string> }) =>
        customElement('app-icon', { class: 'own', 'data-size': 'small' }, [
          span(inputs.label),
          span('second'),
        ]),
    );
    const App = craftComponent('HostIconApp', () =>
      div([
        Icon({
          label: function* () {
            return 'first';
          },
          class: 'caller',
          'data-testid': 'icon',
          click,
        }),
      ]),
    );
    const config = { providers: [provideCraftRootComponent(App)] };

    const { html } = await renderCraft({ config });
    document.body.innerHTML = html;
    const served = document.querySelector<HTMLElement>('app-icon')!;
    expect(served.className).toBe('own caller');
    expect(served.dataset['size']).toBe('small');
    expect(served.dataset['testid']).toBe('icon');
    expect(served.textContent).toBe('firstsecond');

    const app = hydrateCraft({ config });
    await app.ready;
    served.click();
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector('app-icon')).toBe(served);
    expect(document.querySelectorAll('app-icon')).toHaveLength(1);
    app.destroy();
  });

  it('keeps the checks an element helper applies to its children', () => {
    // @ts-expect-error — the async source has no pending state.
    craftComponent('HostCartInDiv', function* () {
      const { label } = yield* HostCart();
      return div([
        span(function* () {
          return String(yield* label());
        }),
      ]);
    });
    // @ts-expect-error — same refusal under a custom element.
    craftComponent('HostCartInCustomElement', function* () {
      const { label } = yield* HostCart();
      return customElement('app-cart', [
        span(function* () {
          return String(yield* label());
        }),
      ]);
    });

    const noAccess = craftException({ _tag: 'NO_ACCESS' });
    const { HostData, provideHostData } = craftService(
      { name: 'HostData', providedIn: 'abstract' },
      abstract<string | typeof noAccess>(),
    );
    const { HostRestricted, provideHostRestricted } = craftService(
      { name: 'HostRestricted', providedIn: 'toProvide' },
      function* () {
        yield* HostData();
      },
    );
    const Restricted = craftComponent('HostRestrictedView', function* () {
      yield* HostRestricted();
      return p('Content');
    })
      .pipe(withProviders(() => [provideHostRestricted()]))
      .pipe(withProviders(() => [provideHostData(() => noAccess)]));

    // @ts-expect-error — NO_ACCESS must be handled first, as under `div`.
    customElement('app-page', [Restricted({})]);
    // @ts-expect-error — also when the element has properties.
    customElement('app-page', { class: 'page' }, [Restricted({})]);

    customElement('app-page');
    customElement('app-page', null, [p('ok')]);
    customElement('app-page', { class: 'page' });
    customElement('app-page', 'text');
    expect(true).toBe(true);
  });
});
