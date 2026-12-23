#!/usr/bin/env node
// The TypeScript 7 compiler of this workspace, called by name.
//
// Everything that type-checks or compiles runs on `tsrs`, the port of
// TypeScript 7.1 to Rust: same options, same messages, same output, about three
// times faster. `node_modules/.bin/tsc` is not it: that command belongs to
// `typescript` (6, kept for the compiler JavaScript API) or to
// `@typescript/native`, whichever was installed last. So call this file:
//
//   node tools/tsc.mjs -p tsconfig.spec.json --noEmit
//   import { tscBinary } from './tsc.mjs'   // path of the binary, to spawn
//
// `CRAFT_TSC=typescript` runs the same command on `@typescript/native`, the
// original compiler in Go: use it to tell a tsrs bug from a real type error.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

function binaryOf(packageName, command, root) {
  const manifest = createRequire(join(root, 'package.json')).resolve(
    `${packageName}/package.json`,
  );
  return join(dirname(manifest), 'bin', command);
}

const workspaceRoot = join(import.meta.dirname, '..');

/** Absolute path of `@typescript/native`, for what `tsrs` cannot do. */
export function typescriptBinary(root = workspaceRoot) {
  return binaryOf('@typescript/native', 'tsc', root);
}

/** Absolute path of the compiler to run: `tsrs`, unless CRAFT_TSC says otherwise. */
export function tscBinary(root = workspaceRoot, env = process.env) {
  const choice = env.CRAFT_TSC || 'tsrs';
  if (choice === 'typescript') return typescriptBinary(root);
  if (choice === 'tsrs') return binaryOf('tsrs', 'tsrs', root);
  throw new Error(`CRAFT_TSC is "${choice}": use "typescript" or "tsrs".`);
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
