// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  craftExpose,
  craftMethod,
  craftService,
  state,
  type YieldableReactiveValue,
} from '@craft-ts/core';
import { button, div, span } from './hyperscript';
import { craftComponent } from './component';
import { renderCraftComponent } from './testing';

const { PeopleStore, providePeopleStore } = craftService(
  { name: 'PeopleStore', providedIn: 'toProvide' },
  function* () {
    // A text, not a list: a template renders it as a text node as it is.
    const people = yield* state('people', 'a,b', function* ({ update }) {
      yield* craftMethod('remove', (id: string) =>
        update((list) =>
          list
            .split(',')
            .filter((person) => person !== id)
            .join(','),
        ),
      );
    });
    yield* craftExpose('remove', people.remove);
  },
);

let viewerId = 0;

type Store = {
  readonly people: YieldableReactiveValue<string>;
  readonly remove: (id: string) => unknown;
};

/**
 * A template that reaches its service with `yield*` and reads one member in a
 * binding of the given shape. Counts how many times the whole template runs.
 */
async function renderWith(name: string, read: (store: Store) => unknown) {
  const counter = { runs: 0 };
  const Viewer = craftComponent(
    name,
    { providers: [providePeopleStore()] },
    function* () {
      counter.runs++;
      const store = (yield* PeopleStore()) as unknown as Store;
      return div([
        span(read(store) as never),
        button(
          'remove',
          { type: 'button', click: () => store.remove('a') },
          'x',
        ),
      ]);
    },
  );
  const rendered = await renderCraftComponent(Viewer as never);
  return { rendered, counter };
}

describe('un gabarit générateur qui atteint son service par yield*', () => {
  // Construire le service lisait son état dans l'effet de rendu du premier
  // consommateur : chaque changement relançait tout le gabarit.
  it.each([
    ['le membre passé tel quel', (store: Store) => store.people],
    ['une fermeture qui lit le membre', (store: Store) => () => store.people()],
    [
      'un générateur qui lit le membre',
      (store: Store) =>
        function* () {
          return yield* store.people();
        },
    ],
  ])(
    'ne se rejoue pas quand le membre n est lu que par %s',
    async (_shape, read) => {
      const { rendered, counter } = await renderWith(
        `Viewer${++viewerId}`,
        read,
      );
      expect(rendered.element.querySelector('span')?.textContent).toBe('a,b');

      (rendered.element.querySelector('button') as HTMLButtonElement).click();
      await rendered.flush();

      expect(rendered.element.querySelector('span')?.textContent).toBe('b');
      expect(counter.runs).toBe(1);
      rendered.destroy();
    },
  );

  it('ne s abonne pas à l état du service qu il ne lit pas', async () => {
    let runs = 0;
    let store: Store | undefined;
    const Bare = craftComponent(
      'Bare',
      { providers: [providePeopleStore()] },
      function* () {
        runs++;
        store = (yield* PeopleStore()) as unknown as Store;
        return div('bare');
      },
    );
    const rendered = await renderCraftComponent(Bare as never);

    store!.remove('a');
    await rendered.flush();

    expect(runs).toBe(1);
    rendered.destroy();
  });

  it('se comporte comme un gabarit direct qui passe par les raccourcis', async () => {
    let runs = 0;
    const Viewer = craftComponent(
      'DirectTemplateShortcut',
      { providers: [providePeopleStore()] },
      () => {
        runs++;
        return div([
          span(PeopleStore.people),
          button('remove', { type: 'button', click: PeopleStore.remove }, 'x'),
        ]);
      },
    );

    const rendered = await renderCraftComponent(Viewer as never);
    expect(rendered.element.querySelector('span')?.textContent).toBe('a,b');
    rendered.destroy();
    expect(runs).toBe(1);
  });
});
