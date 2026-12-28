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
  describeBrokenLinks,
  waitForPublishedLinks,
} from './check-published-docs.mjs';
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
  'apps/demo-ssr/architecture/catalog.ts',
  'apps/demo-ecommerce/architecture/catalog.ts',
  'apps/log-server/tsconfig.tsbuildinfo',
  'libs/style-testing/attestation-app/architecture/catalog.ts',
  'packages/function-registry-mcp/tsconfig.tsbuildinfo',
  'packages/log-mcp/tsconfig.tsbuildinfo',
  'packages/session-trace/tsconfig.tsbuildinfo',
];

/**
 * A shell with `NODE_ENV=development` would publish development builds of the
 * packages, documentation and demo: each tool must choose its own mode.
 */
export function releaseEnvironment(environment, overrides = {}) {
  const inherited = { ...environment };
  delete inherited.NODE_ENV;
  return { ...inherited, NX_DAEMON: 'false', ...overrides };
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd ?? workspaceRoot,
    encoding: 'utf8',
    env: releaseEnvironment(process.env, options.env),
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

function syncDemoOxlint(sourceDemoRoot, targetDemoRoot, targetManifest) {
  const sourceConfig = join(sourceDemoRoot, 'oxlint.config.standalone.mts');
  if (!existsSync(sourceConfig)) {
    throw new Error(`Missing standalone demo Oxlint config: ${sourceConfig}`);
  }

  cpSync(sourceConfig, join(targetDemoRoot, 'oxlint.config.mts'));
  // The rules come from the workspace sources here, from npm once exported.
  const workspaceRules = '../../libs/dev-tools/src/oxlint-rules/index.cjs';
  const rules = readFileSync(
    join(sourceDemoRoot, 'craft-lint-rules.mts'),
    'utf8',
  );
  if (!rules.includes(workspaceRules)) {
    throw new Error(`craft-lint-rules.mts no longer imports ${workspaceRules}`);
  }
  writeFileSync(
    join(targetDemoRoot, 'craft-lint-rules.mts'),
    rules.replace(workspaceRules, '@craft-ts/dev-tools/oxlint-rules'),
  );
  // What an earlier export left.
  for (const file of [
    'eslint.config.js',
    'eslint.config.mjs',
    'craft-eslint-rules.mjs',
    'eslint.config.standalone.mjs',
  ]) {
    rmSync(join(targetDemoRoot, file), { force: true });
  }

  const workspaceManifest = readJson(join(workspaceRoot, 'package.json'));
  targetManifest.devDependencies ??= {};
  for (const dependency of ['@eslint/js', 'eslint', 'typescript-eslint']) {
    delete targetManifest.devDependencies[dependency];
  }
  const version = workspaceManifest.devDependencies?.oxlint;
  if (!version) throw new Error('Missing workspace dependency: oxlint');
  targetManifest.devDependencies.oxlint = version;

  targetManifest.scripts ??= {};
  targetManifest.scripts.lint = 'oxlint . --fix';
  targetManifest.scripts['lint:check'] = 'oxlint .';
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

/** The published packages the demo sources import. */
const demoCraftDependencies = [
  '@craft-ts/ai',
  '@craft-ts/component',
  '@craft-ts/core',
  '@craft-ts/dev-tools',
  '@craft-ts/i18n',
  '@craft-ts/stream',
  '@craft-ts/style',
  '@craft-ts/ui',
];

/**
 * Pins every CraftTS package of the demo to the release, including one the
 * list above does not name: the packages are peers of each other on the same
 * release line, so a single one left behind makes `npm install` fail.
 */
function pinDemoCraftPackages(manifest, version) {
  const pinned = (dependencies = {}, required = []) => ({
    ...dependencies,
    ...Object.fromEntries(
      [...Object.keys(dependencies), ...required]
        .filter((name) => name.startsWith('@craft-ts/'))
        .map((name) => [name, version]),
    ),
  });
  manifest.dependencies = pinned(manifest.dependencies, demoCraftDependencies);
  manifest.devDependencies = pinned(manifest.devDependencies, [
    '@craft-ts/style-testing',
  ]);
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
  syncDemoOxlint(sourceDemoRoot, targetDemoRoot, targetManifest);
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

  // A stray copy the public repository carried.
  rmSync(join(targetDemoRoot, 'README copy.md'), { force: true });
  // The demo cannot promise more Node versions than the packages it installs.
  targetManifest.engines = readJson(
    join(workspaceRoot, 'package.json'),
  ).engines;
  // Limited to the home page example: the whole demo takes too long to check
  // in a browser. StackBlitz has no other checker than `tsc`.
  targetManifest.scripts.typecheck = 'tsc -p src/app/examples/cart';
  pinDemoCraftPackages(targetManifest, version);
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

  if (!existsSync(join(buildRoot, '.nojekyll'))) {
    throw new Error(
      `Documentation build is missing .nojekyll in ${buildRoot}: GitHub Pages would not serve the Markdown pages.`,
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

/**
 * The site is deployed by GitHub after the push, so its links are only known to
 * work once it is online. The packages are out by then: this reports, it never fails.
 */
async function reportPublishedDocumentation() {
  process.stdout.write('\nChecking the published documentation links...\n');
  const { checked, broken } = await waitForPublishedLinks();
  process.stdout.write(
    checked > 0 && broken.length === 0
      ? `${checked} links of llms.txt answer.\n`
      : `Warning: ${describeBrokenLinks({ checked, broken })}\nThe site may still be deploying. Check again with: node tools/check-published-docs.mjs\n`,
  );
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

function assertGitWorkspace(
  path,
  expectedBranch,
  label,
  { tolerateAhead = () => false } = {},
) {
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
  if (behind === 0 && ahead !== 0 && tolerateAhead(path, expectedBranch))
    return;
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
  let request = parseReleaseArgument(argument);
  if (request.bump) {
    const current = readJson(
      join(workspaceRoot, releasePackages[0].sourceManifest),
    ).version;
    const unfinished = unfinishedReleaseVersion(
      workspaceRoot,
      current,
      releaseIsAlreadyPrepared(current),
    );
    if (unfinished) {
      process.stdout.write(
        `\n${unfinished} is committed but not tagged: finishing it instead of a ${request.bump} bump.\n`,
      );
      request = { bump: '', version: unfinished };
    }
  }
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

/**
 * `nx release changelog` writes its section above the hand-written
 * `## Unreleased` one, which would then be missing from the GitHub release
 * notes: they stop at the next `## `. Move those notes into the new version,
 * above the commit list. Only the section right after the version is merged.
 */
export function mergeUnreleasedNotes(contents, version) {
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sections = contents.split(/^(?=## )/m);
  const heading = new RegExp(
    `^## ${escapedVersion}(?: \\([^\\n]+\\))?\\s*$`,
    'm',
  );
  const index = sections.findIndex((section) => heading.test(section));
  const unreleased = sections[index + 1];
  if (index < 0 || !/^## Unreleased[ \t]*$/m.test(unreleased ?? '')) {
    return contents;
  }

  const [title, ...body] = sections[index].split('\n');
  const [commits, thanks = ''] = body
    .join('\n')
    .split(/^(?=###[ \t]+❤️[ \t]+Thank You)/m);
  const commitList = commits.trim().replace(/^### /gm, '#### ');
  const merged = [
    title,
    unreleased.slice(unreleased.indexOf('\n') + 1).trim(),
    commitList && `### Liste des commits\n\n${commitList}`,
    thanks.trim(),
  ]
    .filter(Boolean)
    .join('\n\n');
  const after = sections.slice(index + 2).join('');

  return [
    ...sections.slice(0, index),
    `${merged}\n${after ? '\n' : ''}`,
    after,
  ].join('');
}

function mergeUnreleasedChangelog(version) {
  const path = join(workspaceRoot, 'CHANGELOG.md');
  const contents = readFileSync(path, 'utf8');
  const merged = mergeUnreleasedNotes(contents, version);
  if (merged !== contents) writeFileSync(path, merged);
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

const lockfileCommitPrefix = 'chore(release): refresh lockfile for ';

// Not a workspace: npm resolves it from the registry, so the lockfile can only
// name the released version once that version is published.
const registryPackage = '@craft-ts/dev-tools';

const LOCKFILE_ATTEMPTS = 10;
const LOCKFILE_INTERVAL_MS = 30 * 1000;

function changedPaths(path) {
  return git(path, ['status', '--porcelain'], { capture: true })
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3));
}

function hasReleaseCommit(path, version) {
  const subject = `chore(release): publish ${version}`;
  return git(
    path,
    ['log', '--fixed-strings', `--grep=${subject}`, '--format=%s'],
    { capture: true },
  )
    .split('\n')
    .includes(subject);
}

function tagIsOnOrigin(path, tag) {
  return Boolean(
    git(path, ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], {
      capture: true,
    }).trim(),
  );
}

/**
 * After publication, a bump would resolve to the version after the one that
 * still misses its lockfile commit or its tag.
 */
export function unfinishedReleaseVersion(path, currentVersion, prepared) {
  return prepared &&
    hasReleaseCommit(path, currentVersion) &&
    !tagIsOnOrigin(path, `v${currentVersion}`)
    ? currentVersion
    : '';
}

/**
 * On a rerun, the refreshed lockfile is the only change left. It belongs to the
 * commit that follows publication, not to a second publish commit.
 */
export function releaseIsAlreadyCommitted(path, version, prepared) {
  return (
    prepared &&
    hasReleaseCommit(path, version) &&
    changedPaths(path).every((file) => file === 'package-lock.json')
  );
}

/** True when the only unpushed work is what a failed push of this script left. */
export function holdsOnlyLockfileRefresh(path, branch) {
  const commits = git(path, ['rev-list', `origin/${branch}..HEAD`], {
    capture: true,
  })
    .split('\n')
    .filter(Boolean);

  return (
    commits.length > 0 &&
    commits.every((commit) => {
      const [subject, ...files] = git(
        path,
        ['show', '--name-only', '--format=%s', commit],
        { capture: true },
      )
        .split('\n')
        .filter(Boolean);
      return (
        subject.startsWith(lockfileCommitPrefix) &&
        files.join() === 'package-lock.json'
      );
    })
  );
}

// npm keeps a locked prerelease that still satisfies `^x.y.z-beta.0`.
function lockSatisfiesRelease(entry, version) {
  if (!entry?.integrity) return false;
  if (entry.version === version) return true;

  const release = parseReleaseVersion(version);
  if (!release.prerelease) return false;
  const [base, suffix = ''] = entry.version.split('-');
  const [preid, number] = suffix.split('.');
  return (
    base === `${release.major}.${release.minor}.${release.patch}` &&
    preid === release.preid &&
    Number(number) <= release.prereleaseNumber
  );
}

function commitPublishedLockfile({ root, version, runNpm, sleep, attempts }) {
  for (let attempt = 1; ; attempt += 1) {
    let failure;
    try {
      // `--prefer-online`: npm's cached metadata predates the publication.
      runNpm([...lockfileRefreshArguments(), '--prefer-online']);
      const entry = readJson(join(root, 'package-lock.json')).packages?.[
        `node_modules/${registryPackage}`
      ];
      if (lockSatisfiesRelease(entry, version)) break;
      failure = `package-lock.json still holds ${registryPackage}@${entry?.version ?? 'none'}.`;
    } catch (error) {
      failure = error.message;
    }
    if (attempt >= attempts) {
      throw new Error(`Could not refresh package-lock.json: ${failure}`);
    }
    process.stdout.write(
      `The registry may still be propagating ${version}; retrying the lockfile (attempt ${attempt} of ${attempts})...\n`,
    );
    sleep(LOCKFILE_INTERVAL_MS);
  }

  runNpm(['ci', '--dry-run', '--ignore-scripts']);

  const changed = changedPaths(root);
  const unexpected = changed.filter((file) => file !== 'package-lock.json');
  if (unexpected.length > 0) {
    throw new Error(
      `The lockfile refresh must only change package-lock.json; also changed: ${unexpected.join(', ')}.`,
    );
  }
  if (changed.length === 0) return;
  git(root, ['add', '--', 'package-lock.json']);
  git(root, ['commit', '--message', `${lockfileCommitPrefix}${version}`]);
}

/**
 * Everything that follows publication: the lockfile commit, then the tag on it.
 * Safe to run again after a failure at any point.
 */
export function finishRelease({
  root,
  version,
  tag,
  runNpm = (args) => run('npm', args, { cwd: root }),
  sleep = (ms) => run('sleep', [String(ms / 1000)]),
  attempts = LOCKFILE_ATTEMPTS,
}) {
  try {
    commitPublishedLockfile({ root, version, runNpm, sleep, attempts });

    if (tagIsOnOrigin(root, tag)) {
      process.stdout.write(`\nReusing existing Git tag ${tag}.\n`);
      git(root, ['push', 'origin', 'main']);
      return { alreadyReleased: true };
    }

    if (!gitTagExists(root, tag)) {
      git(root, ['tag', '--annotate', tag, '--message', tag]);
    } else {
      const [tagged, head] = git(
        root,
        ['rev-parse', `${tag}^{commit}`, 'HEAD'],
        {
          capture: true,
        },
      )
        .trim()
        .split('\n');
      if (tagged !== head) {
        throw new Error(
          `The local tag ${tag} does not point at HEAD. Check it, then delete it: git tag -d ${tag}`,
        );
      }
    }
    git(root, ['push', '--atomic', 'origin', 'main', tag]);
    return { alreadyReleased: false };
  } catch (error) {
    // A half-refreshed lockfile would stop the rerun at the clean-tree check.
    git(root, ['restore', '--staged', '--worktree', '--', 'package-lock.json']);
    throw new Error(
      `${error.message}\n\n` +
        `The ${version} packages are already published on npm, but ${tag} is not released yet.\n` +
        `Fix the cause, then rerun with the exact version:\n` +
        `  npm run release:local -- ${version}`,
    );
  }
}

export function publishPendingPackages(plan, packages, publish) {
  for (const pkg of packages) {
    if (plan[pkg.key] === 'publish') publish(pkg);
  }
}

async function askForConfirmation(version, docsRepo, demoRepo) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Use --yes when running release:local non-interactively.');
  }

  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const answer = await prompt.question(
    `\nPublish ${version}, push ${workspaceRoot}, ${docsRepo}, and ${demoRepo}? [y/N] `,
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

  assertGitWorkspace(workspaceRoot, 'main', 'craft-ts', {
    tolerateAhead: holdsOnlyLockfileRefresh,
  });
  assertGitWorkspace(docsRepo, 'main', 'documentation');
  assertGitWorkspace(demoRepo, 'main', 'StackBlitz demo');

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
    `\nRelease plan\n- version: ${release.version}\n- npm channel: ${release.channel}\n- docs: ${docsRepo}\n- StackBlitz: ${demoRepo}\n`,
  );
  if (dryRun) {
    run('git', ['restore', '--worktree', '--', 'package-lock.json']);
    process.stdout.write('\nDry run complete. No files were changed.\n');
    return;
  }

  run('npm', ['whoami']);
  run('gh', ['auth', 'status']);
  if (!assumeYes) {
    await askForConfirmation(release.version, docsRepo, demoRepo);
  }

  if (releaseIsPrepared) {
    process.stdout.write(
      `\n${release.version} is already present in package manifests and CHANGELOG.md; reusing it for the first npm publication of the new scope.\n`,
    );
  } else {
    run('npx', ['nx', 'release', 'version', release.version]);
    syncWorkspacePackageLock();
    run('npx', ['nx', 'release', 'changelog', release.version]);
    mergeUnreleasedChangelog(release.version);
    // Nx does not write Prettier's format, which CI checks on `main`.
    run('npx', ['prettier', '--write', 'CHANGELOG.md']);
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

  const workspaceChanged =
    !releaseIsAlreadyCommitted(
      workspaceRoot,
      release.version,
      releaseIsPrepared,
    ) && commitAll(workspaceRoot, `chore(release): publish ${release.version}`);
  const docsChanged = commitAll(
    docsRepo,
    `docs: deploy craft-ts ${release.version}`,
  );
  const demoChanged = commitAll(
    demoRepo,
    `chore: sync examples for craft-ts ${release.version}`,
  );

  process.stdout.write('\nPushing release commits before npm publication...\n');
  if (workspaceChanged) git(workspaceRoot, ['push', 'origin', 'main']);
  // The demo before the documentation: a page of the documentation links to
  // files of the demo, so it must never be online ahead of them.
  if (demoChanged) git(demoRepo, ['push', 'origin', 'main']);
  if (docsChanged) git(docsRepo, ['push', 'origin', 'main']);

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
  publishPendingPackages(plan, releasePackages, (pkg) =>
    publishPackage(resolve(workspaceRoot, pkg.distRoot), release.channel, otp),
  );

  verifyPublishedArtifacts(
    release.version,
    join(artifactsDirectory, 'manifest.json'),
  );
  for (const tag of prereleaseTagsToAlign(release.channel)) {
    for (const pkg of releasePackages) {
      run('npm', npmDistTagArguments(pkg.name, release.version, tag, otp));
    }
  }

  const { alreadyReleased } = finishRelease({
    root: workspaceRoot,
    version: release.version,
    tag: release.tag,
  });

  const notesPath = join(artifactsDirectory, 'release-notes.md');
  run('node', [
    'tools/release.mjs',
    'extract-changelog',
    release.version,
    notesPath,
  ]);
  if (!alreadyReleased) {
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
  if (docsChanged) await reportPublishedDocumentation();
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
