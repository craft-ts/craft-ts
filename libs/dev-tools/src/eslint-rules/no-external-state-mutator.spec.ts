import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-external-state-mutator.cjs');

const LEAK =
  'Do not store a state insertion mutator in an external variable or property: keep `set` inside the insertion and expose a named method that calls it instead.';
const CONTEXT_LEAK =
  'Do not store a state insertion context outside the insertion: it contains private setters and mutators; expose a named method instead.';

describe('no-external-state-mutator', () => {
  it('allows mutators used by internal listeners and named methods', async () => {
    expect(
      await lint(`
        import { craftMethod, on$, source$, state } from '@craft-ts/core';
        declare const source$: { value: unknown };

        state('counter', 0, function* ({ set: write, update }) {
          yield* on$(source$, (value) => write(value));
          yield* craftMethod('increment', () => update((count) => count + 1));
          const local = write;
          local(0);
        });
      `),
    ).toEqual([]);
  });

  it('reports the whole insertion context with a dedicated diagnostic', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        let leaked;
        state('counter', 0, function* (context) {
          leaked = context;
        });
      `),
    ).toEqual([CONTEXT_LEAK]);
  });

  it('reports a direct setter stored in an external variable', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        let leaked;
        state('counter', 0, function* ({ set }) {
          leaked = set;
        });
      `),
    ).toEqual([LEAK]);
  });

  it('follows context destructuring and aliases', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        let leaked;
        state('counter', 0, function* (context) {
          const { update: change } = context;
          const write = change;
          leaked = write;
        });
      `),
    ).toEqual([LEAK.replace('`set`', '`update`')]);
  });

  it('reports direct publication of a mutator as a method callback', async () => {
    expect(
      await lint(`
        import { craftMethod, state } from '@craft-ts/core';
        state('counter', 0, function* ({ set }) {
          yield* craftMethod('setValue', set);
        });
      `),
    ).toEqual([LEAK]);
  });

  it('reports renamed set/update/reset mutators and follows destructuring assignment', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        let leakedSet;
        let leakedUpdate;
        let leakedReset;
        state('counter', 0, function* (context) {
          const { set: write, update: change, reset: clear } = context;
          ({ set: leakedSet, update: leakedUpdate, reset: leakedReset } = context);
          leakedSet = write;
          leakedUpdate = change;
          leakedReset = clear;
        });
      `),
    ).toEqual([
      LEAK,
      LEAK.replace('`set`', '`update`'),
      LEAK.replace('`set`', '`reset`'),
      LEAK,
      LEAK.replace('`set`', '`update`'),
      LEAK.replace('`set`', '`reset`'),
    ]);
  });

  it('allows arrow wrappers and ignores non-Craft callbacks', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        const api: { set?: () => unknown } = {};
        const foreign = (callback: (context: { set: () => void }) => void) => callback({ set() {} });
        foreign(({ set }) => { api.set = () => set(); });
        state('counter', 0, function* ({ set }) {
          api.set = () => set(1);
        });
      `),
    ).toEqual([]);
  });

  it('reports a mutator assigned to a property of an external object', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        const api: { set?: (value: number) => unknown } = {};
        state('counter', 0, function* ({ set }) {
          api.set = set;
        });
      `),
    ).toEqual([LEAK]);
  });

  it('allows assigning a mutator to an object local to the insertion', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        state('counter', 0, function* ({ set }) {
          const localApi: { set?: (value: number) => unknown } = {};
          localApi.set = set;
        });
      `),
    ).toEqual([]);
  });

  it('follows factory aliases and ignores relative non-Craft imports', async () => {
    expect(
      await lint(`
        import * as craft from '@craft-ts/core';
        import { state } from '@craft-ts/core';
        import { state as legacyState } from './legacy-state';
        const makeState = state;
        const makeNamespaceState = craft.state;
        let leaked;
        makeState('counter', 0, function* ({ set }) { leaked = set; });
        makeNamespaceState('other', 0, function* ({ set }) { leaked = set; });
        legacyState('counter', 0, function* ({ set }) { leaked = set; });
      `),
    ).toEqual([LEAK, LEAK]);
  });

  it('handles rest/computed context aliases, containers, Object.assign, and bind', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        const api: Record<string, unknown> = {};
        state('counter', 0, function* (context) {
          const { ...rest } = context;
          const write = rest['set'];
          const holder = { set: write };
          const nestedHolder = { nested: { set: write } };
          const nestedValues = [[write]];
          const { set: extracted } = holder;
          const values = [write];
          const [extractedValue] = values;
          api.extracted = extracted;
          api.extractedValue = extractedValue;
          api.member = holder.set;
          api.nestedMember = nestedHolder.nested.set;
          api.index = values[0];
          api.nestedIndex = nestedValues[0][0];
          let alias = write;
          alias = 42;
          let notLeaked;
          notLeaked = alias;
          api.raw = write.bind(null);
          api.object = { get: () => write };
          api.array = [write];
          Object.assign(api, { set: write });
          Object.assign(api, { safe: () => write(1) });
        });
      `),
    ).toEqual([LEAK, LEAK, LEAK, LEAK, LEAK, LEAK, LEAK, LEAK, LEAK, LEAK]);
  });

  it('reports wrappers that return a raw mutator but allows wrappers that invoke it', async () => {
    expect(
      await lint(`
        import { craftExpose, craftMethod, state } from '@craft-ts/core';
        const api: Record<string, unknown> = {};
        state('counter', 0, function* ({ set }) {
          function getRaw() { return set; }
          api.raw = () => set;
          api.helper = getRaw;
          api.conditional = () => (true ? set : undefined);
          api.sequence = () => (void 0, set);
          api.and = () => (set && undefined);
          api.safe = () => set(1);
          yield* craftMethod('raw', () => set);
          yield* craftMethod('rawGenerator', function* () { return set; });
          yield* craftMethod('rawConditional', () => (true ? set : undefined));
          yield* craftMethod('safe', () => set(1));
          yield* craftExpose('rawObject', { get: () => set });
          yield* craftExpose('safeObject', { get: () => set(1) });
        });
      `),
    ).toEqual([LEAK, LEAK, LEAK, LEAK, LEAK, LEAK, LEAK, LEAK]);
  });

  it('reports an external array retaining an aliased mutator', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        const handlers: unknown[] = [];
        const registry = handlers;
        state('counter', 0, function* ({ set }) {
          const write = set;
          registry['push'](write);
          handlers.unshift({ write });
          handlers.splice(0, 0, write);
        });
      `),
    ).toEqual([LEAK, LEAK, LEAK]);
  });

  it('does not assume that a custom push method or splice deletion stores its argument', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        const logger = { push(value: unknown) { void value; } };
        const handlers: unknown[] = [];
        const custom: unknown[] = [];
        const customAlias = custom;
        customAlias.push = () => 0;
        state('counter', 0, function* ({ set }) {
          logger.push(set);
          custom.push(set);
          handlers.splice(0, Number(set));
          const local: unknown[] = [];
          local.push(set);
        });
      `),
    ).toEqual([]);
  });

  it('keeps capabilities on paths where a conditional overwrite may not run', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        declare const flag: boolean;
        let leaked;
        state('counter', 0, function* ({ set }) {
          let write = set;
          if (flag) write = () => {};
          leaked = write;
          flag && (write = () => {});
          leaked = write;
        });
      `),
    ).toEqual([LEAK, LEAK]);
  });

  it('does not cross branches or retain an alias cleared on both branches', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        declare const flag: boolean;
        let leaked;
        state('counter', 0, function* ({ set }) {
          let write = () => {};
          if (flag) write = set;
          else leaked = write;
          if (flag) write = () => {};
          else write = () => {};
          false && (write = set);
          leaked = write;
          write = set;
          true && (write = () => {});
          leaked = write;
        });
      `),
    ).toEqual([]);
  });

  it('does not treat local function bodies as executed in declaration order', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        let leaked;
        state('counter', 0, function* ({ set, update }) {
          let clean = () => {};
          let write = set;
          function notCalled() {
            write = () => {};
            clean = update;
          }
          leaked = clean;
          leaked = write;
        });
      `),
    ).toEqual([LEAK]);
  });

  it('still checks explicit escapes within deferred callbacks', async () => {
    expect(
      await lint(`
        import { on$, state } from '@craft-ts/core';
        declare const change$: unknown;
        let leaked;
        state('counter', 0, function* ({ set }) {
          function listener() {
            const write = set;
            leaked = write;
          }
          yield* on$(change$, listener);
        });
      `),
    ).toEqual([LEAK]);
  });

  it('follows writes into fresh local containers that escape later', async () => {
    expect(
      await lint(`
        import { state } from '@craft-ts/core';
        let leaked;
        const handlers: unknown[] = [];
        state('counter', 0, function* ({ set }) {
          const write = set;
          const list: unknown[] = [];
          const alias = list;
          alias.push(write);
          leaked = list;
          const holder: { write?: unknown } = {};
          holder.write = write;
          handlers.push(holder);
          leaked = holder.write;
          holder.write = undefined;
          leaked = holder;
          list.pop();
          leaked = list;
          let original = write;
          Object.assign(holder, { write: original });
          original = undefined;
          leaked = holder;
        });
      `),
    ).toEqual([LEAK, LEAK, LEAK, LEAK]);
  });

  it('follows an aliased state insertion pipe', async () => {
    expect(
      await lint(`
        import { insertStatePipe as pipe } from '@craft-ts/core';
        let leaked;
        pipe(function* ({ set: write }) {
          leaked = write;
        });
      `),
    ).toEqual([LEAK]);
  });
});

async function lint(source: string): Promise<string[]> {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        },
        plugins: { local: { rules: { rule: rule as never } } },
        rules: { 'local/rule': 'error' },
      },
    ],
  });
  const [result] = await eslint.lintText(source, { filePath: 'fixture.ts' });
  return result.messages.map((message) => message.message);
}
