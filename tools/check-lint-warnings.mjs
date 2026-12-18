#!/usr/bin/env node
/**
 * Ceiling on the lint warnings that no CI run turns into a failure.
 *
 * Every `lint` target of the workspace runs with `maxWarnings: -1` (or, for the
 * `eslint .` targets, without `--max-warnings`): a rule set to `warn` is a
 * message nobody has to answer. A dead type slipped into `main` through
 * `@typescript-eslint/no-unused-vars`, which three projects set to `warn`.
 *
 * This runs ESLint the way each `lint` target does and counts, per project, the
 * warnings of three families, each with its reason:
 *
 * - `no-unused-vars`: dead code that reached `main`;
 * - `no-non-null-assertion`: a `!` hides the `undefined` a caller should
 *   handle, and no other ceiling counts it (`check-unsafe-casts` does not);
 * - `craft-ts`: the rules of the framework itself.
 *
 * `no-explicit-any` is left out on purpose: `tools/check-unsafe-casts.mjs`
 * already holds a ceiling on `any`. The two are not the same measure: the AST
 * counter reads what is written, ESLint reads what is reproached. On
 * `@craft-ts/core` (1 179 against 1 038 on cd7625051, a gap of 141):
 *
 *   104  `any` under an `eslint-disable`: the AST counts them, ESLint does not;
 *    41  `any` in server-function-middleware.ts, where the root config turns
 *        the rule off;
 *    -4  `any` ESLint reports in files the AST counter does not ship-count.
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
import { availableParallelism } from 'node:os';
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
  'no-unused-vars': (ruleId) =>
    ruleId === 'no-unused-vars' ||
    ruleId === '@typescript-eslint/no-unused-vars',
  'no-non-null-assertion': (ruleId) =>
    ruleId === '@typescript-eslint/no-non-null-assertion',
  'craft-ts': (ruleId) => ruleId.startsWith('craft-ts/'),
};
const WARNING = 1;

/**
 * Counts the warnings of ESLint's JSON `results` by family.
 * `files` maps each file that carries some to its counts.
 */
export function countWarnings(results, root) {
  const totals = Object.fromEntries(Object.keys(FAMILIES).map((f) => [f, 0]));
  const files = {};
  for (const result of results) {
    for (const message of result.messages) {
      if (message.severity !== WARNING || !message.ruleId) continue;
      for (const [family, belongs] of Object.entries(FAMILIES)) {
        if (!belongs(message.ruleId)) continue;
        totals[family] += 1;
        const file = relative(root, result.filePath);
        files[file] ??= {};
        files[file][family] = (files[file][family] ?? 0) + 1;
      }
    }
  }
  return { totals, files };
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

/**
 * How a `lint` target runs ESLint: the executor lints the project from the
 * workspace root with the project's config; an `eslint .` command lints from
 * its own directory. undefined when the target is neither.
 */
export function eslintInvocation(project, lint) {
  if (lint.executor === '@nx/eslint:lint') {
    const given = lint.options?.lintFilePatterns ?? ['{projectRoot}'];
    return {
      cwd: '.',
      args: [
        '--config',
        `${project}/eslint.config.mjs`,
        ...given.map((pattern) =>
          pattern
            .replace('{projectRoot}', project)
            .replace('{workspaceRoot}/', ''),
        ),
      ],
    };
  }
  if (lint.options?.command === 'eslint .') {
    return { cwd: lint.options.cwd ?? project, args: ['.'] };
  }
  return undefined;
}

function runEslint(invocation) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(
      process.execPath,
      [
        join(repoRoot, 'node_modules/eslint/bin/eslint.js'),
        '--format',
        'json',
        '--no-error-on-unmatched-pattern',
        ...invocation.args,
      ],
      {
        cwd: join(repoRoot, invocation.cwd),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', rejectRun);
    child.on('close', (code) => {
      const text = Buffer.concat(out).toString('utf8');
      try {
        resolveRun(JSON.parse(text));
      } catch {
        rejectRun(
          new Error(
            `eslint exited ${code} without a JSON report: ${Buffer.concat(err).toString('utf8').slice(0, 500)}`,
          ),
        );
      }
    });
  });
}

/** Runs `tasks` with at most `limit` at a time. */
async function pool(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, async () => {
      while (next < tasks.length) {
        const index = next++;
        results[index] = await tasks[index]();
      }
    }),
  );
  return results;
}

async function collect(only) {
  const graph = await createProjectGraphAsync();
  const failures = [];
  const jobs = [];
  for (const { data } of Object.values(graph.nodes)) {
    const lint = data.targets?.lint;
    if (!lint || data.root === '.') continue;
    if (only.length > 0 && !only.includes(data.root)) continue;
    const invocation = eslintInvocation(data.root, lint);
    if (!invocation) {
      failures.push(
        `${data.root}: cannot tell how its lint target runs ESLint`,
      );
      continue;
    }
    jobs.push({ project: data.root, invocation });
  }
  const report = {};
  await pool(
    jobs.map(({ project, invocation }) => async () => {
      report[project] = countWarnings(await runEslint(invocation), repoRoot);
    }),
    Math.min(4, availableParallelism()),
  );
  return { report, failures };
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.flatMap((arg, index) =>
    args[index - 1] === '--project' ? [arg.replace(/\/$/, '')] : [],
  );
  const { report, failures } = await collect(only);
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    return 1;
  }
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
    'A warning no CI run fails on is a message nobody answers: fix the code the warning points at. Run `npm run lint:file -- <path>` to see it.',
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main());
}
