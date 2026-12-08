// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { provideCraftDomEventHook, type CraftDomEvent } from '@craft-ts/core';
import {
  button,
  craftComponent,
  div,
  forNode,
  input,
  label,
  renderCraftComponent,
  span,
} from '@craft-ts/component';
import { runInCraftContext, signal } from './host-runtime';
import { ɵinjectSendContextSession } from './send-context-session';
import { provideSendContextToAi } from './send-context-to-ai';

type Product = { readonly id: string; readonly name: string };

const products: readonly Product[] = [
  { id: 'croissant', name: 'Croissant' },
  { id: 'pause-cafe', name: 'La pause café' },
];

/** The row of a list, in its own component: it still knows its row. */
const productCard = craftComponent('ProductCard', function* () {
  return div([
    span('Produit'),
    button('add-product', { click: () => undefined }, 'Ajouter au panier'),
  ]);
});

const catalogue = craftComponent('CataloguePage', function* () {
  return div([
    forNode(products, { track: (product) => product.id }, (product) =>
      button(
        'remove',
        {
          click: () => undefined,
          'aria-label': function* () {
            return `Retirer ${(yield* product()).name}`;
          },
        },
        '×',
      ),
    ),
    forNode(products, { track: (product) => product.id }, () => productCard()),
    button('checkout', { click: () => undefined }, '  Payer   la commande  '),
    label({ for: 'coupon' }, 'Code promo'),
    input('coupon', {
      id: 'coupon',
      value: 'SECRET-CODE',
      input: () => undefined,
    }),
    input('password', {
      type: 'password',
      'aria-label': 'Mot de passe',
      input: () => undefined,
    }),
    button('long', { click: () => undefined }, 'x'.repeat(80)),
  ]);
});

describe('debug session DOM targets', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('hands the forNode row of the clicked element to DOM event hooks', async () => {
    const interactions: CraftDomEvent[] = [];
    const rendered = await renderCraftComponent(catalogue, {
      providers: [
        provideCraftDomEventHook((interaction, next) => {
          interactions.push(interaction);
          return next();
        }),
      ] as never,
    });
    const buttons = [
      ...rendered.nativeElement.querySelectorAll<HTMLButtonElement>('button'),
    ];
    buttons[1]?.click();
    rendered.nativeElement
      .querySelectorAll<HTMLButtonElement>('[data-craft-name="add-product"]')[0]
      ?.click();
    rendered.nativeElement
      .querySelector<HTMLButtonElement>('[data-craft-name="checkout"]')
      ?.click();

    try {
      expect(
        interactions.map(({ interactionName, repeatedItem }) => [
          interactionName,
          repeatedItem,
        ]),
      ).toEqual([
        [
          'CataloguePage:button:remove:click',
          { track: 'pause-cafe', index: 1 },
        ],
        [
          'ProductCard:button:add-product:click',
          { track: 'croissant', index: 0 },
        ],
        ['CataloguePage:button:checkout:click', undefined],
      ]);
    } finally {
      rendered.destroy();
    }
  });

  it('reads the position of a moved row when the event fires', async () => {
    const ids = signal(['croissant', 'pause-cafe', 42]);
    const rows: CraftDomEvent['repeatedItem'][] = [];
    const list = craftComponent('MovingRows', () =>
      forNode(ids, { track: (id) => id }, () =>
        button('pick', { click: () => undefined }, 'Choisir'),
      ),
    );
    const rendered = await renderCraftComponent(list, {
      providers: [
        provideCraftDomEventHook((interaction, next) => {
          rows.push(interaction.repeatedItem);
          return next();
        }),
      ] as never,
    });
    ids.set([42, 'pause-cafe', 'croissant']);
    await rendered.flush();
    for (const row of rendered.nativeElement.querySelectorAll('button'))
      row.click();

    try {
      expect(rows).toEqual([
        { track: 42, index: 0 },
        { track: 'pause-cafe', index: 1 },
        { track: 'croissant', index: 2 },
      ]);
    } finally {
      rendered.destroy();
    }
  });

  it('records the row and the accessible name of the target, never a field value', async () => {
    const rendered = await renderCraftComponent(catalogue, {
      providers: [...provideSendContextToAi({ recording: true })] as never,
    });
    const element = rendered.nativeElement;
    const session = runInCraftContext(rendered.injector, () =>
      ɵinjectSendContextSession(),
    );
    element
      .querySelectorAll<HTMLButtonElement>('[data-craft-name="remove"]')[1]
      ?.click();
    element
      .querySelectorAll<HTMLButtonElement>('[data-craft-name="add-product"]')[0]
      ?.click();
    element
      .querySelector<HTMLButtonElement>('[data-craft-name="checkout"]')
      ?.click();
    for (const name of ['coupon', 'password']) {
      const field = element.querySelector<HTMLInputElement>(
        `[data-craft-name="${name}"]`,
      )!;
      field.value = 'typed secret';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    element
      .querySelector<HTMLButtonElement>('[data-craft-name="long"]')
      ?.click();

    try {
      const targets = session?.events
        .filter((event) => event.kind === 'dom')
        .map((event) => (event.payload as Record<string, unknown>)['target']);
      expect(targets).toEqual([
        { track: 'pause-cafe', index: 1, name: 'Retirer La pause café' },
        { track: 'croissant', index: 0, name: 'Ajouter au panier' },
        { name: 'Payer la commande' },
        { name: 'Code promo' },
        undefined,
        { name: `${'x'.repeat(59)}…` },
      ]);
      expect(JSON.stringify(session?.events)).not.toContain('typed secret');
      expect(JSON.stringify(session?.events)).not.toContain('SECRET-CODE');
    } finally {
      rendered.destroy();
    }
  });
});
