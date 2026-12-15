import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint } from 'eslint';
import ts from 'typescript';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

describe('prefer-relative-heading autofix', () => {
  it('imports heading and drops the h2 import it no longer needs', async () => {
    const { output, directory } = await fix(`
      import { div, h2 } from '@craft-ts/component';

      export const view = div([h2('Section')]);
    `);

    expect(output).toContain(
      "import { div, heading } from '@craft-ts/component';",
    );
    expect(output).toContain("div([heading('Section')])");
    expect(diagnostics(directory)).toEqual([]);
  });

  it('removes the whole import when h2 was its only name, and adds heading after the last import', async () => {
    const { output, directory } = await fix(`
      import { h2 } from '@craft-ts/component';
      import { something } from './something';

      export const view = [h2('Section'), something];
    `);

    expect(output).not.toContain('h2');
    expect(output).toContain("import { heading } from '@craft-ts/component';");
    expect(diagnostics(directory)).toEqual([]);
  });

  it('imports heading when the file has no import from the component package', async () => {
    const { output, directory } = await fix(
      `
      import { something } from './something';

      export const view = [h2('Section'), something];
    `,
      { withoutPackageImport: true },
    );

    expect(output).toContain("import { heading } from '@craft-ts/component';");
    expect(output).toContain("heading('Section')");
    expect(diagnostics(directory, ['h2'])).toEqual([]);
  });

  it('adds heading to the existing value import of the package, whatever its other names', async () => {
    const { output, directory } = await fix(`
      import type { Thing } from '@craft-ts/component';
      import { div } from '@craft-ts/component';

      export const view: Thing = div([h2('Section')]);
    `);

    expect(output).toContain(
      "import { div, heading } from '@craft-ts/component';",
    );
    expect(output).toContain(
      "import type { Thing } from '@craft-ts/component';",
    );
    expect(output!.match(/\bimport\b[^;]*\bheading\b/g)).toHaveLength(1);
    expect(diagnostics(directory)).toEqual([]);
  });

  it('does not duplicate a heading import that is already there, even under an alias', async () => {
    const plain = await fix(`
      import { h2, heading } from '@craft-ts/component';

      export const view = [h2('A'), heading('B')];
    `);
    expect(plain.output).toContain(
      "import { heading } from '@craft-ts/component';",
    );
    expect(plain.output).toContain("heading('A')");
    expect(diagnostics(plain.directory)).toEqual([]);

    const aliased = await fix(`
      import { h2, heading as title } from '@craft-ts/component';

      export const view = [h2('A'), title('B')];
    `);
    expect(aliased.output).toContain(
      "import { heading as title } from '@craft-ts/component';",
    );
    expect(aliased.output).toContain("title('A')");
    expect(diagnostics(aliased.directory)).toEqual([]);
  });

  it('keeps the h2 import while h2 is still used elsewhere', async () => {
    const { output, directory } = await fix(`
      import { h2 } from '@craft-ts/component';

      export const view = [h2('A'), h2('B')];
      export const reference = h2;
    `);

    expect(output).toContain("heading('A')");
    expect(output).toContain("heading('B')");
    expect(output).toContain('export const reference = h2;');
    expect(output).toMatch(
      /import \{ h2, heading \} from '@craft-ts\/component';/,
    );
    expect(diagnostics(directory)).toEqual([]);
  });

  it('is stable: a second pass finds nothing left to fix', async () => {
    const first = await fix(`
      import { div, h1, h2 } from '@craft-ts/component';

      export const view = div([h1('Title'), h2('Section')]);
    `);
    expect(first.output).toContain(
      "import { div, heading } from '@craft-ts/component';",
    );

    const second = await fix(first.output!);
    expect(second.messages).toEqual([]);
    expect(second.output).toBe(first.output);
  });
});

async function fix(
  source: string,
  options: { withoutPackageImport?: boolean } = {},
): Promise<{ output: string; directory: string; messages: string[] }> {
  const directory = await mkdtemp(join(tmpdir(), 'prefer-relative-heading-'));
  tempDirectories.push(directory);
  const files: Record<string, string> = {
    // Resolved through node_modules like a real package: an ambient
    // `declare module` would expose its own exports and hide a missing import.
    'node_modules/@craft-ts/component/package.json': JSON.stringify({
      name: '@craft-ts/component',
      types: './index.d.ts',
    }),
    'node_modules/@craft-ts/component/index.d.ts': `
      export type Thing = unknown;
      export declare function div(...args: any[]): any;
      export declare function h1(...args: any[]): any;
      export declare function h2(...args: any[]): any;
      export declare function heading(...args: any[]): any;
    `,
    'src/something.ts': 'export const something = 1;',
    'src/demo.ts': source,
  };
  if (options.withoutPackageImport) {
    files['src/globals.d.ts'] = 'declare function h2(...args: any[]): any;';
  }
  for (const [relative, content] of Object.entries(files)) {
    const filePath = join(directory, relative);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, content.trimStart(), 'utf8');
  }
  // `./something` is resolved relative to src/demo.ts.
  const eslint = new ESLint({
    cwd: directory,
    fix: true,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tsParser },
        plugins: { 'craft-ts': plugin },
        rules: { 'craft-ts/prefer-relative-heading': 'error' },
      },
    ],
  });
  const results = await eslint.lintFiles(['src/demo.ts']);
  await ESLint.outputFixes(results);
  return {
    output: await readFile(join(directory, 'src/demo.ts'), 'utf8'),
    directory,
    messages: results.flatMap((result) =>
      result.messages.map((message) => message.message),
    ),
  };
}

// What the compiler says about the fixed file: unresolved names and dead
// imports (`noUnusedLocals`), minus the names a test lists as expected.
function diagnostics(directory: string, ignoredNames: string[] = []): string[] {
  const filePath = join(directory, 'src/demo.ts');
  const program = ts.createProgram({
    rootNames: [filePath, join(directory, 'src/globals.d.ts')].filter((path) =>
      ts.sys.fileExists(path),
    ),
    options: {
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noUnusedLocals: true,
      target: ts.ScriptTarget.ES2022,
      noEmit: true,
      skipLibCheck: true,
    },
  });
  return program
    .getSemanticDiagnostics(program.getSourceFile(filePath))
    .map((diagnostic) =>
      ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
    )
    .filter(
      (message) => !ignoredNames.some((name) => message.includes(`'${name}'`)),
    );
}
