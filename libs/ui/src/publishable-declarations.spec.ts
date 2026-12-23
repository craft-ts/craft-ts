import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '../../..');
const libraryRoot = join(workspaceRoot, 'libs/ui');

/**
 * `@craft-ts/ui` is published with its declaration files, and a `craftService`
 * or a `craftComponent` declared outside core has an inferred type that a
 * `.d.ts` must be able to name. This compiles the sources (against the sources
 * of core, component and style, so no build is needed) the way the build does,
 * declarations on, and fails on any declaration TypeScript cannot write
 * (TS4023, TS2742, ...). Where the published declarations point is checked by
 * `tools/release.mjs` on the built package.
 */
describe('publishable declarations', () => {
  it('emits a declaration file for every public export', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'craft-ui-declarations-'));
    try {
      const outDir = join(scratch, 'out');
      // `references` are not inherited through `extends`: without them the
      // `@craft-ts/*` paths resolve to sources instead of unbuilt outputs.
      writeFileSync(
        join(scratch, 'tsconfig.json'),
        JSON.stringify({
          extends: join(libraryRoot, 'tsconfig.lib.json'),
          compilerOptions: {
            // The library config is composite; this program also holds the
            // sources of core, component and style, which it does not list.
            composite: false,
            declaration: true,
            emitDeclarationOnly: true,
            outDir,
            rootDir: workspaceRoot,
          },
          include: [join(libraryRoot, 'src/**/*.ts')],
          exclude: [join(libraryRoot, 'src/**/*.spec.ts')],
        }),
      );
      try {
        execFileSync(
          join(workspaceRoot, 'node_modules/.bin/tsrs'),
          ['-p', join(scratch, 'tsconfig.json'), '--pretty', 'false'],
          { cwd: workspaceRoot, encoding: 'utf8', stdio: 'pipe' },
        );
      } catch (error) {
        const { stdout = '', stderr = '' } = error as {
          stdout?: string;
          stderr?: string;
        };
        throw new Error(
          `tsc could not emit the declarations:\n${stdout}${stderr}`,
        );
      }

      const manifest = JSON.parse(
        readFileSync(join(libraryRoot, 'package.json'), 'utf8'),
      ) as { exports: Record<string, string | { types: string }> };
      const entries = Object.values(manifest.exports).flatMap((entry) =>
        typeof entry === 'string' ? [] : [entry.types],
      );
      expect(entries).toEqual(['./src/index.d.ts', './src/style.d.ts']);
      for (const entry of entries) {
        expect(existsSync(join(outDir, 'libs/ui', entry)), entry).toBe(true);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 120_000);
});
