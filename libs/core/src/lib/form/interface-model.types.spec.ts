// @vitest-environment jsdom
// A model declared with `interface` has no implicit index signature. Its
// selectors must be typed exactly as with a `type` alias.
import { craftPipe } from '../craft-pipe';
import { craftUse } from '../craft-use';
import { CraftTestBed } from '../host/craft-test-bed';
import { insertSelect } from '../insert-select';
import { state } from '../state';
import { insertForm } from './insert-form';
import {
  insertSelectFormTree,
  selectFormTree,
} from './insert-select-form-tree';

interface Geo {
  lat: number;
}
interface Address {
  zip: string;
  geo: Geo;
  since: Date;
}
interface Line {
  sku: string;
  qty: number;
}
interface Order {
  address: Address;
  billing?: Address;
  lines: Line[];
}

const initial: Order = {
  address: { zip: 'z', geo: { lat: 1 }, since: new Date(0) },
  lines: [{ sku: 'a', qty: 1 }],
};

it('types the selectors of an interface model, nested and in arrays', () =>
  CraftTestBed.runInCraftContext(() => {
    const order = craftUse(
      state(
        'order',
        initial,
        insertForm(function* (form) {
          yield* selectFormTree(form, 'address', function* (address) {
            yield* selectFormTree(address, 'geo', function* (geo) {
              yield* selectFormTree(geo, 'lat', function* () {});
            });
          });
          yield* selectFormTree(form, 'billing', function* () {});
          yield* selectFormTree(form, 'lines', function* (lines) {
            yield* selectFormTree(lines, 'line', function* (line) {
              yield* selectFormTree(line, 'sku', function* () {});
            });
          });
        }),
      ),
    );

    const address = order.form.selectAddress();
    expectTypeOf(address).not.toBeNever();
    expectTypeOf(address).not.toBeAny();
    const lat = address.selectGeo().selectLat();
    expectTypeOf(lat.set).parameter(0).toEqualTypeOf<number>();

    const billing = order.form.selectBilling();
    expectTypeOf(billing).not.toBeNever();
    expectTypeOf(billing!.zip.set).parameter(0).toEqualTypeOf<string>();

    const line = order.form.selectLines().selectLine(0);
    expectTypeOf(line).not.toBeNever();
    expectTypeOf(line!.selectSku().set).parameter(0).toEqualTypeOf<string>();

    expect(lat.value()).toBe(1);
    expect(line!.selectSku().value()).toBe('a');
  }));

it('types the pipeable form selection of an interface model', () =>
  CraftTestBed.runInCraftContext(() => {
    const order = craftUse(
      state(
        'order',
        initial,
        insertForm(insertSelectFormTree('address', function* () {})),
      ),
    );

    const address = order.form.selectAddress();
    expectTypeOf(address).not.toBeNever();
    expectTypeOf(address.zip.set).parameter(0).toEqualTypeOf<string>();
    expect(address.zip.value()).toBe('z');
  }));

it('types a state selection of an interface model', () =>
  CraftTestBed.runInCraftContext(() => {
    const order = craftUse(
      state(
        'order',
        initial,
        insertSelect('address', function* (address) {
          yield* craftPipe(
            address,
            insertSelect('geo', function* () {}),
            function* () {},
          );
        }),
      ),
    );

    const address = order.selectAddress();
    expectTypeOf(address).not.toBeNever();
    expectTypeOf(address.selectGeo()).not.toBeNever();
    expect(address.selectGeo()).toBeDefined();
  }));

it('reaches the fields below an interface node of a field tree', () =>
  CraftTestBed.runInCraftContext(() => {
    const order = craftUse(state('order', initial, insertForm()));

    expectTypeOf(order.form.address.geo.lat.set)
      .parameter(0)
      .toEqualTypeOf<number>();
    // A built-in object stays a leaf.
    // @ts-expect-error `Date` methods are not fields
    order.form.address.since.getTime;
    expect(craftUse(order.form.address.geo.lat.value())).toBe(1);
  }));
