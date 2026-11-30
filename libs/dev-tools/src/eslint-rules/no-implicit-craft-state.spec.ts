import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-implicit-craft-state.cjs');

async function lint(code: string) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [{
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser as unknown as Linter.Parser },
      plugins: { local: { rules: { rule } } },
      rules: { 'local/rule': 'error' },
    }],
  });
  const [result] = await eslint.lintText(code, { filePath: 'fixture.ts' });
  return result.messages.map(({ messageId }) => messageId);
}

describe('no-implicit-craft-state', () => {
  it('reports both accumulated streams inside a service, including aliases and namespaces', async () => {
    expect(await lint(`
      import { craftService as service } from '@craft-ts/core';
      import { scan as accumulate } from '@craft-ts/stream';
      import * as stream from '@craft-ts/stream';
      service({ name: 'counter' }, function* () {
        const enabled = events.pipe(accumulate((v) => !v, false));
        yield* streamSignal('model', events.pipe(stream.scan(reduce, initial)));
      });
    `)).toEqual(['scan', 'scan']);
  });

  it('allows scan outside Craft entities and unrelated or shadowed functions', async () => {
    expect(await lint(`
      import { craftService } from '@craft-ts/core';
      import { scan } from '@craft-ts/stream';
      const op = scan(reduce, 0);
      craftService({ name: 'x' }, function* () {
        function run(scan) { return scan(); }
        return run(other);
      });
    `)).toEqual([]);
  });

  it('reports module state mutations, including writes in helper functions', async () => {
    expect(await lint(`
      import { craftService } from '@craft-ts/core';
      let count = 0;
      const model = { nested: { value: 0 } };
      const items = [];
      const cache = new Map();
      function change() { count++; model.nested.value = 1; items.push(1); cache.set('a', 1); }
      craftService({ name: 'x' }, function* () { change(); });
    `)).toEqual(['moduleState', 'moduleState', 'moduleState', 'moduleState']);
  });

  it('reports module state in a file whose only entity is a component from @craft-ts/component', async () => {
    expect(await lint(`
      import { craftComponent, div } from '@craft-ts/component';
      let count = 0;
      export const Counter = craftComponent('counter', {}, () => { count++; return div([]); });
    `)).toEqual(['moduleState']);
    expect(await lint(`
      import * as component from '@craft-ts/component';
      let count = 0;
      export const Counter = component.craftComponent('counter', {}, () => { count++; return component.div([]); });
    `)).toEqual(['moduleState']);
  });

  it('accepts immutable initial values, local scratch variables and primitive calls', async () => {
    expect(await lint(`
      import { craftService, state } from '@craft-ts/core';
      const initial = { count: 0 };
      const service = craftService({ name: 'x' }, function* () {
        let scratch = 0;
        scratch++;
        const count = yield* state('count', initial, ({ set }) => ({ reset: () => set(initial) }));
        yield* count.reset();
      });
    `)).toEqual([]);
  });

  it('does not constrain standalone utility modules or confuse shadowed names', async () => {
    expect(await lint(`
      let count = 0; count++;
    `)).toEqual([]);
    expect(await lint(`
      import { craftService } from '@craft-ts/core';
      const model = { value: 0 };
      function f(model) { model.value++; }
      craftService({ name: 'x' }, function* () { f({ value: 0 }); });
    `)).toEqual([]);
  });
});
