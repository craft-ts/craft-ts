#!/usr/bin/env node
/**
 * Fails when type-checking the demo hits one of TypeScript's internal limits
 * without reporting it.
 *
 * When an instantiation exceeds five million steps or a union cross product
 * grows too large inside inference or a relation check, the compiler gives up
 * on that branch and carries on: no diagnostic, and a DI proof may then read
 * `true` or "could not be computed" for reasons nobody sees. The trace of the
 * check records each of these events; this script counts the ones raised while
 * the files are checked and compares them with a ceiling.
 *
 * - `instantiateType_DepthLimit` and `checkCrossProductUnion_DepthLimit`
 *   during the check: none allowed.
 * - `recursiveTypeRelatedTo_DepthLimit`: a ceiling. TypeScript raises it in
 *   ordinary deep comparisons (it then assumes the types related), so only a
 *   growth is a regression.
 *
 * Events raised after the check (while the trace writes the types out) are
 * ignored: they do not affect the result.
 *
 * Usage:
 *   node tools/check-type-limits.mjs          # check the demo
 *   node tools/check-type-limits.mjs --json   # machine-readable report
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { typescriptBinary } from './tsc.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workDir = join(repoRoot, 'tmp', 'type-limits');
const traceDir = join(workDir, 'trace');
// The one check left on @typescript/native: tsrs has no --generateTrace.
const tscPath = typescriptBinary(repoRoot);
const asJson = process.argv.includes('--json');

const ceilings = {
  instantiateType_DepthLimit: 0,
  checkCrossProductUnion_DepthLimit: 0,
  // Same sources: 711 with TypeScript 7.0.2, 865 with 7.1.2.
  recursiveTypeRelatedTo_DepthLimit: 890,
};

rmSync(workDir, { recursive: true, force: true });
mkdirSync(workDir, { recursive: true });

// The demo, checked from the library sources rather than their built
// declarations, which may be stale.
const config = join(workDir, 'tsconfig.json');
writeFileSync(
  config,
  JSON.stringify(
    {
      extends: join(repoRoot, 'apps/demo/tsconfig.app.json'),
      compilerOptions: {
        composite: false,
        incremental: false,
        noEmit: true,
        customConditions: ['@craft-ts/source'],
      },
      files: [join(repoRoot, 'apps/demo/src/main.ts')],
      include: [join(repoRoot, 'apps/demo/src/**/*.d.ts')],
    },
    null,
    2,
  ),
);

let output = '';
try {
  output = execFileSync(
    process.execPath,
    [tscPath, '-p', config, '--pretty', 'false', '--generateTrace', traceDir],
    { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
} catch (error) {
  output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
}
const errors = output.split('\n').filter((line) => /error TS\d+/.test(line));

const events = JSON.parse(readFileSync(join(traceDir, 'trace.json'), 'utf8'));
const checkEnd =
  events.find((event) => event.name === 'checkSourceFiles' && event.ph === 'E')
    ?.ts ?? Number.POSITIVE_INFINITY;
const counts = Object.fromEntries(
  Object.keys(ceilings).map((name) => [name, 0]),
);
for (const event of events) {
  if (event.name in counts && event.ts <= checkEnd) counts[event.name] += 1;
}

const failures = [
  ...errors.map((line) => `type error: ${line}`),
  ...Object.entries(ceilings)
    .filter(([name, ceiling]) => counts[name] > ceiling)
    .map(
      ([name, ceiling]) =>
        `${name}: ${counts[name]} during the check, ceiling ${ceiling}`,
    ),
];

if (asJson) {
  console.log(JSON.stringify({ counts, ceilings, failures }, null, 2));
} else {
  for (const [name, ceiling] of Object.entries(ceilings)) {
    const status = counts[name] > ceiling ? 'FAIL' : 'ok  ';
    console.log(`${status} ${name}: ${counts[name]} (ceiling ${ceiling})`);
  }
  for (const failure of failures.filter((line) => line.startsWith('type'))) {
    console.log(`FAIL ${failure}`);
  }
}
rmSync(traceDir, { recursive: true, force: true });
if (failures.length > 0) process.exitCode = 1;
