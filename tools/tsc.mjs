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
//
// On a developer's machine a check that writes nothing (`--noEmit`) runs on
// `tsrs`, the port of the same compiler to Rust, about three times faster. CI
// and everything that writes files stay on TypeScript 7.1, the reference.
// CRAFT_TSC=typescript or CRAFT_TSC=tsrs picks one for `--noEmit` checks.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Absolute path of the TypeScript 7 `tsc` entry point. */
export function tscBinary(root = join(import.meta.dirname, '..')) {
  const manifest = createRequire(join(root, 'package.json')).resolve(
    '@typescript/native/package.json',
  );
  return join(dirname(manifest), 'bin', 'tsc');
}

/** Absolute path of the compiler for a run with these arguments. */
export function compilerFor(args, root, env = process.env) {
  const choice = env.CRAFT_TSC || (env.CI ? 'typescript' : 'tsrs');
  if (choice !== 'typescript' && choice !== 'tsrs') {
    throw new Error(`CRAFT_TSC is "${choice}": use "typescript" or "tsrs".`);
  }
  if (choice === 'typescript' || !args.includes('--noEmit')) {
    return tscBinary(root);
  }
  const manifest = createRequire(
    join(root ?? join(import.meta.dirname, '..'), 'package.json'),
  ).resolve('tsrs/package.json');
  return join(dirname(manifest), 'bin', 'tsrs');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const result = spawnSync(
    process.execPath,
    [compilerFor(process.argv.slice(2)), ...process.argv.slice(2)],
    { stdio: 'inherit' },
  );
  if (result.error) {
    console.error(result.error.message);
  }
  process.exitCode = result.status ?? 1;
}
