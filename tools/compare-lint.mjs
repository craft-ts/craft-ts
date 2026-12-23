#!/usr/bin/env node
/**
 * Compares what ESLint and Oxlint report, project by project, while both are
 * configured. It goes away with ESLint.
 *
 * Usage:
 *   node tools/compare-lint.mjs                 # every project
 *   node tools/compare-lint.mjs libs/core …     # only these ones
 *   node tools/compare-lint.mjs --reuse         # with ESLint's last reports
 *
 * A finding is a file, a rule, a severity and a line. `ESLINT_ONLY` and
 * `isEslintOnly` list what Oxlint leaves out on purpose.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const ESLINT_ONLY = new Set([
  // Oxlint reads no JSON; `tools/check-dependencies.mjs` takes over.
  '@nx/dependency-checks',
]);

/**
 * For Oxlint, `typeof value` in a type is a use of the value. ESLint wants such
 * a value gone, which the type tests cannot do.
 */
const isEslintOnly = ({ ruleId, message }) =>
  ESLINT_ONLY.has(ruleId) || /but only used as a type/.test(message);

function run(script, args, cwd) {
  return new Promise((done, fail) => {
    const started = Date.now();
    const child = spawn(
      process.execPath,
      ['--max-old-space-size=8192', join(repoRoot, script), ...args],
      { cwd: join(repoRoot, cwd), stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('close', () => {
      const text = Buffer.concat(out).toString('utf8');
      try {
        done({ report: JSON.parse(text), ms: Date.now() - started });
      } catch {
        fail(
          new Error(
            `${script} in ${cwd} gave no report: ${text.slice(0, 500)}${Buffer.concat(err)}`,
          ),
        );
      }
    });
  });
}

const severityName = (severity) => (severity === 2 ? 'error' : 'warning');

function fromEslint(results) {
  return results.flatMap(({ filePath, messages }) =>
    messages
      .filter((message) => !isEslintOnly(message))
      .map(({ ruleId, severity, line, message }) => ({
        file: relative(repoRoot, filePath),
        rule: ruleId?.replace('@typescript-eslint/', '') ?? `(none) ${message}`,
        severity: severityName(severity),
        line,
      })),
  );
}

/**
 * `craft-ts(no-throw)` is ESLint's `craft-ts/no-throw`. A TypeScript rule that
 * extends an ESLint one is a single rule in Oxlint, reported under either name.
 */
function ruleName(code) {
  const [, plugin, rule] = /^(.+)\((.+)\)$/.exec(code) ?? [];
  if (!plugin) return code;
  return plugin === 'eslint' || plugin === 'typescript'
    ? rule
    : `${plugin}/${rule}`;
}

function fromOxlint({ diagnostics }, project) {
  return diagnostics.map(({ filename, code, severity, labels, message }) => ({
    file: join(project, filename ?? ''),
    rule: code ? ruleName(code) : `(none) ${message.slice(0, 300)}`,
    severity,
    line: labels[0]?.span.line,
  }));
}

const key = ({ file, rule, severity, line }) =>
  `${file}:${line} ${severity} ${rule}`;

/** The findings of `left` that `right` has not, repeated ones included. */
function missing(left, right) {
  const counts = new Map();
  for (const item of right) {
    counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  }
  return left.map(key).filter((item) => {
    const count = counts.get(item) ?? 0;
    if (count > 0) counts.set(item, count - 1);
    return count === 0;
  });
}

const manifest = JSON.parse(
  readFileSync(join(repoRoot, 'package.json'), 'utf8'),
);
const reuse = process.argv.includes('--reuse');
const reports = join(repoRoot, 'node_modules/.cache/compare-lint');
mkdirSync(reports, { recursive: true });

/** ESLint's report on a project, the slow half of the comparison. */
async function eslintReport(project) {
  const file = join(reports, `${project.replaceAll('/', '-')}.json`);
  if (reuse && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const result = await run(
    'node_modules/eslint/bin/eslint.js',
    ['.', '--format', 'json'],
    project,
  );
  writeFileSync(file, JSON.stringify(result));
  return result;
}

const only = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const projects = execFileSync('git', ['ls-files', '*/eslint.config.mjs'], {
  cwd: repoRoot,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean)
  .map(dirname)
  .filter((project) => only.length === 0 || only.includes(project));

let failed = false;
let next = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (next < projects.length) {
      const project = projects[next++];
      if (!existsSync(join(repoRoot, project, 'oxlint.config.mts'))) {
        failed = true;
        console.log(`✗ ${project}: no Oxlint config`);
        continue;
      }
      const eslint = await eslintReport(project);
      const oxlint = await run(
        'node_modules/oxlint/bin/oxlint',
        [
          '.',
          '--format',
          'json',
          // Oxlint lints a nested project with its own config: it has its turn.
          ...projects
            .filter((other) => other.startsWith(`${project}/`))
            .map((other) => `--ignore-pattern=${relative(project, other)}/**`),
        ],
        project,
      );
      const left = fromEslint(eslint.report);
      const right = fromOxlint(oxlint.report, project);
      const lost = missing(left, right);
      const added = missing(right, left);
      const same = lost.length === 0 && added.length === 0;
      failed ||= !same;
      console.log(
        `${same ? '✓' : '✗'} ${project}: ${left.length} / ${right.length} findings, ` +
          `${eslint.report.length} / ${oxlint.report.number_of_files} files, ` +
          `${(eslint.ms / 1000).toFixed(1)} s / ${(oxlint.ms / 1000).toFixed(1)} s`,
      );
      for (const item of lost) console.log(`    only ESLint: ${item}`);
      for (const item of added) console.log(`    only Oxlint: ${item}`);
    }
  }),
);
console.log(
  `ESLint ${manifest.devDependencies.eslint} / Oxlint ${manifest.devDependencies.oxlint}: ${failed ? 'different' : 'identical'}`,
);
process.exit(failed ? 1 : 0);
