import { createRequire } from 'node:module';
import tsParser from '@typescript-eslint/parser';
import { ESLint, type Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-multiple-source-emissions.cjs');
const recommended = require('./recommended-config.cjs');
const plugin = require('./index.cjs');

async function lint(code: string, filePath = 'demo.ts') {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        },
        plugins: { local: { rules: { rule } } },
        rules: { 'local/rule': 'error' },
      },
    ],
  });
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages;
}

const imports = `import { source$, sourceGroup$ } from '@craft-ts/core';`;

describe('no-multiple-source-emissions', () => {
  it('is registered and recommended at error severity', () => {
    expect(plugin.rules['no-multiple-source-emissions']).toBe(rule);
    expect(recommended['craft-ts/no-multiple-source-emissions']).toBe('error');
  });

  it('accepts one emit site per source and one call site per group member', async () => {
    const messages = await lint(`${imports}
      type PatchBatch = string[];
      const reset$ = source$('reset$');
      const localPatches$ = sourceGroup$<PatchBatch>()('localPatches$', [
        'boxSelected',
        'boxMoved',
      ]);
      function reset() { reset$.emit(); }
      function select(patches: PatchBatch) { localPatches$.boxSelected(patches); }
      function dragTo(patches: PatchBatch) {
        for (const patch of patches) localPatches$['boxMoved']([patch]);
      }
    `);

    expect(messages).toEqual([]);
  });

  it('reports every emit site after the first one of a source$', async () => {
    const messages = await lint(`${imports}
      const localPatches$ = source$<string[], 'localPatches$'>('localPatches$');
      function select() { localPatches$.emit(['select']); }
      function rename() { localPatches$.emit(['rename']); }
      function dragTo() { localPatches$['emit'](['move']); }
    `);

    expect(messages.map((message) => message.line)).toEqual([4, 5]);
    expect(messages[0].message).toBe(
      "'localPatches$' is emitted from 3 places. Turn it into a sourceGroup$ with one named member per emission site, so each call says why it emits.",
    );
  });

  it('reports a group member called from two places, through simple aliases too', async () => {
    const messages = await lint(`${imports}
      const group$ = sourceGroup$<number>()('group$', ['moved', 'renamed']);
      const alias$ = group$;
      const moved = group$.moved;
      group$.moved(1);
      alias$.moved(2);
      moved(3);
      group$.renamed(4);
    `);

    expect(messages).toHaveLength(2);
    expect(messages[0].message).toBe(
      "'group$.moved' is called from 3 places. Give each emission site its own sourceGroup$ member.",
    );
  });

  it('follows class properties, yield* and renamed imports', async () => {
    const messages = await lint(`
      import { source$ as createSource } from '@craft-ts/core';
      class Store {
        private readonly saved$ = createSource('saved$');
        save() { this.saved$.emit(); }
        autosave() { this.saved$.emit(); }
      }
      function* insertion() {
        const ping$ = yield* createSource('ping$');
        ping$.emit();
        ping$.emit();
      }
    `);

    expect(messages.map((message) => message.line)).toEqual([6, 11]);
  });

  it('keeps same-named sources of different scopes apart', async () => {
    const messages = await lint(`${imports}
      function first() { const reset$ = source$('reset$'); reset$.emit(); }
      function second() { const reset$ = source$('reset$'); reset$.emit(); }
    `);

    expect(messages).toEqual([]);
  });

  it('lets test files drive a source as often as they need', async () => {
    const messages = await lint(
      `${imports}
      const reset$ = source$('reset$');
      reset$.emit();
      reset$.emit();
    `,
      'demo.spec.ts',
    );

    expect(messages).toEqual([]);
  });

  it('ignores emitters that are not core sources', async () => {
    const messages = await lint(`
      import { source$ } from 'somewhere-else';
      declare const other: { emit(): void };
      const local$ = source$('local$');
      other.emit();
      other.emit();
      local$.emit();
      local$.emit();
    `);

    expect(messages).toEqual([]);
  });
});
