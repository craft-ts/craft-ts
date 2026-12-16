// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  withProviders,
  CraftFieldDirective,
  cRequired,
  craftExpose,
  craftMethod,
  craftService,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
} from '@craft-ts/core';
import {
  button,
  craftComponent,
  div,
  fieldErrorNode,
  forNode,
  input,
  p,
} from '../index';
import { renderCraftComponent } from './testing';
import type { CraftNodeChildrenFieldExceptions } from './render/vnode';

type Row = { id: string; title: string };
const rows0: Row[] = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' },
  { id: 'c', title: 'C' },
];

// A keyed form exposed through `craftExpose`, a plain field, and a root form.
export const { Board, provideBoard } = craftService(
  { name: 'Board', providedIn: 'toProvide' },
  function* () {
    const board = yield* state(
      'board',
      { name: 'N', rows: rows0 },
      insertForm(
        insertSelectFormTree('name', insertNoopTypingAnchor),
        insertSelectFormTree(
          'rows',
          insertSelectFormTree<Row[], 'row', string>('row', {
            identifier: ({ item }) => item.id,
          }),
        ),
      ),
    );
    yield* craftExpose('rows', board.form.selectRows());
    yield* craftExpose('nameF', board.form.selectName());
    yield* craftExpose('f', board.form);
    yield* craftMethod('removeFirst', () => {
      board.form.selectRows().set(rows0.slice(1));
    });
  },
);

// The same service read without `craftExpose`: the native path.
const { Native } = craftService(
  { name: 'Native', providedIn: 'toProvide' },
  function* () {
    yield* state(
      's',
      { rows: rows0 },
      insertForm(
        insertSelectFormTree(
          'rows',
          insertSelectFormTree<Row[], 'row', string>('row', {
            identifier: ({ item }) => item.id,
          }),
        ),
      ),
    );
  },
);

describe('a form member exposed through craftExpose, read through the shortcut', () => {
  it('types a keyed row, a plain field and a root form as readable members', () => {
    function* read() {
      const title = yield* Board.rows.selectRow('b').title();
      const name = yield* Board.nameF.value();
      const whole = yield* Board.f.value();
      const nativeRow = Native.s.form.selectRows().selectRow;
      // The row's field, as `CraftFieldDirective` receives it.
      expectTypeOf(title.value).toBeFunction();
      expectTypeOf(name).toBeFunction();
      expectTypeOf(whole).toEqualTypeOf<{ name: string; rows: Row[] }>();
      expectTypeOf(nativeRow).toBeFunction();
      return title;
    }
    expectTypeOf(read).toBeFunction();
  });

  it('types a call without yield* as a generator, not a value', () => {
    // @ts-expect-error a shortcut member call returns a generator
    const asString: string = Board.nameF.value();
    expectTypeOf(asString).toBeString();
  });

  it('keeps the validation cases fieldErrorNode checks against', () => {
    const { ExposedLogin } = craftService(
      { name: 'ExposedLogin', providedIn: 'toProvide' },
      function* () {
        const login = yield* state(
          'login',
          { email: '' },
          insertForm(
            insertSelectFormTree(
              'email',
              insertNoopTypingAnchor,
              insertFormAttributes(() => ({ validators: [cRequired()] })),
            ),
          ),
        );
        yield* craftExpose('emailField', login.form.selectEmail());
      },
    );
    const field = input('ExposedEmail', {}).pipe(
      CraftFieldDirective(ExposedLogin.emailField),
    );
    expectTypeOf<
      CraftNodeChildrenFieldExceptions<typeof field>
    >().not.toEqualTypeOf<never>();
    const handled = field.pipe(
      fieldErrorNode.exhaustive(
        { required: () => p('Required.') },
        { visibility: 'always' },
      ),
    );
    expectTypeOf<
      CraftNodeChildrenFieldExceptions<typeof handled>
    >().toEqualTypeOf<never>();
    field.pipe(
      // @ts-expect-error unreachable handler: minLength
      fieldErrorNode.exhaustive(
        {
          required: () => p('Required.'),
          minLength: () => p('Short.'),
        },
        { visibility: 'always' },
      ),
    );
  });

  it('binds a keyed row after an earlier row was removed, and writes to the right one', async () => {
    const Rows = craftComponent('ExposedRows', function* () {
      const svc = yield* Board();
      return div([
        button('remove', { click: Board.removeFirst }, 'x'),
        forNode(
          () => svc.rows.items().map((row) => ({ id: row.id.value() })),
          { track: (row) => row.id },
          (row) =>
            input('RowTitle', {}).pipe(
              CraftFieldDirective(function* () {
                const { id } = yield* row();
                return yield* Board.rows.selectRow(id).title();
              }),
            ),
        ),
      ]);
    }).pipe(withProviders(() => [provideBoard()]));

    const view = await renderCraftComponent(Rows as never);
    await view.flush();
    const titles = () =>
      [...view.element.querySelectorAll('input')].map((el) => el.value);
    expect(titles()).toEqual(['A', 'B', 'C']);

    (view.element.querySelector('button') as HTMLButtonElement).click();
    await view.flush();
    expect(titles()).toEqual(['B', 'C']);

    const first = view.element.querySelector('input') as HTMLInputElement;
    first.value = 'B-edited';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    await view.flush();
    expect(titles()).toEqual(['B-edited', 'C']);
  });
});
