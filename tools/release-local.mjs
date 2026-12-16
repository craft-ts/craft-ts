#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import {
  extractChangelogEntry,
  parseReleaseVersion,
  releaseDependencyRange,
  releaseGeneratedPaths,
  releasePackages,
} from './release.mjs';

const scriptPath = fileURLToPath(import.meta.url);
const workspaceRoot = resolve(dirname(scriptPath), '..');
const supportedBumps = new Set(['patch', 'minor', 'major']);
const releaseCheckArtifacts = [
  '.craft/review-app-style-graph.json',
  'apps/debug-session-dashboard/architecture/catalog.ts',
  'apps/demo/architecture/catalog.ts',
  'apps/demo-effect/architecture/catalog.ts',
  'apps/demo-with-server-function/architecture/catalog.ts',
  'apps/demo-ssr/architecture/catalog.ts',
  'apps/quickstart-effect/architecture/catalog.ts',
  'apps/log-server/tsconfig.tsbuildinfo',
  'libs/style-testing/attestation-app/architecture/catalog.ts',
  'packages/function-registry-mcp/tsconfig.tsbuildinfo',
  'packages/log-mcp/tsconfig.tsbuildinfo',
  'packages/session-trace/tsconfig.tsbuildinfo',
];

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd ?? workspaceRoot,
    encoding: 'utf8',
    env: { ...process.env, NX_DAEMON: 'false', ...options.env },
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export const releasePeerDependencyRange = releaseDependencyRange;

function syncInternalDependencyRanges(version) {
  const releaseRange = releasePeerDependencyRange(version);
  const releasePackageNames = new Set(releasePackages.map(({ name }) => name));

  for (const pkg of releasePackages) {
    const manifest = readJson(join(workspaceRoot, pkg.sourceManifest));
    let changed = false;

    for (const field of [
      'dependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      const dependencies = manifest[field] ?? {};
      let fieldChanged = false;
      for (const dependency of Object.keys(dependencies)) {
        if (!releasePackageNames.has(dependency)) continue;
        if (dependencies[dependency] === releaseRange) continue;
        dependencies[dependency] = releaseRange;
        fieldChanged = true;
        changed = true;
      }
      if (fieldChanged) manifest[field] = dependencies;
    }

    if (changed) writeJson(join(workspaceRoot, pkg.sourceManifest), manifest);
  }
}

function syncWorkspacePackageLock() {
  const lockPath = join(workspaceRoot, 'package-lock.json');
  const lock = readJson(lockPath);
  let changed = false;
  const fields = [
    'name',
    'version',
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
    'peerDependenciesMeta',
    'devDependencies',
    'bin',
    'engines',
  ];

  for (const pkg of releasePackages) {
    const lockKey = pkg.sourceManifest.replace(/\/package\.json$/, '');
    const lockedManifest = lock.packages?.[lockKey];
    if (!lockedManifest) continue;

    const manifest = readJson(join(workspaceRoot, pkg.sourceManifest));
    for (const field of fields) {
      const value = manifest[field];
      if (value === undefined) {
        if (lockedManifest[field] !== undefined) {
          delete lockedManifest[field];
          changed = true;
        }
        continue;
      }
      if (JSON.stringify(lockedManifest[field]) === JSON.stringify(value)) {
        continue;
      }
      lockedManifest[field] = value;
      changed = true;
    }
  }

  if (changed) writeJson(lockPath, lock);
}

function syncDemoEslint(sourceDemoRoot, targetDemoRoot, targetManifest) {
  const sourceConfig = join(sourceDemoRoot, 'eslint.config.standalone.mjs');
  if (!existsSync(sourceConfig)) {
    throw new Error(`Missing standalone demo ESLint config: ${sourceConfig}`);
  }

  cpSync(sourceConfig, join(targetDemoRoot, 'eslint.config.mjs'));
  cpSync(
    join(sourceDemoRoot, 'craft-eslint-rules.mjs'),
    join(targetDemoRoot, 'craft-eslint-rules.mjs'),
  );
  rmSync(join(targetDemoRoot, 'eslint.config.js'), { force: true });

  const workspaceManifest = readJson(join(workspaceRoot, 'package.json'));
  targetManifest.devDependencies ??= {};
  for (const dependency of ['@eslint/js', 'eslint', 'typescript-eslint']) {
    const version = workspaceManifest.devDependencies?.[dependency];
    if (!version) {
      throw new Error(`Missing workspace ESLint dependency: ${dependency}`);
    }
    targetManifest.devDependencies[dependency] = version;
  }

  targetManifest.scripts ??= {};
  targetManifest.scripts.lint ??= 'eslint . --fix';
  targetManifest.scripts['lint:check'] ??= 'eslint .';
}

/**
 * A demo builds with `tsc`, and the package manager links that command to the
 * last TypeScript it installs: next to `typescript`, the `@typescript/native`
 * alias (TS 7, a native binary) takes `tsc` over, and a native binary does not
 * run in StackBlitz. The exported demos only need the JavaScript compiler.
 */
function dropNativeTypeScript(targetManifest) {
  for (const field of ['dependencies', 'devDependencies']) {
    delete targetManifest[field]?.['@typescript/native'];
  }
}

function disableTargetLogForwarding(targetDemoRoot) {
  const appConfigPath = join(targetDemoRoot, 'src/app/app.config.ts');
  if (!existsSync(appConfigPath)) {
    throw new Error(`Missing target demo app config: ${appConfigPath}`);
  }

  const contents = readFileSync(appConfigPath, 'utf8');
  const importPattern =
    /^(\s*)import \{[^}\n]*(?:provideLogForwarding|provideLogServerUrl)[^}\n]*\} from '(\.\/log-forwarder)';(\s*)$/gm;
  const providerPattern =
    /^(\s*)(provideLogForwarding\(\)|provideLogServerUrl\([^\n]+\)),(\s*)$/gm;
  const hasImport = importPattern.test(contents);
  importPattern.lastIndex = 0;
  const hasProvider = providerPattern.test(contents);
  providerPattern.lastIndex = 0;

  if (!hasImport && !hasProvider) return;

  const updated = contents
    .replace(
      importPattern,
      '$1// Log forwarding imports disabled for the target demo.$3',
    )
    .replace(
      providerPattern,
      '$1// Disabled in the target demo: do not send logs to the local log server.\n$1// $2,$3',
    );
  writeFileSync(appConfigPath, updated);
}

export function parseReleaseArgument(argument) {
  if (!argument) {
    throw new Error(
      'Missing release argument. Expected patch, minor, major, or an exact version.',
    );
  }

  return supportedBumps.has(argument)
    ? { bump: argument, version: '' }
    : { bump: '', version: argument };
}

export function syncDemoWorkspace(sourceDemoRoot, targetDemoRoot, version) {
  const targetManifestPath = join(targetDemoRoot, 'package.json');
  const targetManifest = readJson(targetManifestPath);
  if (targetManifest.name !== 'craft-ts-demo') {
    throw new Error(
      `${targetDemoRoot} is not the craft-ts-demo workspace (received ${targetManifest.name ?? 'no package name'}).`,
    );
  }

  for (const directory of ['src', 'public']) {
    const source = join(sourceDemoRoot, directory);
    const target = join(targetDemoRoot, directory);
    if (!existsSync(source)) {
      throw new Error(`Missing demo source directory: ${source}`);
    }
    rmSync(target, { recursive: true, force: true });
    cpSync(source, target, { recursive: true });
  }

  // The design system the examples are written with is installed from npm
  // (`@craft-ts/ui`, below); earlier exports copied its sources here.
  rmSync(join(targetDemoRoot, 'libs/ui'), { recursive: true, force: true });
  syncDemoEslint(sourceDemoRoot, targetDemoRoot, targetManifest);
  disableTargetLogForwarding(targetDemoRoot);

  const standaloneViteConfig = join(
    sourceDemoRoot,
    'vite.config.standalone.ts',
  );
  if (!existsSync(standaloneViteConfig)) {
    throw new Error(
      `Missing standalone demo Vite config: ${standaloneViteConfig}`,
    );
  }
  cpSync(standaloneViteConfig, join(targetDemoRoot, 'vite.config.ts'));

  // The page writes `data-mode` and `data-season` before the first paint (the
  // design system's boot script), so it travels with the sources it belongs to.
  const sourceIndex = join(sourceDemoRoot, 'index.html');
  if (existsSync(sourceIndex)) {
    cpSync(sourceIndex, join(targetDemoRoot, 'index.html'));
  }

  const standaloneTsConfig = join(sourceDemoRoot, 'tsconfig.standalone.json');
  if (!existsSync(standaloneTsConfig)) {
    throw new Error(
      `Missing standalone demo TypeScript config: ${standaloneTsConfig}`,
    );
  }
  cpSync(standaloneTsConfig, join(targetDemoRoot, 'tsconfig.json'));

  targetManifest.dependencies ??= {};
  targetManifest.dependencies['@craft-ts/core'] = version;
  targetManifest.dependencies['@craft-ts/component'] = version;
  targetManifest.dependencies['@craft-ts/dev-tools'] = version;
  targetManifest.dependencies['@craft-ts/i18n'] = version;
  targetManifest.dependencies['@craft-ts/style'] = version;
  targetManifest.dependencies['@craft-ts/ui'] = version;
  targetManifest.devDependencies ??= {};
  targetManifest.devDependencies['@craft-ts/style-testing'] = version;
  dropNativeTypeScript(targetManifest);
  writeJson(targetManifestPath, targetManifest);

  removeDemoPackageLock(targetDemoRoot);
}

export function syncEffectDemoWorkspace(
  sourceDemoRoot,
  targetDemoRoot,
  version,
) {
  const targetManifestPath = join(targetDemoRoot, 'package.json');
  const targetManifest = readJson(targetManifestPath);
  if (targetManifest.name !== 'craft-ts-demo-effect') {
    throw new Error(
      `${targetDemoRoot} is not the craft-ts-demo-effect workspace (received ${targetManifest.name ?? 'no package name'}).`,
    );
  }

  const source = join(sourceDemoRoot, 'src');
  const target = join(targetDemoRoot, 'src');
  if (!existsSync(source)) {
    throw new Error(`Missing Effect demo source directory: ${source}`);
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true });

  const workspaceManifest = readJson(join(workspaceRoot, 'package.json'));
  const effectVersion =
    workspaceManifest.dependencies?.effect ??
    workspaceManifest.devDependencies?.effect;
  if (!effectVersion) {
    throw new Error('Missing workspace Effect dependency: effect');
  }

  targetManifest.dependencies ??= {};
  targetManifest.devDependencies ??= {};
  for (const legacyPackage of [
    '@craft-ng/core',
    '@craft-ng/component',
    '@craft-ng/effect',
    '@craft-ng/dev-tools',
  ]) {
    delete targetManifest.dependencies[legacyPackage];
    delete targetManifest.devDependencies[legacyPackage];
  }
  targetManifest.dependencies['@craft-ts/core'] = version;
  targetManifest.dependencies['@craft-ts/component'] = version;
  targetManifest.dependencies['@craft-ts/effect'] = version;
  targetManifest.dependencies['@craft-ts/i18n'] = version;
  targetManifest.dependencies['@craft-ts/i18n-effect'] = version;
  targetManifest.dependencies.effect = effectVersion;
  delete targetManifest.dependencies['@craft-ts/dev-tools'];
  targetManifest.devDependencies['@craft-ts/dev-tools'] = version;
  targetManifest.devDependencies.tslib = '^2.3.0';
  dropNativeTypeScript(targetManifest);
  writeJson(targetManifestPath, targetManifest);

  removeDemoPackageLock(targetDemoRoot);
}

function removeDemoPackageLock(targetDemoRoot) {
  rmSync(join(targetDemoRoot, 'package-lock.json'), { force: true });

  const gitignorePath = join(targetDemoRoot, '.gitignore');
  const gitignore = existsSync(gitignorePath)
    ? readFileSync(gitignorePath, 'utf8')
    : '';
  if (!gitignore.split(/\r?\n/).includes('/package-lock.json')) {
    const separator = gitignore && !gitignore.endsWith('\n') ? '\n' : '';
    writeFileSync(
      gitignorePath,
      `${gitignore}${separator}/package-lock.json\n`,
    );
  }
}

/**
 * What the documentation build writes that is not the site: the bundler's manifest, which
 * the prerender read and nothing else does.
 */
const unpublishedDocumentationEntries = new Set(['.vite']);

export function syncBuiltDocumentation(buildRoot, targetDocsRoot) {
  if (!existsSync(join(buildRoot, 'index.html'))) {
    throw new Error(
      `Documentation build is missing index.html in ${buildRoot}.`,
    );
  }

  const preservedEntries = new Set(['.git', '.github', 'CNAME']);
  for (const entry of readdirSync(targetDocsRoot)) {
    if (!preservedEntries.has(entry)) {
      rmSync(join(targetDocsRoot, entry), { recursive: true, force: true });
    }
  }

  for (const entry of readdirSync(buildRoot)) {
    if (unpublishedDocumentationEntries.has(entry)) continue;
    cpSync(join(buildRoot, entry), join(targetDocsRoot, entry), {
      recursive: lstatSync(join(buildRoot, entry)).isDirectory(),
    });
  }
}

function git(path, args, options = {}) {
  return run('git', args, { cwd: path, ...options });
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function commitCount(count, qualifier) {
  return `${count} ${qualifier} commit${count === 1 ? '' : 's'}`;
}

export function gitSynchronizationError({
  path,
  branch,
  label,
  ahead,
  behind,
}) {
  const remoteBranch = `origin/${branch}`;
  const repository = shellQuote(path);

  if (ahead > 0 && behind === 0) {
    return new Error(
      `${label} has ${commitCount(ahead, 'local')} not pushed to ${remoteBranch}.\n` +
        `Push ${ahead === 1 ? 'it' : 'them'} before retrying:\n` +
        `  git -C ${repository} push origin ${branch}`,
    );
  }

  if (ahead === 0 && behind > 0) {
    return new Error(
      `${label} is ${commitCount(behind, 'remote')} behind ${remoteBranch}.\n` +
        `Update it before retrying:\n` +
        `  git -C ${repository} pull --ff-only origin ${branch}`,
    );
  }

  return new Error(
    `${label} has diverged from ${remoteBranch} ` +
      `(${commitCount(ahead, 'local')}, ${commitCount(behind, 'remote')}).\n` +
      `Inspect and reconcile both histories before retrying:\n` +
      `  git -C ${repository} log --oneline --left-right HEAD...${remoteBranch}`,
  );
}

function assertGitWorkspace(path, expectedBranch, label) {
  if (!existsSync(path)) {
    throw new Error(`${label} workspace does not exist: ${path}`);
  }

  const root = git(path, ['rev-parse', '--show-toplevel'], {
    capture: true,
  }).trim();
  if (resolve(root) !== resolve(path)) {
    throw new Error(`${label} must be a Git workspace root: ${path}`);
  }

  const branch = git(path, ['branch', '--show-current'], {
    capture: true,
  }).trim();
  if (branch !== expectedBranch) {
    throw new Error(
      `${label} must be on ${expectedBranch}; it is currently on ${branch || 'detached HEAD'}.`,
    );
  }

  if (git(path, ['status', '--porcelain'], { capture: true }).trim()) {
    throw new Error(`${label} contains uncommitted changes: ${path}`);
  }

  git(path, ['fetch', 'origin', expectedBranch]);
  const divergence = git(
    path,
    ['rev-list', '--left-right', '--count', `HEAD...origin/${expectedBranch}`],
    { capture: true },
  ).trim();
  const [ahead, behind] = divergence.split(/\s+/).map(Number);
  if (ahead !== 0 || behind !== 0) {
    throw gitSynchronizationError({
      path,
      branch: expectedBranch,
      label,
      ahead,
      behind,
    });
  }
}

function parseMetadata(output) {
  return Object.fromEntries(
    output
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const separator = line.indexOf('=');
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

function resolveRelease(argument) {
  const request = parseReleaseArgument(argument);
  const output = run(
    'node',
    ['tools/release.mjs', 'resolve', request.version, request.bump],
    { capture: true },
  );
  return parseMetadata(output);
}

/**
 * The `## <version>` entry is written before the release runs, because
 * `extract-changelog` refuses to publish without it. It can therefore already
 * be committed when the manifests are not, and the release has nothing left to
 * change in CHANGELOG.md.
 */
export function changelogIsAlreadyWritten(contents, version) {
  try {
    extractChangelogEntry(contents, version);
    return true;
  } catch {
    return false;
  }
}

function releaseChangelogIsAlreadyWritten(version) {
  return changelogIsAlreadyWritten(
    readFileSync(join(workspaceRoot, 'CHANGELOG.md'), 'utf8'),
    version,
  );
}

function releaseIsAlreadyPrepared(version) {
  try {
    for (const pkg of releasePackages) {
      const manifest = readJson(join(workspaceRoot, pkg.sourceManifest));
      if (manifest.version !== version) return false;
    }
    return releaseChangelogIsAlreadyWritten(version);
  } catch {
    return false;
  }
}

function hasChanges(path) {
  return Boolean(
    git(path, ['status', '--porcelain'], { capture: true }).trim(),
  );
}

export function untrackGeneratedReleaseFiles(
  path,
  generatedPaths = releaseGeneratedPaths,
) {
  // `git ls-files --` with no pathspec lists every tracked file, and removing
  // all of them from the index wrecks the release commit.
  if (generatedPaths.length === 0) return false;

  const trackedFiles = git(path, ['ls-files', '-z', '--', ...generatedPaths], {
    capture: true,
  })
    .split('\0')
    .filter(Boolean);

  if (trackedFiles.length === 0) return false;

  // Keep the generated files on disk for local tooling, but stop Git from
  // treating their changes as release input. The staged removals are included
  // in the release commit by commitAll().
  git(path, ['rm', '--cached', '--force', '--quiet', '--', ...trackedFiles]);
  return true;
}

/**
 * `git restore` fails as a whole when one pathspec matches no tracked file, so
 * a single ignored artifact in the list leaves every other file dirty. The
 * build-info files of `releaseCheckArtifacts` were untracked and gitignored by
 * `d9d367ee8` without being removed from it, which aborted the release right
 * after its preflight. Restore what Git still tracks; an ignored artifact
 * cannot reach the release commit anyway.
 */
export function trackedArtifacts(path, artifacts) {
  // `git ls-files --` with no pathspec lists every tracked file.
  if (artifacts.length === 0) return [];

  return git(path, ['ls-files', '-z', '--', ...artifacts], { capture: true })
    .split('\0')
    .filter(Boolean);
}

function restoreReleaseCheckArtifacts() {
  const tracked = trackedArtifacts(workspaceRoot, releaseCheckArtifacts);
  if (tracked.length === 0) return;
  run('git', ['restore', '--worktree', '--', ...tracked]);
}

function commitAll(path, message) {
  if (!hasChanges(path)) return false;
  git(path, ['add', '--all']);
  git(path, ['commit', '--message', message]);
  return true;
}

function gitTagExists(path, tag) {
  return Boolean(git(path, ['tag', '--list', tag], { capture: true }).trim());
}

async function askForConfirmation(version, docsRepo, demoRepo, effectDemoRepo) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Use --yes when running release:local non-interactively.');
  }

  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const answer = await prompt.question(
    `\nPublish ${version}, push ${workspaceRoot}, ${docsRepo}, ${demoRepo}, and ${effectDemoRepo}? [y/N] `,
  );
  prompt.close();
  const value = answer.trim().toLowerCase();
  if (value !== 'y' && value !== 'yes' && value !== 'o' && value !== 'oui') {
    throw new Error('Release cancelled.');
  }
}

export function lockfileRefreshArguments() {
  return [
    'install',
    '--package-lock-only',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
  ];
}

/**
 * A workspace package that depends on another one at the previous version
 * (`packages/mcp` on `@craft-ts/dev-tools`) gets a nested registry copy in the
 * lockfile. Once the release bumps the manifests, that copy is stale and
 * `npm ci` refuses to install. Resolving the lock again, now that the previous
 * version is on npm, brings it back in sync; the result is part of the release
 * commit.
 */
function refreshLockfile() {
  try {
    run('npm', lockfileRefreshArguments());
  } catch {
    process.stdout.write(
      '\nCould not refresh package-lock.json; continuing with the committed one.\n',
    );
  }
}

export function npmPublishArguments(packageRoot, channel, otp = '') {
  return [
    'publish',
    packageRoot,
    '--tag',
    channel,
    '--access',
    'public',
    ...(otp ? [`--otp=${otp}`] : []),
  ];
}

/**
 * `npm install <pkg>@beta` must never install something older than `latest`.
 * The `beta` tag stayed on 0.7.0-beta.22 through every stable release after
 * it, so the README's install command fetched a five-month-old version. A
 * stable release moves the prerelease tags along with `latest`.
 */
export function prereleaseTagsToAlign(channel) {
  return channel === 'latest' ? ['beta', 'next'] : [];
}

export function npmDistTagArguments(name, version, tag, otp = '') {
  return [
    'dist-tag',
    'add',
    `${name}@${version}`,
    tag,
    ...(otp ? [`--otp=${otp}`] : []),
  ];
}

export function releaseAffectedTestArguments(base) {
  if (!base) {
    throw new Error(
      'Missing affected base. Expected the latest release tag or an explicit base commit.',
    );
  }

  return [
    'nx',
    'affected',
    '--target=test',
    `--base=${base}`,
    '--head=HEAD',
    '--exclude=docs',
    '--skipSync',
    // One suite at a time, like the preflight: parallel suites time out on a busy machine.
    '--parallel=1',
  ];
}

function latestReleaseTag() {
  let tag;
  try {
    tag = git(
      workspaceRoot,
      ['describe', '--tags', '--match', 'v[0-9]*', '--abbrev=0', 'HEAD'],
      { capture: true },
    ).trim();
  } catch {
    tag = '';
  }
  if (!tag) {
    throw new Error(
      'Could not determine the latest release tag. Set CRAFT_RELEASE_AFFECTED_BASE to a commit.',
    );
  }
  return tag;
}

function runAffectedReleaseTests() {
  const base = process.env.CRAFT_RELEASE_AFFECTED_BASE ?? latestReleaseTag();
  process.stdout.write(`\nRunning affected tests since ${base}...\n`);
  run('npx', releaseAffectedTestArguments(base), {
    env: {
      CI: 'true',
      CRAFT_RELEASE_SKIP_SECURITY_TESTS: 'true',
    },
  });
}

function publishPackage(packageRoot, channel, otp) {
  run('npm', npmPublishArguments(packageRoot, channel, otp));
}

// The registry can take several minutes to list a freshly published version
// on every package; a few seconds of retries made the check fail although
// every `npm publish` had succeeded. Wait by time, not by attempt count.
const VERIFY_INTERVAL_SECONDS = 15;
const VERIFY_TIMEOUT_MS = Number(
  process.env.CRAFT_RELEASE_VERIFY_TIMEOUT_MS ?? 10 * 60 * 1000,
);

function verifyPublishedArtifacts(version, manifestPath) {
  const deadline = Date.now() + VERIFY_TIMEOUT_MS;
  for (let attempt = 1; ; attempt += 1) {
    const verification = parseMetadata(
      run(
        'node',
        ['tools/release.mjs', 'registry-plan', version, manifestPath],
        { capture: true },
      ),
    );
    const pending = releasePackages.filter(
      (pkg) => verification[pkg.key] !== 'skip',
    );
    if (pending.length === 0) return;

    if (Date.now() + VERIFY_INTERVAL_SECONDS * 1000 > deadline) {
      throw new Error(
        `npm registry verification failed after publication; still missing ${version} for: ${pending
          .map((pkg) => pkg.name)
          .join(', ')}.`,
      );
    }
    process.stdout.write(
      `npm registry is still propagating ${version} for ${pending.length} package(s); retrying verification (attempt ${attempt}, every ${VERIFY_INTERVAL_SECONDS}s)...\n`,
    );
    run('sleep', [String(VERIFY_INTERVAL_SECONDS)]);
  }
}

async function main(args) {
  const [argument, ...flags] = args;
  const otpFlag = flags.find((flag) => flag.startsWith('--otp='));
  const otp = otpFlag?.slice('--otp='.length) ?? '';
  const allowedFlags = new Set(['--dry-run', '--yes']);
  const unknownFlag = flags.find(
    (flag) => !allowedFlags.has(flag) && !flag.startsWith('--otp='),
  );
  if (unknownFlag) {
    throw new Error(`Unknown release option: ${unknownFlag}`);
  }

  const dryRun = flags.includes('--dry-run');
  const assumeYes = flags.includes('--yes');
  const docsRepo = resolve(
    process.env.CRAFT_DOCS_REPO ?? join(workspaceRoot, '../craft'),
  );
  const demoRepo = resolve(
    process.env.CRAFT_DEMO_REPO ?? join(workspaceRoot, '../craft-ts-demo'),
  );
  const effectDemoRepo = resolve(
    process.env.CRAFT_EFFECT_DEMO_REPO ??
      join(workspaceRoot, '../craft-ts-demo-effect'),
  );

  assertGitWorkspace(workspaceRoot, 'main', 'craft-ts');
  assertGitWorkspace(docsRepo, 'main', 'documentation');
  assertGitWorkspace(demoRepo, 'main', 'StackBlitz demo');
  assertGitWorkspace(effectDemoRepo, 'main', 'Effect StackBlitz demo');

  refreshLockfile();
  // Install exactly what the (refreshed) lockfile says, as CI does.
  run('npm', ['ci', '--no-audit', '--no-fund']);
  const release = resolveRelease(argument);
  const releaseIsPrepared = releaseIsAlreadyPrepared(release.version);
  run('node', [
    'tools/release.mjs',
    'assert-target',
    release.version,
    ...(releaseIsPrepared ? ['--allow-existing'] : []),
  ]);
  run('npm', ['run', 'release:check'], {
    env: {
      CRAFT_RELEASE_VERSION: release.version,
      CRAFT_RELEASE_SKIP_GENERATED_STARTERS: 'true',
    },
  });
  runAffectedReleaseTests();
  // Release checks refresh tracked architecture/style snapshots. They are
  // useful during validation, but are not release inputs and must not leak
  // into the version commit when the source change did not update them.
  restoreReleaseCheckArtifacts();
  if (!dryRun) syncInternalDependencyRanges(release.version);

  process.stdout.write(
    `\nRelease plan\n- version: ${release.version}\n- npm channel: ${release.channel}\n- docs: ${docsRepo}\n- StackBlitz: ${demoRepo}\n- Effect StackBlitz: ${effectDemoRepo}\n`,
  );
  if (dryRun) {
    run('git', ['restore', '--worktree', '--', 'package-lock.json']);
    process.stdout.write('\nDry run complete. No files were changed.\n');
    return;
  }

  run('npm', ['whoami']);
  run('gh', ['auth', 'status']);
  if (!assumeYes) {
    await askForConfirmation(
      release.version,
      docsRepo,
      demoRepo,
      effectDemoRepo,
    );
  }

  if (releaseIsPrepared) {
    process.stdout.write(
      `\n${release.version} is already present in package manifests and CHANGELOG.md; reusing it for the first npm publication of the new scope.\n`,
    );
  } else {
    run('npx', ['nx', 'release', 'version', release.version]);
    syncWorkspacePackageLock();
    run('npx', ['nx', 'release', 'changelog', release.version]);
  }
  run('npx', [
    'nx',
    'run-many',
    '-t',
    'build',
    '-p',
    ...releasePackages.map(({ project }) => project),
  ]);
  run('npx', ['nx', 'build', 'docs-herbier']);
  run('node', ['tools/release.mjs', 'assert-manifests', release.version]);
  restoreReleaseCheckArtifacts();
  untrackGeneratedReleaseFiles(workspaceRoot);
  run('node', [
    'tools/release.mjs',
    'assert-changes',
    ...(releaseIsPrepared ? ['--allow-subset'] : []),
    ...(releaseChangelogIsAlreadyWritten(release.version)
      ? ['--changelog-already-written']
      : []),
  ]);

  syncDemoWorkspace(
    join(workspaceRoot, 'apps/demo'),
    demoRepo,
    release.version,
  );
  syncEffectDemoWorkspace(
    join(workspaceRoot, 'apps/demo-effect'),
    effectDemoRepo,
    release.version,
  );
  syncBuiltDocumentation(
    join(workspaceRoot, 'dist/apps/docs-herbier'),
    docsRepo,
  );

  const artifactsDirectory = mkdtempSync(join(tmpdir(), 'craft-ts-release-'));
  run('node', [
    'tools/release.mjs',
    'pack',
    release.version,
    artifactsDirectory,
  ]);

  const workspaceChanged = commitAll(
    workspaceRoot,
    `chore(release): publish ${release.version}`,
  );
  const docsChanged = commitAll(
    docsRepo,
    `docs: deploy craft-ts ${release.version}`,
  );
  const demoChanged = commitAll(
    demoRepo,
    `chore: sync examples for craft-ts ${release.version}`,
  );
  const effectDemoChanged = commitAll(
    effectDemoRepo,
    `chore: sync Effect examples for craft-ts ${release.version}`,
  );

  process.stdout.write('\nPushing release commits before npm publication...\n');
  if (workspaceChanged) git(workspaceRoot, ['push', 'origin', 'main']);
  if (docsChanged) git(docsRepo, ['push', 'origin', 'main']);
  if (demoChanged) git(demoRepo, ['push', 'origin', 'main']);
  if (effectDemoChanged) git(effectDemoRepo, ['push', 'origin', 'main']);

  const plan = parseMetadata(
    run(
      'node',
      [
        'tools/release.mjs',
        'registry-plan',
        release.version,
        join(artifactsDirectory, 'manifest.json'),
      ],
      { capture: true },
    ),
  );
  for (const pkg of releasePackages) {
    if (plan[pkg.key] === 'publish') {
      publishPackage(
        resolve(workspaceRoot, pkg.distRoot),
        release.channel,
        otp,
      );
    }
  }

  verifyPublishedArtifacts(
    release.version,
    join(artifactsDirectory, 'manifest.json'),
  );
  for (const tag of prereleaseTagsToAlign(release.channel)) {
    for (const pkg of releasePackages) {
      run('npm', npmDistTagArguments(pkg.name, release.version, tag, otp));
    }
  }

  const existingReleaseTag = gitTagExists(workspaceRoot, release.tag);
  if (existingReleaseTag) {
    process.stdout.write(
      `\nReusing existing Git tag ${release.tag}; it already belongs to the previous-scope release.\n`,
    );
    git(workspaceRoot, ['push', 'origin', 'main']);
  } else {
    git(workspaceRoot, [
      'tag',
      '--annotate',
      release.tag,
      '--message',
      release.tag,
    ]);
    git(workspaceRoot, ['push', '--atomic', 'origin', 'main', release.tag]);
  }

  const notesPath = join(artifactsDirectory, 'release-notes.md');
  run('node', [
    'tools/release.mjs',
    'extract-changelog',
    release.version,
    notesPath,
  ]);
  if (!existingReleaseTag) {
    const releaseArguments = [
      'release',
      'create',
      release.tag,
      '--repo',
      'craft-ts/craft-ts',
      '--verify-tag',
      '--title',
      release.tag,
      '--notes-file',
      notesPath,
    ];
    if (release.prerelease === 'true') releaseArguments.push('--prerelease');
    run('gh', releaseArguments);
  }

  rmSync(artifactsDirectory, { recursive: true, force: true });
  process.stdout.write(
    `\nPublished ${release.version}. Documentation and StackBlitz sources are up to date.\n`,
  );
}

if (process.argv[1] === scriptPath) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  });
}
