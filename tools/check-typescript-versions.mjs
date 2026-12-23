#!/usr/bin/env node
// Two TypeScript versions live in this workspace on purpose:
//
// - `tsrs` is the port of TypeScript 7 to Rust. It type-checks, compiles and
//   answers the dependency graph; every call goes through tools/tsc.mjs.
// - `@typescript/native` is the original TypeScript 7 (Go). It serves as the
//   reference for the graph and runs tools/check-type-limits.mjs.
// - `tsgo` is the command the @nx/js/typescript plugin runs for the inferred
//   `typecheck` targets (`compiler: "tsgo"` in nx.json). The plugin expects the
//   @typescript/native-preview nightly; the `craft-tsgo` package (tools/tsgo)
//   provides the command and runs the same TypeScript 7 as tools/tsc.mjs.
// - `typescript` stays on 6.x. TypeScript 7 no longer ships the JavaScript
//   compiler API, and typescript-eslint, Nx, ts-morph's host and libs/dev-tools
//   still call it.
//
// `node_modules/.bin/tsc` belongs to whichever of `typescript` and
// `@typescript/native` the package manager installed last, so a lockfile change can flip it silently. This check fails
// when either side drifts, with the reason.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tscBinary } from './tsc.mjs';

const workspaceRoot = join(import.meta.dirname, '..');

/** The major version of a `7.0.2` or `Version 7.0.2` string, or null. */
export function majorOf(version) {
  const match = /(\d+)\.\d+\.\d+/.exec(version ?? '');
  return match ? Number(match[1]) : null;
}

/**
 * The problems with the installed compilers; empty when the workspace is as
 * intended. `tscVersion` is what the TS 7 binary prints, `tsgoVersion` what
 * the `tsgo` command Nx runs prints, `typescriptVersion` the version of the
 * `typescript` package.
 */
export function versionProblems({
  tscVersion,
  tsgoVersion,
  typescriptVersion,
}) {
  const problems = [];
  if (majorOf(tscVersion) !== 7) {
    problems.push(
      `The compiler run by tools/tsc.mjs is "${tscVersion}", not 7.x. ` +
        'Type-checking and builds are calibrated on TypeScript 7 ' +
        '(tsrs); TypeScript 6 reports TS2589/TS2590 errors on craft-ts types.',
    );
  }
  if (majorOf(tsgoVersion) !== 7) {
    problems.push(
      `The "tsgo" command run by the inferred typecheck targets is "${tsgoVersion}", not 7.x. ` +
        'It comes from the "craft-tsgo" package (tools/tsgo, a file: dependency): ' +
        'run `npm install` so node_modules/.bin/tsgo exists and points to it.',
    );
  }
  if (majorOf(typescriptVersion) !== 6) {
    problems.push(
      `The "typescript" package is ${typescriptVersion}, not 6.x. ` +
        'TypeScript 7 has no JavaScript compiler API, so typescript-eslint, ' +
        'Nx (@nx/js/typescript) and libs/dev-tools would crash. ' +
        'Keep "typescript" on 6.x until they support 7: ' +
        'the TypeScript 7 compiler is "tsrs".',
    );
  }
  return problems;
}

function installedVersions(root) {
  const run = spawnSync(process.execPath, [tscBinary(root), '-v'], {
    encoding: 'utf8',
  });
  const tsgo = spawnSync(join(root, 'node_modules', '.bin', 'tsgo'), ['-v'], {
    encoding: 'utf8',
  });
  const manifest = createRequire(join(root, 'package.json')).resolve(
    'typescript/package.json',
  );
  return {
    tscVersion: (run.stdout ?? '').trim() || `unreadable (${run.stderr})`,
    tsgoVersion:
      (tsgo.stdout ?? '').trim() ||
      `unreadable (${tsgo.error?.message ?? tsgo.stderr})`,
    typescriptVersion: JSON.parse(readFileSync(manifest, 'utf8')).version,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const versions = installedVersions(workspaceRoot);
  const problems = versionProblems(versions);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    process.exitCode = 1;
  } else {
    console.log(
      `TypeScript versions ok: tsc ${versions.tscVersion}, tsgo ${versions.tsgoVersion}, typescript ${versions.typescriptVersion}.`,
    );
  }
}
