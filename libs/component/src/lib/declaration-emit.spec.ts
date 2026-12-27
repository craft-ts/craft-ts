import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '../../../..');
const fixture = 'libs/component/declaration-emit';

/**
 * A library built on Craft — a service, a service to provide with its
 * `provide*` function, a service with a query, a mutation and a computed
 * value, a component consuming a service with inputs and an output or through
 * its shortcuts, sealed or not, and a generic component — must emit its declaration files.
 *
 * Its exports have inferred types made of core's and component's types. Each
 * of those a `.d.ts` reaches must be nameable from another package: exported
 * through `@craft-ts/core`, `@craft-ts/component` or their `/internal` entry,
 * never a structure with a `unique symbol` key (TS4023, TS4118), never so
 * expanded TypeScript refuses to serialize it (TS7056), never a path into
 * another package's sources (TS2742, TS2883).
 *
 * Both compilers run: `tsrs` (TypeScript 7) is the one of the workspace and of the package
 * builds, `typescript` 6 the one a consumer's `@nx/js:tsc` still builds with.
 */
const compilers = {
  tsrs: {
    command: join(workspaceRoot, 'node_modules/.bin/tsrs'),
    args: [] as string[],
  },
  'typescript 6': {
    command: process.execPath,
    args: [join(workspaceRoot, 'node_modules/typescript/bin/tsc')],
  },
};

/** The fixture's declaration size, bytes: a bound on what a `.d.ts` spells out. */
const MAX_DECLARATION_BYTES = 120_000;

const outputs: string[] = [];
afterAll(() => {
  for (const output of outputs)
    rmSync(output, { recursive: true, force: true });
});

const filesUnder = (directory: string): string[] =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });

const emit = (compiler: keyof typeof compilers) => {
  mkdirSync(join(workspaceRoot, 'tmp'), { recursive: true });
  const outDir = mkdtempSync(join(workspaceRoot, 'tmp', 'declaration-emit-'));
  outputs.push(outDir);
  const { command, args } = compilers[compiler];
  let diagnostics = '';
  try {
    execFileSync(
      command,
      [
        ...args,
        '-p',
        `${fixture}/tsconfig.json`,
        '--outDir',
        outDir,
        '--pretty',
        'false',
      ],
      { cwd: workspaceRoot, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 },
    );
  } catch (error) {
    diagnostics = String((error as { stdout?: unknown }).stdout ?? error);
  }
  const emitted = join(outDir, fixture, 'src');
  const declarations = filesUnder(emitted)
    .filter((file) => file.endsWith('.d.ts'))
    .map((file) => ({
      file: relative(emitted, file),
      text: readFileSync(file, 'utf8'),
    }));
  return { diagnostics, declarations };
};

describe.each(Object.keys(compilers) as (keyof typeof compilers)[])(
  'declaration emit of a library built on Craft (%s)',
  (compiler) => {
    const result = (() => {
      let cached: ReturnType<typeof emit> | undefined;
      return () => (cached ??= emit(compiler));
    })();

    it('emits every declaration without an error', () => {
      const { diagnostics, declarations } = result();
      expect(diagnostics).toBe('');
      expect(declarations.map(({ file }) => file).sort()).toEqual([
        'components.d.ts',
        'counter.d.ts',
        'index.d.ts',
        'tables.d.ts',
        'theme.d.ts',
        'todos.d.ts',
      ]);
    }, 120_000);

    it('names core and component types through their packages only', () => {
      const references = result().declarations.flatMap(({ file, text }) =>
        [...text.matchAll(/import\("([^"]+)"\)/g)].map(
          ([, specifier]) => `${file}: ${specifier}`,
        ),
      );
      expect(
        references.filter(
          (reference) => !/: (@craft-ts\/[\w/-]+|\.\/[\w.-]+)$/.test(reference),
        ),
      ).toEqual([]);
    }, 120_000);

    it('keeps the declarations small', () => {
      const bytes = result().declarations.reduce(
        (total, { text }) => total + text.length,
        0,
      );
      expect(bytes).toBeLessThan(MAX_DECLARATION_BYTES);
    }, 120_000);
  },
);

/**
 * The package's own declarations. A relative import TypeScript writes there
 * must name a file: `import("..")` gets no `.js` extension at publication and
 * cannot be resolved under `moduleResolution: nodenext`.
 */
describe('declaration emit of @craft-ts/component', () => {
  it('never imports a directory', () => {
    mkdirSync(join(workspaceRoot, 'tmp'), { recursive: true });
    const outDir = mkdtempSync(join(workspaceRoot, 'tmp', 'declaration-emit-'));
    outputs.push(outDir);
    execFileSync(
      compilers.tsrs.command,
      [
        '-p',
        `${fixture}/package/tsconfig.json`,
        '--outDir',
        outDir,
        '--pretty',
        'false',
      ],
      { cwd: workspaceRoot, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 },
    );
    const directoryImports = filesUnder(join(outDir, 'libs/component/src'))
      .filter((file) => file.endsWith('.d.ts'))
      .flatMap((file) =>
        [
          ...readFileSync(file, 'utf8').matchAll(/import\("(\.|\.\.)\/?"\)/g),
        ].map(([found]) => `${relative(outDir, file)}: ${found}`),
      );
    expect(directoryImports).toEqual([]);
  }, 120_000);
});
