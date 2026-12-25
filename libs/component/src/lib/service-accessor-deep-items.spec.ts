// @vitest-environment jsdom
import {
  craftService,
  insertDeepYieldable,
  state,
  withProviders,
} from '@craft-ts/core';
import { craftComponent, forNode, li, ul } from '../index';
import { renderCraftComponent } from './testing';

// The items of a list read straight from the accessor of a service are the ones
// of the member it designates: deep when the member is deep.

type Row = { id: string; name: string };
const track = { track: (row: Row) => row.id };

const { Rows, provideRows } = craftService(
  { name: 'Rows', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'deep',
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ] as Row[],
      insertDeepYieldable(),
    );
  },
);

describe('forNode over a deep member of a service accessor', () => {
  it('binds a property of each item', async () => {
    const List = craftComponent('PropertyList', () =>
      ul(forNode(Rows.deep, track, (row) => li(row.name))),
    ).pipe(withProviders(() => [provideRows()]));

    const view = await renderCraftComponent(List);

    expect(view.element.textContent).toBe('AB');
  });

  it('reads a property of each item with yield*', async () => {
    const List = craftComponent('ReadList', () =>
      ul(
        forNode(Rows.deep, track, (row) =>
          li(function* () {
            return yield* row.name();
          }),
        ),
      ),
    ).pipe(withProviders(() => [provideRows()]));

    const view = await renderCraftComponent(List);

    expect(view.element.textContent).toBe('AB');
  });
});
