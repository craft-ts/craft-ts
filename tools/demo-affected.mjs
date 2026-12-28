import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

const root = resolve(import.meta.dirname, '..');
const app = join(root, 'apps/demo');
const vitest = join(root, 'node_modules/vitest/vitest.mjs');
const nx = join(root, 'node_modules/nx/bin/nx.js');
const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    file: { type: 'string', multiple: true },
    plan: { type: 'boolean' },
    json: { type: 'boolean' },
    full: { type: 'boolean' },
    'scoped-only': { type: 'boolean' },
  },
});

function git(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(result.stderr.trim() || 'Git could not enumerate the changes.');
  return result.stdout;
}

function changedFiles() {
  const normalize = (file) =>
    relative(root, resolve(root, file)).split(sep).join('/');
  if (values.file?.length)
    return [...new Set(values.file.map(normalize))].sort();
  const base = git([
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${values.base ?? 'HEAD'}^{commit}`,
  ]).trim();
  return [
    ...new Set(
      [
        ...git(['diff', '--name-only', '--no-renames', '-z', base, '--']).split(
          '\0',
        ),
        ...git(['ls-files', '--others', '--exclude-standard', '-z']).split(
          '\0',
        ),
      ].filter(Boolean),
    ),
  ].sort();
}

function isSelectivePath(file) {
  return (
    file.startsWith('apps/demo/src/') &&
    /\.(?:ts|tsrx)$/.test(file) &&
    !file.endsWith('.d.ts') &&
    existsSync(join(root, file)) &&
    statSync(join(root, file)).isFile()
  );
}

function run(
  script,
  args,
  { cwd = root, env = process.env, capture = false } = {},
) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (result.error) throw result.error;
  if (capture && result.status !== 0) {
    process.stderr.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
  }
  return result.status ?? 1;
}

function show(report) {
  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`[affected] Changed files: ${report.changedFiles.length}.`);
  if (report.full) {
    console.log(`[affected] Full validation: ${report.reason}.`);
    return;
  }
  if (!report.nodes) return;
  console.log(
    `[affected] ${report.nodes.length} graph nodes, ${report.files.length} paths for test selection.`,
  );
  for (const node of report.nodes.slice(0, 20)) {
    console.log(
      `  ${node.kind} ${node.label}${node.file ? ` (${node.file}${node.line ? `:${node.line}` : ''})` : ''}`,
    );
  }
  if (report.nodes.length > 20)
    console.log('  Use --plan --json for the complete list.');
  for (const [rule, stats] of Object.entries(report.rules)) {
    console.log(
      `[affected] ${rule}: ${stats.checked} checked, ${stats.reused} reused.`,
    );
  }
}

function main() {
  if (values.json && !values.plan) throw Error('--json requires --plan.');
  if (values.full && values['scoped-only'])
    throw Error('Use either --full or --scoped-only.');
  if (values.base && values.file?.length)
    throw Error('Use either --base or --file.');
  const files = values.full && !values.plan ? [] : changedFiles();
  const options = process.env.NODE_OPTIONS ?? '';
  const env = {
    ...process.env,
    NODE_OPTIONS: /--max[-_]old[-_]space[-_]size\b/.test(options)
      ? options
      : `${options} --max-old-space-size=8192`.trim(),
  };
  if (values.full || files.some((file) => !isSelectivePath(file))) {
    show({
      changedFiles: files,
      full: true,
      reason: values.full
        ? 'requested explicitly'
        : 'changes include a deletion, declaration, configuration or a path outside the demo sources',
    });
    return values.plan ? 0 : run(nx, ['architecture', 'demo'], { env });
  }
  if (!files.length) {
    show({ changedFiles: files });
    return 0;
  }

  const temporary = mkdtempSync(join(tmpdir(), 'demo-affected-'));
  const reportPath = join(temporary, 'report.json');
  const selectiveEnv = { ...env, CRAFT_DEMO_AFFECTED_REPORT: reportPath };
  try {
    writeFileSync(
      reportPath,
      JSON.stringify({
        changedFiles: files,
        planOnly: Boolean(values.plan),
        scopedOnly: Boolean(values['scoped-only']),
      }),
    );
    const architecture = run(
      vitest,
      [
        'run',
        '--config',
        'vitest.architecture.config.ts',
        'architecture/architecture.spec.ts',
        ...(values.plan
          ? ['--testNamePattern', 'reports the affected graph']
          : []),
      ],
      { cwd: app, env: selectiveEnv, capture: values.json },
    );
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    if (report.files) show(report);
    if (values.plan) return architecture;

    console.log(
      '[affected] The complete behavior-proof check runs with nx architecture demo.',
    );
    const testArgs =
      !report.files || report.fullUnitTests
        ? ['run']
        : [
            'related',
            '--run',
            '--passWithNoTests',
            ...report.files.map((file) => file.slice('apps/demo/'.length)),
          ];
    if (testArgs[0] === 'run')
      console.log(
        '[affected] Running all unit tests because the test dependencies could not be bounded.',
      );
    const routeLabels =
      values['scoped-only'] && !report.fullUnitTests
        ? report.narrowRouteLabels
        : undefined;
    if (routeLabels?.length) {
      console.log(`[affected] Route scenarios: ${routeLabels.join(', ')}.`);
    }
    const tests = run(vitest, [...testArgs, '--config', 'vitest.config.ts'], {
      cwd: app,
      env: routeLabels?.length
        ? {
            ...selectiveEnv,
            CRAFT_DEMO_AFFECTED_ROUTES: JSON.stringify(routeLabels),
          }
        : selectiveEnv,
    });
    return architecture || tests;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
