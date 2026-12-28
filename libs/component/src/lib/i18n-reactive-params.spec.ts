// @vitest-environment jsdom
/**
 * A reader given as a translation parameter, rendered: read once per render,
 * formatted like a direct value, followed on a change of the value or of the
 * language, and rendered alike on the server.
 */
import {
  craftComputed,
  craftException,
  craftMethod,
  craftService,
  deepYieldable,
  query,
  state,
} from '@craft-ts/core';
import {
  createI18nRuntime,
  defineLocale,
  defineLocaleLike,
  defineToken,
  money,
  msg,
  number,
  plural,
  type TokenSchema,
} from '@craft-ts/i18n';
import { asyncSlot, craftStyles } from '@craft-ts/style';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  hydrateCraft,
  p,
  provideCraftRootComponent,
  renderCraft,
  type Input,
} from '../index';
import { renderCraftComponent } from './testing';

const count = number('count');
/** Parses the string it is given into the number it formats. */
const parsed = number('parsed', {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value: unknown) => ({ value: Number(value) * 1000 }),
  },
} satisfies TokenSchema<number, string>);

const { Currency } = craftService(
  { name: 'Currency', providedIn: 'global' },
  function* () {
    yield* state('code', 'CHF', function* ({ set }) {
      yield* craftMethod('change', (next: string) => set(next));
    });
  },
);

/** A token that reads a service of its own, beside the reader parameter. */
const price = money('price', function* () {
  return {
    currency: yield* (yield* Currency()).code(),
    minimumFractionDigits: 2,
  };
});

const en = defineLocale('en-US', {
  items: plural(count, {
    one: msg`${count} item`,
    other: msg`${count} items`,
  }),
  parsed: msg`parsed ${parsed}`,
  priced: msg`${count} for ${price}`,
});
const fr = defineLocaleLike(en, 'fr-FR', {
  items: plural(count, {
    one: msg`${count} article`,
    many: msg`${count} articles`,
    other: msg`${count} articles`,
  }),
  parsed: msg`lu ${parsed}`,
  priced: msg`${count} pour ${price}`,
});

const { ParamI18n } = craftService(
  { name: 'ParamI18n', providedIn: 'global' },
  function* () {
    const runtime = createI18nRuntime({
      locales: [en, fr],
      defaultLocale: 'en-US',
    });
    const language = yield* state('language', 'en-US', function* ({ set }) {
      yield* craftMethod('french', function* () {
        runtime.setLocale('fr-FR');
        yield* set('fr-FR');
      });
    });
    yield* craftMethod('translate', runtime.bind(language));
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

let reads = 0;

const Line = craftComponent(
  'ParamLine',
  (inputs: { readonly amount: Input<number> }) =>
    p(
      { class: 'input' },
      ParamI18n.translate('items', { count: inputs.amount }),
    ),
);

const Page = craftComponent('ParamPage', function* () {
  const local = yield* state('local', 2, function* ({ set }) {
    yield* craftMethod('bump', () => set(5));
  });
  const doubled = yield* craftComputed('doubled', function* () {
    return (yield* Cart.count()) * 2;
  });
  const rows = yield* craftComputed('rows', function* () {
    return [{ id: 'a', quantity: yield* Cart.count() }];
  });
  return div([
    p(
      { class: 'shortcut' },
      ParamI18n.translate('items', { count: Cart.count }),
    ),
    p({ class: 'local' }, ParamI18n.translate('items', { count: local })),
    p({ class: 'computed' }, ParamI18n.translate('items', { count: doubled })),
    p(
      { class: 'inline' },
      ParamI18n.translate('items', {
        count: function* () {
          reads++;
          return (yield* Cart.count()) + 10;
        },
      }),
    ),
    p(
      { class: 'parsed' },
      ParamI18n.translate('parsed', {
        parsed: function* () {
          return String(yield* Cart.count());
        },
      }),
    ),
    p(
      { class: 'priced' },
      ParamI18n.translate('priced', { count: Cart.count, price: 4 }),
    ),
    forNode(deepYieldable(rows), { track: (row) => row.id }, (row) => [
      p(
        { class: 'row' },
        ParamI18n.translate('items', { count: row.quantity }),
      ),
    ]),
    Line({ amount: local }),
    button(
      {
        id: 'fill',
        *click() {
          yield* Cart.count.fill();
        },
      },
      'fill',
    ),
    button(
      {
        id: 'bump',
        *click() {
          yield* local.bump();
        },
      },
      'bump',
    ),
    button(
      {
        id: 'french',
        *click() {
          yield* ParamI18n.language.french();
        },
      },
      'french',
    ),
    button(
      {
        id: 'dollar',
        *click() {
          yield* Currency.code.change('USD');
        },
      },
      'dollar',
    ),
  ]);
});

const names = [
  'shortcut',
  'local',
  'computed',
  'inline',
  'parsed',
  'priced',
  'row',
  'input',
];
const texts = (root: Element) =>
  Object.fromEntries(
    names.map((name) => [
      name,
      root.querySelector(`.${name}`)?.textContent?.replace(/\u00a0/g, ' '),
    ]),
  );
const click = (root: Element, id: string) =>
  root.querySelector<HTMLButtonElement>(`#${id}`)?.click();

const FIRST = {
  shortcut: '1 item',
  local: '2 items',
  computed: '2 items',
  inline: '11 items',
  parsed: 'parsed 1,000',
  priced: '1 for CHF 4.00',
  row: '1 item',
  input: '2 items',
};

describe('reader translation parameters', () => {
  beforeEach(() => {
    reads = 0;
    document.body.replaceChildren();
  });

  it('follows the values and the language, reading once per render', async () => {
    const view = await renderCraftComponent(Page);
    expect(texts(view.element)).toEqual(FIRST);
    // The plural selects on `count` and prints it: one read for both.
    expect(reads).toBe(1);

    click(view.element, 'fill');
    await view.flush();
    expect(texts(view.element)).toEqual({
      ...FIRST,
      shortcut: '3 items',
      computed: '6 items',
      inline: '13 items',
      parsed: 'parsed 3,000',
      priced: '3 for CHF 4.00',
      row: '3 items',
    });
    expect(reads).toBe(2);

    click(view.element, 'bump');
    await view.flush();
    expect(texts(view.element)).toMatchObject({
      local: '5 items',
      input: '5 items',
    });
    // Another reader changed: this one is not rendered again.
    expect(reads).toBe(2);

    click(view.element, 'dollar');
    await view.flush();
    // The token's own service changed: the reader is read for that render.
    expect(texts(view.element)['priced']).toBe('3 for $4.00');

    click(view.element, 'french');
    await view.flush();
    expect(texts(view.element)).toMatchObject({
      shortcut: '3 articles',
      local: '5 articles',
      computed: '6 articles',
      inline: '13 articles',
      row: '3 articles',
      input: '5 articles',
    });
    expect(texts(view.element)['parsed']).toMatch(/^lu 3\s000$/);
    expect(reads).toBe(3);
    view.destroy();
  });

  it('gives the same text on the server and after hydration', async () => {
    const config = { providers: [provideCraftRootComponent(Page)] };
    const { html } = await renderCraft({ config });
    const host = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('craft-root') as HTMLElement;
    expect(texts(host)).toEqual(FIRST);
    document.body.append(document.adoptNode(host));
    const app = hydrateCraft({ config, host });
    expect(app.mismatches).toEqual([]);
    expect(texts(host)).toEqual(FIRST);

    click(host, 'fill');
    await Promise.resolve();
    expect(texts(host)['shortcut']).toBe('3 items');
    app.destroy();
  });
});

const box = defineToken({
  name: 'box',
  kind: 'box',
  format: (value: { readonly n: number }) => String(value.n),
});
const boxes = createI18nRuntime({
  locales: [defineLocale('en-US', { box: msg`box ${box}` })],
});

const slot = craftStyles('param-slot', { swap: [asyncSlot.stack] });

describe('a reader parameter that waits or fails', () => {
  beforeEach(() => document.body.replaceChildren());

  const rendered = async (answer: 'ok' | 'forbidden') => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const translate = boxes.bind(function* () {
      return;
    });
    const Page = craftComponent(`ParamAsync-${answer}`, function* () {
      const boxed = yield* query('boxed', {
        params: () => answer,
        loader: async ({ params }) => {
          await gate;
          return params === 'ok'
            ? { n: 7 }
            : craftException({ _tag: 'FORBIDDEN' });
        },
      });
      return div({ class: slot.swap }, [
        asyncStateNode(boxed, {
          loading: () => p('wait'),
          reloading: () => p('wait'),
          exception: { FORBIDDEN: () => p('forbidden') },
        }),
        p(translate('box', { box: boxed.settledValue })),
      ]);
    });
    const view = await renderCraftComponent(Page);
    const before = view.element.textContent;
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await view.flush();
    const after = view.element.textContent;
    view.destroy();
    return { before, after };
  };

  it('writes the message once the value has settled', async () => {
    expect(await rendered('ok')).toEqual({ before: 'wait', after: 'box 7' });
  });

  it('hands the exception to the catch block', async () => {
    expect(await rendered('forbidden')).toEqual({
      before: 'wait',
      after: 'forbidden',
    });
  });
});
