#!/usr/bin/env node
// The TypeScript 7 compiler, called by name.
//
// `node_modules/.bin/tsc` is claimed by both `typescript` (6, kept for the
// compiler JavaScript API: typescript-eslint, Nx, dev-tools) and
// `@typescript/native` (7, the Go compiler). The package manager links the
// command to whichever it installed last, so a lockfile change can flip it.
// Everything that type-checks or compiles goes through this file instead:
//
//   node tools/tsc.mjs -p tsconfig.spec.json --noEmit
//   import { tscBinary } from './tsc.mjs'   // path of the binary, to spawn
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Absolute path of the TypeScript 7 `tsc` entry point. */
export function tscBinary(
  root = join(import.meta.dirname, '..'),
) {
  const manifest = createRequire(join(root, 'package.json')).resolve(
    '@typescript/native/package.json',
  );
  return join(dirname(manifest), 'bin', 'tsc');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const result = spawnSync(
    process.execPath,
    [tscBinary(), ...process.argv.slice(2)],
    { stdio: 'inherit' },
  );
  if (result.error) {
    console.error(result.error.message);
  }
  process.exitCode = result.status ?? 1;
}
