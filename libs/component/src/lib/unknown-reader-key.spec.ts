// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { div } from './hyperscript';
import { renderCraftComponent } from './testing';

const warned = () =>
  vi
    .mocked(console.warn)
    .mock.calls.map(([message]) => String(message))
    .filter((message) => message.startsWith('[craft render]'));

describe('a function under a key the element does not know', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is reported when it returns nothing: it is a callback, not a value', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let runs = 0;
    const App = craftComponent('UnknownKey', () =>
      div([
        div({ advance: () => void runs++ }, 'x'),
        div({ advance: () => void runs++ }, 'y'),
      ]),
    );

    await renderCraftComponent(App);

    expect(runs).toBe(2);
    expect(warned()).toEqual([expect.stringContaining('"advance" on <div>')]);
  });

  it('says nothing about a value, a real attribute or a custom name', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const App = craftComponent('KnownKeys', () =>
      div([
        div(
          {
            advance: () => 'text',
            removed: () => null,
            title: () => undefined,
            'data-row': () => undefined,
            'aria-label': () => undefined,
            'my-option': () => undefined,
            // The property is `tabIndex`: an attribute is matched without case.
            tabindex: () => undefined,
          },
          'x',
        ),
      ]),
    );

    await renderCraftComponent(App);

    expect(warned()).toEqual([]);
  });

  // None of these has a property of its own name on every element.
  it.each([
    'class',
    'role',
    'popover',
    'popovertarget',
    'popovertargetaction',
    'itemprop',
    'itemscope',
    'itemtype',
    'inputmode',
    'enterkeyhint',
    'contenteditable',
    'inert',
    'list',
    'form',
    'maxlength',
    'colspan',
    'crossorigin',
    'referrerpolicy',
    'fetchpriority',
    'property',
    'xml:lang',
  ])('never reports the standard attribute %s', async (attribute) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const App = craftComponent('StandardAttribute', () =>
      div([div({ [attribute]: () => undefined }, 'x')]),
    );

    await renderCraftComponent(App);

    expect(warned()).toEqual([]);
  });
});
