// @vitest-environment jsdom
// The "context first" form of a form-tree selection: each level is typed by
// the context it receives, arrays included.
import { craftUse } from '../craft-use';
import { CraftTestBed } from '../host/craft-test-bed';
import { state } from '../state';
import { insertForm } from './insert-form';
import { formAttributes } from './insert-form-attributes';
import { selectFormTree } from './insert-select-form-tree';
import { cRequired } from './validator';

type Line = { sku: string; qty: number };
type Order = { ref: string; lines: Line[] };
const initial: Order = {
  ref: 'r',
  lines: [
    { sku: 'a', qty: 1 },
    { sku: 'b', qty: 2 },
  ],
};

it('selects nested lines', () =>
  CraftTestBed.runInCraftContext(() => {
    const order = craftUse(
      state(
        'order',
        initial,
        insertForm(function* (form) {
          yield* selectFormTree(form, 'lines', function* (lines) {
            yield* selectFormTree(lines, 'line', function* (line) {
              yield* selectFormTree(line, 'sku', function* (sku) {
                yield* formAttributes(sku, { validators: [cRequired()] });
              });
            });
          });
        }),
      ),
    );

    const line = order.form.selectLines().selectLine(0);

    expectTypeOf(line).not.toBeAny();
    expectTypeOf(line!.qty.set).parameter(0).toEqualTypeOf<number>();
    expect(line!.selectSku()).toBeDefined();
  }));

it('selects lines by identifier and keeps them across a reorder', () =>
  CraftTestBed.runInCraftContext(() => {
    const order = craftUse(
      state(
        'order',
        initial,
        insertForm(function* (form) {
          yield* selectFormTree(form, 'lines', function* (lines) {
            yield* selectFormTree(lines, 'line', {
              identifier: ({ item }) => {
                expectTypeOf(item).toEqualTypeOf<Line>();
                return item.sku;
              },
            });
          });
        }),
      ),
    );
    const lines = order.form.selectLines();
    const line = lines.selectLine('b');

    expectTypeOf(line!.qty.set).parameter(0).toEqualTypeOf<number>();
    // @ts-expect-error the identifier is a string, not a position
    lines.selectLine(0);
    order.form.lines.set([...initial.lines].reverse());

    expect(lines.selectLine('b')).toBe(line);
    expect(lines.items().length).toBe(2);
    expect(lines.selectLine('missing')).toBeUndefined();
  }));

it('runs the insertion of an identified line', () =>
  CraftTestBed.runInCraftContext(() => {
    const order = craftUse(
      state(
        'order',
        { ref: 'r', lines: [{ sku: '', qty: 1 }] } satisfies Order,
        insertForm(function* (form) {
          yield* selectFormTree(form, 'lines', function* (lines) {
            yield* selectFormTree(
              lines,
              'line',
              { identifier: ({ item }) => item.qty },
              function* (line) {
                yield* selectFormTree(line, 'sku', function* (sku) {
                  yield* formAttributes(sku, { validators: [cRequired()] });
                });
              },
            );
          });
        }),
      ),
    );

    const line = order.form.selectLines().selectLine(1);

    expectTypeOf(line!.selectSku).toBeFunction();
    expect(line!.selectSku()).toBeDefined();
    expect(line!.errors().length).toBe(1);
  }));
