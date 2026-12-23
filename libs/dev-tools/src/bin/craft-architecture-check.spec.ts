import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import {
  parseArchitectureCheckArgs,
  runArchitectureCheck,
} from './craft-architecture-check.js';

describe('craft architecture check arguments', () => {
  it('keeps the default full-project scope when --include is omitted', () => {
    expect(parseArchitectureCheckArgs([]).include).toEqual([]);
  });

  it('accepts multiple source scopes without changing other options', () => {
    expect(
      parseArchitectureCheckArgs([
        '--project',
        'apps/example/tsconfig.graph.json',
        '--target',
        'production',
        '--include',
        'apps/example/src',
        '--include',
        'libs/example/src',
      ]),
    ).toMatchObject({
      tsConfigFilePath: 'apps/example/tsconfig.graph.json',
      target: 'production',
      include: ['apps/example/src', 'libs/example/src'],
    });
  });

  it('rejects an include flag without a source path', () => {
    for (const args of [
      ['--include'],
      ['--include', '--target', 'production'],
    ]) {
      expect(() => parseArchitectureCheckArgs(args)).toThrow(
        '--include requires a source path.',
      );
    }
  });
});

describe('architecture source scopes', () => {
  it('requires each explicit scope to match a project source file (not a sibling path)', () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'craft-architecture-scope-'));
    try {
      mkdirSync(join(rootDir, 'src-other'));
      writeFileSync(
        join(rootDir, 'src-other', 'utility.ts'),
        'export const value = 1;',
      );
      writeFileSync(
        join(rootDir, 'tsconfig.json'),
        JSON.stringify({ include: ['src-other'] }),
      );
      const options = { rootDir, target: 'development' as const };
      expect(() =>
        runArchitectureCheck({ ...options, include: ['src-other', 'src'] }),
      ).toThrow(/Source path "src" did not match/);
      expect(() =>
        runArchitectureCheck({ ...options, include: ['src-other/utility.ts'] }),
      ).not.toThrow();
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });
});

it.skipIf(process.platform === 'win32')(
  'runs the published CLI through a node_modules/.bin symlink',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'craft-architecture-bin-'));
    try {
      await build({
        configFile: false,
        logLevel: 'silent',
        build: {
          ssr: resolve(import.meta.dirname, 'craft-architecture-check.ts'),
          outDir: join(root, 'dist'),
          rollupOptions: { output: { entryFileNames: 'check.mjs' } },
        },
      });
      const modules = join(root, 'node_modules');
      mkdirSync(join(modules, '.bin'), { recursive: true });
      const require = createRequire(import.meta.url);
      mkdirSync(join(modules, '@typescript'));
      for (const name of ['ts-morph', 'typescript', '@typescript/native']) {
        symlinkSync(
          dirname(require.resolve(`${name}/package.json`)),
          join(modules, name),
          'dir',
        );
      }
      const binary = join(modules, '.bin', 'craft-architecture-check');
      symlinkSync(join(root, 'dist', 'check.mjs'), binary);
      const result = spawnSync(process.execPath, [binary, '--not-an-option'], {
        encoding: 'utf8',
      });
      expect(result.stderr).toContain('Unknown argument: --not-an-option');
      expect(result.status).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
