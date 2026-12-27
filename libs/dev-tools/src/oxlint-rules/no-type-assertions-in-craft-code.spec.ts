import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./no-type-assertions-in-craft-code.cjs');

const MESSAGE =
  'Do not use a TypeScript type assertion here. Fix the value or API typing and let TypeScript infer the contract; use `satisfies` when you need to validate a shape without changing the value type. The only exceptions are `as const` and an empty initial value declared as `undefined as T | undefined` or `null as T | null`.';

describe('no-type-assertions-in-craft-code', () => {
  it('accepts as const, which only narrows a literal', async () => {
    const messages = await lint(`
      const literal = 'all' as const;
      const angle = <const>['a', 'b'];
      const seed = state('filter', { kind: 'all' as const });
    `);

    expect(messages).toEqual([]);
  });

  it('keeps refusing an assertion that wraps or follows as const', async () => {
    const messages = await lint(`
      const a = ('all' as const) as Filter;
      const b = value as Const;
    `);

    expect(messages).toEqual([MESSAGE, MESSAGE]);
  });

  it('reports all other TypeScript assertion forms', async () => {
    const messages = await lint(`
      const user = value as User;
      const users = <User[]>value;
      const literal = 'all' as Filter;
    `);

    expect(messages).toEqual([MESSAGE, MESSAGE, MESSAGE]);
  });

  it('allows satisfies because it validates without asserting a new type', async () => {
    const messages = await lint(`
      const config = { enabled: true } satisfies { enabled: boolean };
      const inferred = value;
    `);

    expect(messages).toEqual([]);
  });

  it('allows undefined seeds whose asserted union still includes undefined', async () => {
    const messages = await lint(`
      type SpaceItem = { id: string };
      const pendingDelete = undefined as SpaceItem | undefined;
      const pendingDeleteAngle = <SpaceItem | undefined>undefined;
      const invalid = undefined as SpaceItem;
    `);

    expect(messages).toEqual([MESSAGE]);
  });

  it('allows null seeds whose asserted union still includes null', async () => {
    const messages = await lint(`
      type Status = { code: string };
      const none = null as Status | null;
      const noneAngle = <Status | null>null;
      const invalid = null as Status;
    `);

    expect(messages).toEqual([MESSAGE]);
  });

  it('allows empty seeds as state initial values, directly or nested in a literal', async () => {
    const messages = await lint(`
      function* setup() {
        yield* state('status', null as Status | null, function* () {});
        yield* state('draft', undefined as Draft | undefined);
        yield* state('lookup', { lookup: null as Lookup | null, run: 0 });
        yield* state('list', [undefined as Item | undefined]);
      }
      class Holder {
        status = null as Status | null;
      }
    `);

    expect(messages).toEqual([]);
  });

  it('keeps refusing the empty seed outside an initial value declaration', async () => {
    const messages = await lint(`
      let current;
      current = null as Status | null;
      const read = () => null as Status | null;
      function pick() {
        return undefined as Status | undefined;
      }
      const chosen = flag ? null as Status | null : other;
      const member = (null as Status | null)?.code;
      const call = (null as Status | null)!;
    `);

    expect(messages).toHaveLength(6);
    expect(new Set(messages)).toEqual(new Set([MESSAGE]));
  });

  it('keeps refusing a seed whose union lacks its own empty member', async () => {
    const messages = await lint(`
      const a = null as Status | undefined;
      const b = undefined as Status | null;
      const c = null as unknown as Status | null;
      const d = null as never;
      const e = state('x', null as Status);
    `);

    // `null as unknown as Status | null` is two assertions, both refused.
    expect(messages).toEqual(Array(6).fill(MESSAGE));
  });
});

async function lint(source: string): Promise<string[]> {
  const linter = new RuleLinter({
    plugins: { local: { rules: { rule: rule } } },
    rules: { 'local/rule': 'error' },
  });

  const [result] = linter.lintText(source, 'fixture.ts');
  return result.messages.map((message) => message.message);
}
