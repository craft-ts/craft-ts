import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const rule = require('./no-throw.cjs');

describe('no-throw', () => {
  it('reports throw statements and auto-fixes them to craftException returns', async () => {
    const linter = createOxlint(true);
    const [result] = linter.lintText(
      `
        import { craftGen } from '@craft-ts/core';

        const load = craftGen(function* () {
          throw new Error('failed');
        });

        function* refresh() {
          throw new Error('refresh failed');
        }
      `,
      'demo.ts',
    );

    expect(result.messages).toEqual([]);
    expect(result.output).toContain(
      "import { craftGen, craftException } from '@craft-ts/core';",
    );
    expect(result.output).toContain(
      "return craftException({ code: 'UNEXPECTED_ERROR' }, { error: new Error('failed') });",
    );
  });

  it('adds the Craft import when the file has no core import', async () => {
    const linter = createOxlint(true);
    const [result] = linter.lintText(
      `function* load() { throw error; }`,
      'demo.ts',
    );

    expect(result.messages).toEqual([]);
    expect(result.output).toContain(
      "import { craftException } from '@craft-ts/core';",
    );
    expect(result.output).toContain(
      "return craftException({ code: 'UNEXPECTED_ERROR' }, { error: error });",
    );
  });

  it('does not reuse a type-only craftException import as a runtime binding', async () => {
    const linter = createOxlint(true);
    const [result] = linter.lintText(
      `
        import type { craftException } from '@craft-ts/core';
        function* load() { throw error; }
      `,
      'demo.ts',
    );

    expect(result.messages).toEqual([]);
    expect(result.output).toContain(
      "import { craftException } from '@craft-ts/core';",
    );
    expect(result.output).not.toContain('import type');
  });

  it('keeps the other names of a type-only import', async () => {
    const [result] = createOxlint(true).lintText(`
      import type { craftException, Query } from '@craft-ts/core';
      function* load(query: Query) { throw query; }
    `);

    expect(result.output).toContain(
      "import type { Query } from '@craft-ts/core';\nimport { craftException } from '@craft-ts/core';",
    );
  });

  it('reports but does not auto-fix throws outside a function body', async () => {
    const linter = createOxlint(true);
    const [result] = linter.lintText(`throw new Error('failed');`, 'demo.ts');

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].message).toContain('throw is forbidden');
    expect(result.output).toBeUndefined();
  });

  it('allows code without throw statements', async () => {
    const linter = createOxlint(false);
    const [result] = linter.lintText(
      `function* load() { return craftException({ code: 'FAILED' }); }`,
      'demo.ts',
    );

    expect(result.messages).toEqual([]);
  });
});

function createOxlint(fix: boolean) {
  return new RuleLinter({
    fix,
    plugins: { local: { rules: { 'no-throw': rule } } },
    rules: { 'local/no-throw': 'error' },
  });
}
