// @vitest-environment jsdom
import {
  CraftFieldDirective,
  craftService,
  craftSignal,
  craftUse,
  insertForm,
  insertFormAttributes,
  state,
  withProviders,
} from '@craft-ts/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  div,
  hydrateCraft,
  input,
  option,
  provideCraftRootComponent,
  renderCraft,
  select,
  textarea,
  type CraftComponent,
} from '../index';

let names = 0;

/** Server HTML parsed by the DOM, not yet hydrated. */
async function served(template: () => unknown, component?: unknown) {
  const App = (component ??
    craftComponent(
      `PreHydration${++names}`,
      template as never,
    )) as CraftComponent<any>;
  const config = { providers: [provideCraftRootComponent(App)] };
  const { html } = await renderCraft({ config });
  const box = document.createElement('div');
  box.innerHTML = html;
  const host = box.querySelector('craft-root') as HTMLElement;
  document.body.append(host);
  const field = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
    host.querySelector(selector) as T;
  return { field, hydrate: () => hydrateCraft({ config, host }) };
}

describe('input entered before hydration', () => {
  beforeEach(() => document.body.replaceChildren());

  it.each(['input', 'textarea'] as const)(
    'keeps the text of a bound %s and gives it to the state',
    async (tag) => {
      const text = craftSignal('server');
      const props = {
        value: () => text(),
        input: (event: Event) =>
          text.set((event.target as HTMLInputElement).value),
      };
      const page = await served(() =>
        tag === 'input' ? input(props) : textarea(props),
      );
      page.field(tag).value = 'typed';
      page.hydrate();
      expect(page.field(tag).value).toBe('typed');
      expect(text()).toBe('typed');
    },
  );

  it('keeps a checkbox heard on `change` or on `click`', async () => {
    const changed = craftSignal(false);
    const clicked = craftSignal(false);
    const page = await served(() =>
      div([
        input({
          id: 'a',
          type: 'checkbox',
          checked: () => changed(),
          change: (event: Event) =>
            changed.set((event.target as HTMLInputElement).checked),
        }),
        input({
          id: 'b',
          type: 'checkbox',
          checked: () => clicked(),
          click: () => clicked.update((on) => !on),
        }),
      ]),
    );
    page.field('#a').click();
    page.field('#b').click();
    page.hydrate();
    expect([page.field('#a').checked, changed()]).toEqual([true, true]);
    expect([page.field('#b').checked, clicked()]).toEqual([true, true]);
  });

  it('keeps the chosen radio and option', async () => {
    const radio = craftSignal('x');
    const choice = craftSignal('a');
    const page = await served(() =>
      div([
        div(
          ['x', 'y'].map((value) =>
            input({
              id: value,
              type: 'radio',
              name: 'g',
              value,
              checked: () => radio() === value,
              change: () => radio.set(value),
            }),
          ),
        ),
        select(
          {
            value: () => choice(),
            change: (event: Event) =>
              choice.set((event.target as HTMLSelectElement).value),
          },
          ['a', 'b'].map((value) => option({ value }, value)),
        ),
      ]),
    );
    page.field('#y').click();
    page.field<HTMLSelectElement>('select').value = 'b';
    page.hydrate();
    expect([page.field('#y').checked, radio()]).toEqual([true, 'y']);
    expect([page.field<HTMLSelectElement>('select').value, choice()]).toEqual([
      'b',
      'b',
    ]);
  });

  it('keeps what was typed in a field of CraftFieldDirective', async () => {
    let read: () => unknown = () => undefined;
    const { PreHydrationProfile, providePreHydrationProfile } = craftService(
      { name: 'PreHydrationProfile', providedIn: 'toProvide' },
      function* () {
        yield* state(
          'name',
          'server',
          insertForm(insertFormAttributes(() => ({}))),
        );
      },
    );
    const Profile = craftComponent('PreHydrationForm', function* () {
      const { name } = yield* PreHydrationProfile();
      read = () => craftUse(name.form.value());
      return div([input('Name', {}).pipe(CraftFieldDirective(name.form))]);
    }).pipe(withProviders(() => [providePreHydrationProfile()]));
    const page = await served(() => undefined, Profile);
    page.field('input').value = 'typed';
    page.hydrate();
    await vi.waitFor(() => expect(read()).toBe('typed'));
    expect(page.field('input').value).toBe('typed');
  });

  it('sends no event for a field nobody touched', async () => {
    const seen: string[] = [];
    const listen = (name: string) => () => void seen.push(name);
    const page = await served(() =>
      div([
        input({ value: 'a', input: listen('text') }),
        input({ type: 'number', value: '1.50', input: listen('number') }),
        input({
          type: 'range',
          max: '200',
          value: '150',
          input: listen('range'),
        }),
        input({ type: 'color', input: listen('color') }),
        input({ type: 'checkbox', checked: true, change: listen('box') }),
        textarea({ value: 'a\nb', input: listen('area') }),
        select(
          { change: listen('select') },
          ['a', 'b'].map((value) => option({ value }, value)),
        ),
        select(
          { value: 'b', change: listen('bound select') },
          ['a', 'b'].map((value) => option({ value }, value)),
        ),
      ]),
    );
    page.hydrate();
    await Promise.resolve();
    expect(seen).toEqual([]);
  });
});
