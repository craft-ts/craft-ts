#!/usr/bin/env node
// `tsgo`, as the @nx/js/typescript plugin calls it with `compiler: "tsgo"`,
// running the TypeScript 7 release this workspace pins (@typescript/native)
// rather than the `@typescript/native-preview` nightly build.
import { spawnSync } from 'node:child_process';
import { tscBinary } from '../../tsc.mjs';

const result = spawnSync(
  process.execPath,
  [tscBinary(), ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
if (result.error) {
  console.error(result.error.message);
}
process.exitCode = result.status ?? 1;
