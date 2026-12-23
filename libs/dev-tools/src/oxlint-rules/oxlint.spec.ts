import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const { typeServices } = require('./rule-types.cjs');

const rulesDirectory = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));

const FIXTURES = {
  // Only the types tell that the resolved service has an effect.
  'typed.ts': `
    import { craftComputed, craftEffect, craftPrivate, craftService, state } from '@craft-ts/core';

    export const { Clock, provideClock } = craftService(
      { name: 'Clock', providedIn: 'toProvide' },
      function* () {
        const now = yield* state('now', 0);
        yield* craftPrivate(craftEffect('tick', () => { void now; }));
      },
    );

    export const { Dashboard, provideDashboard } = craftService(
      { name: 'Dashboard', providedIn: 'toProvide' },
      function* () {
        yield* craftComputed('label', function* () {
          const inside = yield* Clock();
          return yield* inside.now();
        });
      },
    );
  `,
  // An interface holds its members in `body`, a type literal in `members`.
  'facade.ts': `
    interface CounterState {
      (): number;
      set(value: number): void;
      update(change: (value: number) => number): void;
    }
    export type Counter = CounterState;
  `,
  // Looking for the call sites walks the whole program, its comments included.
  'methods.ts': `
    import { craftMethod, queryParams } from '@craft-ts/core';
    // A comment is no node.
    const pagination = queryParams('pagination', {}, function* ({ patch }) {
      yield* craftMethod('nextPage', () => patch({ page: 2 }));
    });
    button({ click: pagination.nextPage });
    button({ click: pagination.nextPage });
  `,
  // The same mistake twice, the first one silenced with its reason.
  'silenced.ts': `
    // oxlint-disable-next-line craft-ts/no-throw -- the host expects an exception
    export const silenced = () => { throw new Error('silenced'); };
    export const reported = () => { throw new Error('reported'); };
  `,
};

let directory: string;
let diagnostics: { filename: string; code: string; message: string }[];

beforeAll(async () => {
  // Inside the workspace: elsewhere, every `@craft-ts` import would be `any`.
  const parent = join(repoRoot, 'tmp');
  await mkdir(parent, { recursive: true });
  directory = await mkdtemp(join(parent, 'oxlint-plugin-'));
  await Promise.all([
    ...Object.entries(FIXTURES).map(([name, text]) =>
      writeFile(join(directory, name), text),
    ),
    writeFile(
      join(directory, 'tsconfig.json'),
      JSON.stringify({
        extends: '../../tsconfig.base.json',
        compilerOptions: { strict: true, noEmit: true },
        include: ['*.ts'],
      }),
    ),
    writeFile(
      join(directory, 'lint.json'),
      JSON.stringify({
        categories: { correctness: 'off' },
        jsPlugins: plugin.configs.recommended.jsPlugins,
        rules: Object.fromEntries(
          Object.keys(plugin.rules).map((name) => [
            `craft-ts/${name}`,
            'error',
          ]),
        ),
      }),
    ),
  ]);
  diagnostics = await runOxlint();
}, 60_000);

afterAll(() => rm(directory, { recursive: true, force: true }));

function runOxlint(): Promise<typeof diagnostics> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [
        join(repoRoot, 'node_modules/oxlint/bin/oxlint'),
        '--config',
        'lint.json',
        '--no-ignore',
        '--format',
        'json',
        '.',
      ],
      { cwd: directory, maxBuffer: 2 ** 24 },
      (_, stdout, stderr) => {
        try {
          resolve(JSON.parse(stdout).diagnostics);
        } catch {
          reject(new Error(`${stdout}${stderr}`));
        }
      },
    );
  });
}

const codes = (file: string) =>
  diagnostics
    .filter(({ filename }) => filename.endsWith(file))
    .map(({ code }) => code);

describe('the Craft rules under Oxlint', () => {
  it('runs every rule without a crash', () => {
    expect(
      diagnostics.filter(({ code, message }) => !code || /Error/.test(message)),
    ).toEqual([]);
  });

  it('gives types to the rules that read them', () => {
    expect(codes('typed.ts')).toContain(
      'craft-ts(no-craft-computed-side-effects)',
    );
  });

  it('reads the members of an interface', () => {
    expect(codes('facade.ts')).toContain('craft-ts(no-state-facade)');
  });

  it('compares the methods of a program that has comments', () => {
    expect(codes('methods.ts')).toContain(
      'craft-ts(no-reused-primitive-method)',
    );
  });

  it('silences a rule where a directive says so', () => {
    expect(
      codes('silenced.ts').filter((code) => code === 'craft-ts(no-throw)'),
    ).toHaveLength(1);
  });

  it('gives types to every rule that reads `parserServices`', () => {
    const untyped = readdirSync(rulesDirectory)
      .filter((name) => name.endsWith('.cjs'))
      // The helpers those rules share, not rules themselves.
      .filter((name) => name.replace('.cjs', '') in plugin.rules)
      .filter((name) => {
        const source = readFileSync(join(rulesDirectory, name), 'utf8');
        return (
          /parserServices|computed-read-safety\.cjs/.test(source) &&
          !source.includes('withTypes(')
        );
      });
    expect(untyped).toEqual([]);
  });
});

describe('the types given to a rule', () => {
  /** The type of the initializer of the only `const` of `text`. */
  function typeOf(file: string, text: string, expression: string): string {
    const { program, esTreeNodeToTSNodeMap } = typeServices(file, text);
    const start = text.indexOf(expression);
    const node = { range: [start, start + expression.length] };
    const checker = program.getTypeChecker();
    return checker.typeToString(
      checker.getTypeAtLocation(esTreeNodeToTSNodeMap.get(node)),
    );
  }

  it('follow the text of the editor, not the saved one', async () => {
    const file = join(directory, 'facade.ts');
    expect(typeOf(file, `export const a = [1].at(0);`, '[1]')).toBe('number[]');
    expect(typeOf(file, `export const a = ['x'].at(0);`, "['x']")).toBe(
      'string[]',
    );
  });

  it('are missing for a file no tsconfig holds', () => {
    expect(typeServices(join(directory, 'elsewhere.ts'), '')).toEqual({});
  });
});
