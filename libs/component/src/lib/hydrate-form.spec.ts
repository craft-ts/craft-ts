// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { formResult } from '@craft-ts/core';
import {
  craftComponent,
  hydrateCraft,
  p,
  provideCraftRootComponent,
} from '../index';

const App = craftComponent('HydrateFormApp', () => p('ready'));

const client = Object.assign((input: { name: string }) => input, {
  [Symbol.for('@craft-ts/core/server-function-id')]: 'a',
});

function hydrated(body: string): string {
  window.history.replaceState(null, '', '/start');
  document.body.innerHTML = `<craft-root></craft-root>${body}`;
  const app = hydrateCraft({
    config: { providers: [provideCraftRootComponent(App)] },
  });
  const address = `${location.pathname}${location.search}`;
  expect(document.querySelector('craft-root')?.textContent).toBe('ready');
  app.destroy();
  return address;
}

const script = (content: string, path: string) =>
  `<script id="__CRAFT_FORM__" type="application/json" data-path="${path}">${content}</script>`;

describe('hydration of a page that answers a refused form', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('puts the address of the page back before the application starts', () => {
    expect(hydrated(script('{}', '/animals?sent=1'))).toBe('/animals?sent=1');
  });

  it('takes the address from the script alone, whatever carries its id', () => {
    const impostor = '<p id="__CRAFT_FORM__" data-path="/faux">text</p>';

    expect(hydrated(impostor)).toBe('/start');
    expect(hydrated(`${impostor}${script('{}', '/real')}`)).toBe('/real');
  });

  it.each(['//site.test', '/\\site.test', '//'])(
    'goes on when the address %s cannot be put back',
    (path) => {
      expect(hydrated(script('{}', path))).toBe('/start');
    },
  );

  it.each([
    '<h2 id="__CRAFT_FORM__">a title</h2>',
    '<script id="__CRAFT_FORM__">{"functionId":"a"}</script>',
    script('not json', '/a'),
  ])('reads no result from %s', (body) => {
    document.body.innerHTML = body;

    expect(formResult(client).next()).toEqual({
      done: true,
      value: undefined,
    });
  });

  it('reads the result of the script', () => {
    document.body.innerHTML = script('{"functionId":"a"}', '/a');

    expect(formResult(client).next().value).toEqual({ functionId: 'a' });
  });
});
