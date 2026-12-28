// @vitest-environment jsdom
import {
  bindCraftField,
  type CraftField,
  CraftFieldDirective,
  type CraftFieldTree,
  type CraftDomAdapter,
  type CraftInjector,
  craftService,
  type CraftServiceInput,
  insertForm,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
  withProviders,
  type YieldableReactiveProperties,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { craftComponent, div, input, p, type Input } from '../index';
import { renderCraftComponent } from './testing';

const PriceBox = craftComponent(
  'PriceBox',
  (inputs: { readonly field: Input<CraftField<number>> }) =>
    p(function* () {
      return ((yield* inputs.field()).value() * 2).toFixed(2);
    }),
);

const YieldedPriceBox = craftComponent(
  'YieldedPriceBox',
  (inputs: {
    readonly field: Input<YieldableReactiveProperties<CraftFieldTree<number>>>;
  }) =>
    p(function* () {
      const field = yield* inputs.field();
      return ((yield* field.value()) * 2).toFixed(2);
    }),
);

/** Only hands the field over to the directive. */
const PriceControl = craftComponent(
  'PriceControl',
  function* (inputs: {
    readonly field: Input<YieldableReactiveProperties<CraftFieldTree<number>>>;
  }) {
    const field = yield* inputs.field();
    return input('control', { type: 'number' }).pipe(
      CraftFieldDirective(field),
    );
  },
);

const { Order, provideOrder } = craftService(
  { name: 'Order', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'draft',
      { price: 12, address: { zip: 75 }, lines: [3] },
      insertForm(insertSelectFormTree('price', insertNoopTypingAnchor)),
    );
  },
);

const { Receipt } = craftService(
  { name: 'Receipt', providedIn: 'function' },
  function* (inputs: { field: CraftServiceInput<CraftField<number>> }) {
    yield* inputs.field();
  },
);

declare const injector: CraftInjector;

describe('a form field given to a component', () => {
  it('is refused where a field read directly is expected', () => {
    // Every member would answer with a generator there, and the price "NaN".
    function* refused() {
      const box = yield* state(
        'box',
        { price: 12, address: { zip: 75 }, lines: [3] },
        insertForm(),
      );
      // @ts-expect-error - a component input, field of a service
      PriceBox({ field: Order.draft.form.price });
      PriceBox({
        // @ts-expect-error - a component input, local field
        field: function* () {
          return box.form.price;
        },
      });
      // @ts-expect-error - a nested field
      const nested: CraftField<number> = box.form.address.zip;
      // @ts-expect-error - an assignment
      const assigned: CraftField<number> = box.form.price;
      // @ts-expect-error - an array field
      const lines: CraftField<number[]> = box.form.lines;
      yield* Receipt({
        // @ts-expect-error - a service input
        field: function* () {
          return box.form.price;
        },
      });
      return { nested, assigned, lines };
    }
    expect(refused).toBeTypeOf('function');
  });

  it('keeps the fields read directly and the bindings', () => {
    function* accepted() {
      const box = yield* state(
        'box',
        { price: 12, lines: [3] },
        insertForm(insertSelectFormTree('price', insertNoopTypingAnchor)),
      );
      PriceBox({ field: Order.draft.form.selectPrice });
      PriceBox({
        field: function* () {
          return box.form.selectPrice();
        },
      });
      yield* Receipt({
        field: function* () {
          return box.form.selectPrice();
        },
      });
      const line: CraftField<number> = box.form.lines.item(0);
      const view: YieldableReactiveProperties<CraftFieldTree<number>> =
        box.form.price;
      input('direct', {}).pipe(CraftFieldDirective(box.form.price));
      const bind = (element: HTMLElement, renderer: CraftDomAdapter) =>
        bindCraftField(element, view, renderer, injector);
      return { line, bind };
    }
    expect(accepted).toBeTypeOf('function');
  });

  it('is read directly through a declared selector', async () => {
    const App = craftComponent('SelectedPrice', () =>
      div([PriceBox({ field: Order.draft.form.selectPrice })]),
    ).pipe(withProviders(() => [provideOrder()]));
    const { nativeElement } = await renderCraftComponent(App, {});
    expect(nativeElement.textContent).toBe('24.00');
  });

  it('is read with yield* by a component that declares the public view', async () => {
    const App = craftComponent('YieldedPrice', () =>
      div([YieldedPriceBox({ field: Order.draft.form.price })]),
    ).pipe(withProviders(() => [provideOrder()]));
    const { nativeElement } = await renderCraftComponent(App, {});
    expect(nativeElement.textContent).toBe('24.00');
  });

  it('is bound by a component that only hands it to CraftFieldDirective', async () => {
    const App = craftComponent('ForwardedPrice', function* () {
      const box = yield* state('box', { price: 12 }, insertForm());
      return div([
        PriceControl({
          field: function* () {
            return box.form.price;
          },
        }),
        PriceControl({ field: Order.draft.form.price }),
        p(function* () {
          return `local=${yield* box.form.price.value()}`;
        }),
        p(function* () {
          return `shared=${yield* Order.draft.form.price.value()}`;
        }),
      ]);
    }).pipe(withProviders(() => [provideOrder()]));
    const view = await renderCraftComponent(App, {});
    await view.flush();
    const controls = [...view.nativeElement.querySelectorAll('input')];
    expect(controls.map((control) => control.value)).toEqual(['12', '12']);

    controls.forEach((control, index) => {
      control.value = `${20 + index}`;
      control.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await view.flush();

    expect(view.nativeElement.textContent).toBe('local=20shared=21');
  });
});
