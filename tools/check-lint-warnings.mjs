#!/usr/bin/env node
/**
 * Ceiling on the lint warnings that no CI run turns into a failure.
 *
 * No `lint` target fails on a warning: a rule set to `warn` is a message nobody
 * has to answer. A dead type slipped into `main` through
 * `@typescript-eslint/no-unused-vars`, which three projects set to `warn`.
 *
 * This runs Oxlint once on the workspace, each file with the config nearest to
 * it as in `nx lint`, and counts, per project, the warnings of three families,
 * each with its reason:
 *
 * - `no-unused-vars`: dead code that reached `main`;
 * - `no-non-null-assertion`: a `!` hides the `undefined` a caller should
 *   handle, and no other ceiling counts it (`check-unsafe-casts` does not);
 * - `craft-ts`: the rules of the framework itself.
 *
 * `no-explicit-any` is left out on purpose: `tools/check-unsafe-casts.mjs`
 * already holds a ceiling on `any`. The two are not the same measure: the AST
 * counter reads what is written, Oxlint reads what is reproached. On
 * `@craft-ts/core` (1 179 against 1 038 on cd7625051, a gap of 141):
 *
 *   104  `any` under an `oxlint-disable`: the AST counts them, Oxlint does not;
 *    41  `any` in server-function-middleware.ts, where the root config turns
 *        the rule off;
 *    -4  `any` Oxlint reports in files the AST counter does not ship-count.
 *
 * The gap is mostly the number of waivers: a new `any`, hidden behind a
 * directive or not, raises the cast ceiling, so this one need not count it.
 *
 * The counts are compared with tools/lint-warnings-baseline.json. The check
 * fails as soon as one of them grows, and names the files that carry the
 * warnings. A ceiling can only go down: `--update` refuses to write a count
 * that is higher than the one on file.
 *
 * Usage:
 *   node tools/check-lint-warnings.mjs                   # compare with the baseline
 *   node tools/check-lint-warnings.mjs --update          # lower the baseline
 *   node tools/check-lint-warnings.mjs --json            # print the current counts
 *   node tools/check-lint-warnings.mjs --project libs/x  # only the given project roots
 */
import { createProjectGraphAsync } from '@nx/devkit';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_PATH = join(
  repoRoot,
  'tools/lint-warnings-baseline.json',
);

/** The warning families under a ceiling: name -> whether a rule belongs to it. */
export const FAMILIES = {
  'no-unused-vars': (code) => /\(no-unused-vars\)$/.test(code),
  'no-non-null-assertion': (code) => /\(no-non-null-assertion\)$/.test(code),
  'craft-ts': (code) => code.startsWith('craft-ts('),
};

/** The deepest of the project `roots` that holds `file`. */
export function owningProject(file, roots) {
  return roots
    .filter((root) => file.startsWith(`${root}/`))
    .sort((left, right) => right.length - left.length)[0];
}

/**
 * Counts the warnings of Oxlint's JSON `diagnostics` by project and family.
 * `files` maps each file that carries some to its counts. A file outside every
 * project is not counted.
 */
export function countWarnings(diagnostics, roots) {
  const report = Object.fromEntries(
    roots.map((root) => [
      root,
      {
        totals: Object.fromEntries(Object.keys(FAMILIES).map((f) => [f, 0])),
        files: {},
      },
    ]),
  );
  for (const { severity, code, filename } of diagnostics) {
    if (severity !== 'warning' || !code) continue;
    const project = report[owningProject(filename, roots)];
    if (!project) continue;
    for (const [family, belongs] of Object.entries(FAMILIES)) {
      if (!belongs(code)) continue;
      project.totals[family] += 1;
      project.files[filename] ??= {};
      project.files[filename][family] =
        (project.files[filename][family] ?? 0) + 1;
    }
  }
  return report;
}

/** The baseline shape: the non-zero totals of each project, keys sorted. */
export function toBaseline(report) {
  return Object.fromEntries(
    Object.keys(report)
      .sort()
      .flatMap((project) => {
        const totals = Object.fromEntries(
          Object.entries(report[project].totals).filter(([, count]) => count),
        );
        return Object.keys(totals).length > 0 ? [[project, totals]] : [];
      }),
  );
}

/**
 * Compares the current totals with the baseline. A project or a family that
 * is not on file has a ceiling of zero.
 * `increases` fail the check; `decreases` only invite an `--update`.
 */
export function compareWithBaseline(baseline, current) {
  const increases = [];
  const decreases = [];
  const projects = new Set([...Object.keys(baseline), ...Object.keys(current)]);
  for (const project of [...projects].sort()) {
    for (const family of Object.keys(FAMILIES)) {
      const before = baseline[project]?.[family] ?? 0;
      const now = current[project]?.[family] ?? 0;
      if (now > before) increases.push({ project, family, before, now });
      if (now < before) decreases.push({ project, family, before, now });
    }
  }
  return { increases, decreases };
}

/** The files that carry a family's warnings in one project, heaviest first. */
export function topFiles(report, project, family, limit = 10) {
  return Object.entries(report[project]?.files ?? {})
    .filter(([, counts]) => counts[family] > 0)
    .sort(([, left], [, right]) => right[family] - left[family])
    .slice(0, limit)
    .map(([file, counts]) => `${counts[family]}\t${file}`);
}

/**
 * What `--update` may write: the current counts, but only if none is above its
 * ceiling. `rejected` lists the counts that grew.
 */
export function lowerBaseline(baseline, current) {
  const { increases } = compareWithBaseline(baseline, current);
  return increases.length > 0
    ? { rejected: increases }
    : { baseline: current, rejected: [] };
}

function runOxlint(paths) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(
      process.execPath,
      [
        join(repoRoot, 'node_modules/oxlint/bin/oxlint'),
        '--format=json',
        '--no-error-on-unmatched-pattern',
        ...paths,
      ],
      { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', rejectRun);
    child.on('close', (code) => {
      const text = Buffer.concat(out).toString('utf8');
      try {
        resolveRun(JSON.parse(text).diagnostics);
      } catch {
        // Oxlint prints its own failures (a config it rejects) as plain text.
        rejectRun(
          new Error(
            `oxlint exited ${code} without a JSON report: ${(text + Buffer.concat(err).toString('utf8')).slice(0, 500)}`,
          ),
        );
      }
    });
  });
}

async function collect(only) {
  const graph = await createProjectGraphAsync();
  const roots = Object.values(graph.nodes)
    .filter(({ data }) => data.targets?.lint && data.root !== '.')
    .map(({ data }) => data.root);
  const unknown = only.filter((root) => !roots.includes(root));
  if (unknown.length > 0) {
    throw new Error(`No project with a lint target in ${unknown.join(', ')}.`);
  }
  const linted = only.length > 0 ? only : roots;
  const report = countWarnings(await runOxlint(linted), roots);
  return Object.fromEntries(linted.map((root) => [root, report[root]]));
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.flatMap((arg, index) =>
    args[index - 1] === '--project' ? [arg.replace(/\/$/, '')] : [],
  );
  const report = await collect(only);
  const current = toBaseline(report);

  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  const baseline = existsSync(BASELINE_PATH)
    ? JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
    : undefined;
  if (args.includes('--update')) {
    if (only.length > 0) {
      console.error(
        '--update rewrites the whole baseline: run it without --project.',
      );
      return 1;
    }
    const lowered = baseline
      ? lowerBaseline(baseline, current)
      : { baseline: current, rejected: [] };
    if (lowered.rejected.length > 0) {
      for (const { project, family, before, now } of lowered.rejected) {
        console.error(`✗ ${project} ${family}: ${before} → ${now}`);
      }
      console.error(
        'A ceiling only goes down: --update will not raise it. Remove the warnings, or discuss the new ceiling in review.',
      );
      return 1;
    }
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(lowered.baseline, null, 2)}\n`,
    );
    console.log(`Wrote ${relative(repoRoot, BASELINE_PATH)}.`);
    return 0;
  }
  if (!baseline) {
    console.error(
      `No baseline at ${relative(repoRoot, BASELINE_PATH)}: run node tools/check-lint-warnings.mjs --update.`,
    );
    return 1;
  }
  // With --project, only those projects are measured: the others have no count
  // to compare, not a count of zero.
  const scoped = (counts) =>
    only.length === 0
      ? counts
      : Object.fromEntries(
          Object.entries(counts).filter(([project]) => only.includes(project)),
        );
  const { increases, decreases } = compareWithBaseline(
    scoped(baseline),
    current,
  );

  for (const { project, family, before, now } of decreases) {
    console.log(`↓ ${project} ${family}: ${before} → ${now}`);
  }
  if (decreases.length > 0) {
    console.log(
      'Lower the ceiling: node tools/check-lint-warnings.mjs --update',
    );
  }
  if (increases.length === 0) {
    const total = Object.values(current).reduce(
      (sum, totals) =>
        sum + Object.values(totals).reduce((count, n) => count + n, 0),
      0,
    );
    console.log(
      `ok   lint warnings within the baseline (${total} across ${Object.keys(current).length} projects)`,
    );
    return 0;
  }
  for (const { project, family, before, now } of increases) {
    console.error(`✗ ${project} ${family}: ${before} → ${now}`);
    for (const line of topFiles(report, project, family)) {
      console.error(`    ${line}`);
    }
  }
  console.error(
    'A warning no CI run fails on is a message nobody answers: fix the code the warning points at. Run `npx oxlint <path>` to see it.',
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main());
}
