/**
 * A generic member that states its `ShortcutSignature` keeps its type
 * parameters through a service shortcut; every other member is typed as before.
 *
 * Only `tsc` reads this file (`nx run craft-ts-core:typecheck-spec`); Vitest
 * erases the types.
 */
import { describe, expectTypeOf, it } from 'vitest';
import { craftExpose } from './craft-primitive-gen';
import type {
  ShortcutSignature,
  ShortcutSignatureCarrier,
} from './craft-primitive-gen';
import { craftService } from './craft-service';
import type { ServiceDependencyMapFromYielded } from './craft-service';

interface Settings {
  readonly size: number;
  readonly theme: string;
}

interface PickSignature extends ShortcutSignature {
  readonly call: <Key extends keyof Settings>(
    key: Key,
    value: Settings[Key],
  ) => Generator<this['Request'], Settings[Key], unknown>;
}
type Pick = (<Key extends keyof Settings>(
  key: Key,
  value: Settings[Key],
) => Settings[Key]) &
  ShortcutSignatureCarrier<PickSignature>;

const pick: Pick = (_key, value) => value;

const { Store } = craftService(
  { name: 'Store', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('pick', pick);
    yield* craftExpose('tools', { pick, deep: { pick } });
    yield* craftExpose('join', (left: string, right: number) => left + right);
    yield* craftExpose(
      'erased',
      <Key extends keyof Settings>(_key: Key, value: Settings[Key]) => value,
    );
  },
);
const { View } = craftService(
  { name: 'View', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('pick', Store.pick);
  },
);

type ReturnOf<Program> =
  Program extends Generator<unknown, infer Returned, unknown>
    ? Returned
    : never;
type ServicesOf<Program> =
  Program extends Generator<infer Yielded, unknown, unknown>
    ? keyof ServiceDependencyMapFromYielded<Yielded>
    : never;

describe('a member that states its signature', () => {
  it('keeps the result of this very call, and the service of the shortcut', () => {
    const _calls = () => ({
      direct: Store.pick('size', 1),
      nested: Store.tools.pick('theme', 'dark'),
      deep: Store.tools.deep.pick('size', 1),
      exposed: View.pick('theme', 'dark'),
    });
    type Calls = ReturnType<typeof _calls>;
    expectTypeOf<ReturnOf<Calls['direct']>>().toEqualTypeOf<number>();
    expectTypeOf<ReturnOf<Calls['nested']>>().toEqualTypeOf<string>();
    expectTypeOf<ReturnOf<Calls['deep']>>().toEqualTypeOf<number>();
    expectTypeOf<ReturnOf<Calls['exposed']>>().toEqualTypeOf<string>();
    expectTypeOf<ServicesOf<Calls['direct']>>().toEqualTypeOf<'Store'>();
    expectTypeOf<ServicesOf<Calls['nested']>>().toEqualTypeOf<'Store'>();
    expectTypeOf<ServicesOf<Calls['deep']>>().toEqualTypeOf<'Store'>();
    expectTypeOf<ServicesOf<Calls['exposed']>>().toEqualTypeOf<'View'>();
  });

  it('refuses a value of another key, and a missing one', () => {
    /** Never called: these are claims about what compiles. */
    function _fixtures() {
      // @ts-expect-error `size` takes a number
      Store.pick('size', 'dark');
      // @ts-expect-error the value is missing
      Store.pick('size');
      // @ts-expect-error `color` is not a setting
      Store.pick('color', 1);
      // @ts-expect-error `theme` takes a string
      Store.tools.pick('theme', 1);
      // @ts-expect-error `size` takes a number
      Store.tools.deep.pick('size', 'dark');
      // @ts-expect-error `size` takes a number
      View.pick('size', 'dark');
    }
    expectTypeOf(_fixtures).toBeFunction();
  });
});

describe('a member that states none', () => {
  it('is typed as before', () => {
    const _join = () => Store.join('a', 1);
    expectTypeOf<ReturnOf<ReturnType<typeof _join>>>().toEqualTypeOf<string>();
    expectTypeOf<
      ServicesOf<ReturnType<typeof _join>>
    >().toEqualTypeOf<'Store'>();
    /** Never called: these are claims about what compiles. */
    function _fixtures() {
      // @ts-expect-error the second argument is a number
      Store.join('a', 'b');
      // A known limit: `infer` erased `Key`, so the pair is not checked.
      Store.erased('size', 'dark');
    }
    expectTypeOf(_fixtures).toBeFunction();
  });
});
