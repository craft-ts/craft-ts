import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const craftSourceNameMatchRule = require('./craft-source-name-match.cjs');

const tempDirectories: string[] = [];

describe('craft-source-name-match', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('accepts a const whose first arg matches its name', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { source$ } from '@craft-ts/core';

        const reset$ = source$('reset$');
        const query$ = source$<string, 'query$'>('query$');
      `,
    });

    expect(messages).toEqual([]);
  });

  it('accepts a class property whose first arg matches its name', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { source$ } from '@craft-ts/core';

        export class DemoComponent {
          readonly reset$ = source$('reset$');
        }
      `,
    });

    expect(messages).toEqual([]);
  });

  it('reports, without fixing, a mismatched source$ an insertion exposes', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/demo.ts': `
import { source$, state } from '@craft-ts/core';

state('counter', 0, function* () {
  const resetAll$ = yield* source$<void, 'wrong'>('wrong');
});
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([
      "source$ first argument 'wrong' must match the declared name 'resetAll$'.",
    ]);
    // Renaming it would rename the state's public emit method `wrong`.
    expect(output).toContain("source$<void, 'wrong'>('wrong')");
  });

  it('writes the name next to T once T is written, even on an exposed source', async () => {
    const files = {
      'src/app/demo.ts': `
import { source$, state } from '@craft-ts/core';

const query$ = source$<string>('query$');
state('counter', 0, function* () {
  const resetAll$ = yield* source$<void>('resetAll$');
});
`,
    };
    const { messages } = await lintFixture(files);
    const { output } = await lintFixture(files, { fix: true });

    expect(messages).toEqual([
      "source$<string>('query$') does not infer its name once a type argument is written: write source$<string, 'query$'>('query$').",
      "source$<void>('resetAll$') does not infer its name once a type argument is written: write source$<void, 'resetAll$'>('resetAll$').",
    ]);
    expect(output).toContain("source$<string, 'query$'>('query$')");
    expect(output).toContain("source$<void, 'resetAll$'>('resetAll$')");
  });

  it('aligns a mismatched name type argument with the name', async () => {
    const files = {
      'src/app/demo.ts': `
import { source$ } from '@craft-ts/core';

export function* service() {
  yield* source$<string, 'other$'>('query$');
}
`,
    };
    const { messages } = await lintFixture(files);
    const { output } = await lintFixture(files, { fix: true });

    expect(messages).toEqual([
      "source$ type argument 'other$' must match its name 'query$'.",
    ]);
    expect(output).toContain("source$<string, 'query$'>('query$')");
  });

  it('reports a missing first arg on a const', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { source$ } from '@craft-ts/core';

        const reset$ = source$<void>();
      `,
    });

    expect(messages).toEqual([
      "source$ must be called with a string literal name matching 'reset$' as the first argument.",
    ]);
  });

  it('auto-fixes a mismatched first arg', async () => {
    const { output } = await lintFixture(
      {
        'src/app/demo.ts': `
          import { source$ } from '@craft-ts/core';

          const reset$ = source$('wrong');
          const query$ = source$<string, 'wrong'>('wrong');
        `,
      },
      { fix: true },
    );

    expect(output).toContain("source$('reset$')");
    expect(output).toContain("source$<string, 'query$'>('query$')");
  });

  it('auto-fixes a missing first arg', async () => {
    const { output } = await lintFixture(
      {
        'src/app/demo.ts': `
          import { source$ } from '@craft-ts/core';

          const reset$ = source$<void>();
        `,
      },
      { fix: true },
    );

    expect(output).toContain("source$<void, 'reset$'>('reset$')");
  });

  it('ignores source$ calls not assigned to a known name', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { source$ } from '@craft-ts/core';

        export function createSource() {
          return source$('reset$');
        }
      `,
    });

    expect(messages).toEqual([]);
  });
});

async function lintFixture(
  files: Record<string, string>,
  options: { fix?: boolean; filePath?: string } = {},
): Promise<{ messages: string[]; output: string | undefined }> {
  const tempDirectory = await mkdtemp(
    join(tmpdir(), 'craft-source-name-match-rule-'),
  );
  tempDirectories.push(tempDirectory);

  const outputPath = options.filePath ?? 'src/app/demo.ts';

  await writeFixtureFiles(tempDirectory, {
    'tsconfig.json': JSON.stringify(
      {
        compilerOptions: {
          module: 'preserve',
          strict: true,
          target: 'ES2022',
        },
        include: ['src/**/*.ts'],
      },
      null,
      2,
    ),
    'src/craft-core.d.ts': `
      declare module '@craft-ts/core' {
        export declare function source$<T>(...args: unknown[]): unknown;
      }
    `,
    ...files,
  });

  const eslint = new ESLint({
    cwd: tempDirectory,
    fix: options.fix,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
          },
        },
        plugins: {
          local: {
            rules: {
              'craft-source-name-match': craftSourceNameMatchRule as never,
            },
          },
        },
        rules: {
          'local/craft-source-name-match': 'error',
        },
      },
    ],
  });

  const results = await eslint.lintFiles(['src/**/*.ts']);
  if (options.fix) {
    await ESLint.outputFixes(results);
  }

  return {
    messages: results.flatMap((result) =>
      result.messages.map((message) => message.message),
    ),
    output: await readFile(join(tempDirectory, outputPath), 'utf8'),
  };
}

async function writeFixtureFiles(
  rootDirectory: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [relativePath, source] of Object.entries(files)) {
    const filePath = join(rootDirectory, relativePath);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, source.trimStart(), 'utf8');
  }
}
