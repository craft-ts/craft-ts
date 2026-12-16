#!/usr/bin/env node

import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  readdirSync,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const releasePackages = [
  {
    key: 'core',
    name: '@craft-ts/core',
    project: 'craft-ts-core',
    sourceManifest: 'libs/core/package.json',
    distRoot: 'dist/libs/core',
  },
  {
    key: 'component',
    name: '@craft-ts/component',
    project: 'craft-ts-component',
    sourceManifest: 'libs/component/package.json',
    distRoot: 'dist/libs/component',
  },
  {
    key: 'ai',
    name: '@craft-ts/ai',
    project: 'craft-ts-ai',
    sourceManifest: 'libs/ai/package.json',
    distRoot: 'dist/libs/ai',
  },
  {
    key: 'effect',
    name: '@craft-ts/effect',
    project: 'craft-ts-effect',
    sourceManifest: 'libs/effect/package.json',
    distRoot: 'dist/libs/effect',
  },
  {
    key: 'stream',
    name: '@craft-ts/stream',
    project: 'craft-ts-stream',
    sourceManifest: 'libs/stream/package.json',
    distRoot: 'dist/libs/stream',
  },
  {
    key: 'stream_effect',
    name: '@craft-ts/stream-effect',
    project: 'craft-ts-stream-effect',
    sourceManifest: 'libs/stream-effect/package.json',
    distRoot: 'dist/libs/stream-effect',
  },
  {
    key: 'dev_tools',
    name: '@craft-ts/dev-tools',
    project: 'dev-tools',
    sourceManifest: 'libs/dev-tools/package.json',
    distRoot: 'dist/libs/dev-tools',
  },
  {
    key: 'deploy',
    name: '@craft-ts/deploy',
    project: 'craft-ts-deploy',
    sourceManifest: 'libs/deploy/package.json',
    distRoot: 'dist/libs/deploy',
  },
  {
    key: 'attest',
    name: '@craft-ts/attest',
    project: 'craft-ts-attest',
    sourceManifest: 'libs/attest/package.json',
    distRoot: 'dist/libs/attest',
  },
  {
    key: 'cli',
    name: '@craft-ts/cli',
    project: 'craft-ts-cli',
    sourceManifest: 'libs/cli/package.json',
    distRoot: 'dist/libs/cli',
  },
  {
    key: 'deploy_alchemy',
    name: '@craft-ts/deploy-alchemy',
    project: 'craft-ts-deploy-alchemy',
    sourceManifest: 'libs/deploy-alchemy/package.json',
    distRoot: 'dist/libs/deploy-alchemy',
  },
  {
    key: 'style',
    name: '@craft-ts/style',
    project: 'craft-ts-style',
    sourceManifest: 'libs/style/package.json',
    distRoot: 'dist/libs/style',
  },
  {
    key: 'style_testing',
    name: '@craft-ts/style-testing',
    project: 'craft-ts-style-testing',
    sourceManifest: 'libs/style-testing/package.json',
    distRoot: 'dist/libs/style-testing',
  },
  {
    key: 'ui',
    name: '@craft-ts/ui',
    project: 'craft-ts-ui',
    sourceManifest: 'libs/ui/package.json',
    distRoot: 'dist/libs/ui',
  },
  {
    key: 'i18n',
    name: '@craft-ts/i18n',
    project: 'craft-ts-i18n',
    sourceManifest: 'libs/i18n/package.json',
    distRoot: 'dist/libs/i18n',
  },
  {
    key: 'i18n_effect',
    name: '@craft-ts/i18n-effect',
    project: 'craft-ts-i18n-effect',
    sourceManifest: 'libs/i18n-effect/package.json',
    distRoot: 'dist/libs/i18n-effect',
  },
  {
    key: 'mcp',
    name: '@craft-ts/mcp',
    project: 'mcp',
    sourceManifest: 'packages/mcp/package.json',
    distRoot: 'packages/mcp',
  },
  {
    key: 'session_trace',
    name: '@craft-ts/session-trace',
    project: 'session-trace',
    sourceManifest: 'packages/session-trace/package.json',
    distRoot: 'packages/session-trace',
  },
  {
    key: 'log_server',
    name: '@craft-ts/log-server',
    project: 'log-server',
    sourceManifest: 'apps/log-server/package.json',
    distRoot: 'apps/log-server',
  },
  {
    key: 'log_mcp',
    name: '@craft-ts/log-mcp',
    project: 'log-mcp',
    sourceManifest: 'packages/log-mcp/package.json',
    distRoot: 'packages/log-mcp',
  },
  {
    key: 'function_registry_mcp',
    name: '@craft-ts/function-registry-mcp',
    project: 'function-registry-mcp',
    sourceManifest: 'packages/function-registry-mcp/package.json',
    distRoot: 'packages/function-registry-mcp',
  },
  {
    key: 'graph_mcp',
    name: '@craft-ts/graph-mcp',
    project: 'graph-mcp',
    sourceManifest: 'packages/graph-mcp/package.json',
    distRoot: 'dist/packages/graph-mcp',
  },
];

export const releaseTrackedFiles = [
  'CHANGELOG.md',
  'package-lock.json',
  ...releasePackages.map(({ sourceManifest }) => sourceManifest),
].sort();

const internalDependencyFields = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
];

/**
 * Lists every way the workspace manifests break the fixed release group.
 *
 * The group used to be kept by hand in two places, and nothing compared them
 * with the manifests: `@craft-ts/attest` was never added, stayed at 0.8.3, and
 * `@craft-ts/cli@0.12.0` was published depending on a package npm never had.
 * The private `ui` and `docs-ui` kept `^0.8.8` and `^0.9.3` peers for the same
 * reason. Each rule below closes one of those gaps.
 *
 * @param {{ nxReleaseProjects: string[], manifests: { path: string, manifest: Record<string, any> }[] }} input
 * @returns {string[]}
 */
export function releaseGroupProblems({ nxReleaseProjects, manifests }) {
  const problems = [];
  const releasedNames = new Set(releasePackages.map(({ name }) => name));
  const releasedManifests = new Set(
    releasePackages.map(({ sourceManifest }) => sourceManifest),
  );

  const projects = releasePackages.map(({ project }) => project);
  if (JSON.stringify(nxReleaseProjects) !== JSON.stringify(projects)) {
    problems.push(
      `nx.json release.projects must list the releasePackages projects in the same order: ${projects.join(', ')}.`,
    );
  }

  const versions = new Set(
    manifests
      .filter(({ path }) => releasedManifests.has(path))
      .map(({ manifest }) => manifest.version),
  );
  if (versions.size > 1) {
    problems.push(
      `Released packages must share one version; found ${[...versions].join(', ')}.`,
    );
  }
  const [version] = versions;
  const expectedRange = version ? releaseDependencyRange(version) : undefined;

  for (const { path, manifest } of manifests) {
    const name = manifest.name ?? '';
    const released = releasedManifests.has(path);
    if (released) {
      const missing = requiredPublishedFields.filter(
        (field) => manifest[field] === undefined,
      );
      if (missing.length > 0) {
        problems.push(`${path} is published without ${missing.join(', ')}.`);
      }
    }
    if (name.startsWith('@craft-ts/') && !manifest.private && !released) {
      problems.push(
        `${path} publishes ${name} but is not in releasePackages; add it or mark it private.`,
      );
    }

    for (const field of internalDependencyFields) {
      for (const [dependency, range] of Object.entries(manifest[field] ?? {})) {
        if (!dependency.startsWith('@craft-ts/')) continue;
        if (released && !releasedNames.has(dependency)) {
          problems.push(
            `${path} (${field}) depends on ${dependency}, which is not released with it.`,
          );
          continue;
        }
        if (!releasedNames.has(dependency)) continue;
        if (range === '*' || range === expectedRange) continue;
        problems.push(
          `${path} (${field}) asks ${dependency}@${range}; expected ${expectedRange}${released ? '' : " or '*'"}.`,
        );
      }
    }
  }

  return problems;
}

/**
 * What npm shows on a package page, and what a bundler reads to tree-shake it.
 * Several 0.12.0 manifests shipped without a licence or a repository link.
 */
export const requiredPublishedFields = [
  'description',
  'license',
  'repository',
  'homepage',
  'bugs',
  'engines',
  'sideEffects',
];

/** The range a package of the group uses for another one, at `version`. */
export function releaseDependencyRange(version) {
  const release = parseReleaseVersion(version);
  const base = `${release.major}.${release.minor}.${release.patch}`;
  return release.preid ? `^${base}-${release.preid}.0` : `^${base}`;
}

/** Every `package.json` directly under `libs/`, `packages/` and `apps/`. */
export function readWorkspaceManifests(root = '.') {
  return ['libs', 'packages', 'apps'].flatMap((group) =>
    readdirSync(join(root, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${group}/${entry.name}/package.json`)
      .filter((path) => existsSync(join(root, path)))
      .map((path) => ({
        path,
        manifest: JSON.parse(readFileSync(join(root, path), 'utf8')),
      })),
  );
}

export function assertReleaseGroup(root = '.') {
  const problems = releaseGroupProblems({
    nxReleaseProjects: JSON.parse(readFileSync(join(root, 'nx.json'), 'utf8'))
      .release.projects,
    manifests: readWorkspaceManifests(root),
  });
  if (problems.length > 0) {
    throw new Error(
      `The release group is out of sync:\n- ${problems.join('\n- ')}`,
    );
  }
}

/**
 * npm shows a package's README on its page, and the MIT licence requires the
 * text to travel with the code. Both were missing from several 0.12.0 tarballs.
 */
export function missingNpmPackDocuments(paths) {
  const files = new Set(paths.map((path) => path.toLowerCase()));
  return ['README.md', 'LICENSE'].filter(
    (required) => !files.has(required.toLowerCase()),
  );
}

export function assertNpmPackHasDocuments(packageName, paths) {
  const missing = missingNpmPackDocuments(paths);
  if (missing.length > 0) {
    throw new Error(
      `${packageName} npm pack is missing ${missing.join(' and ')}.`,
    );
  }
}

// Paths that checks write while they run and that must not count as release
// changes. None today.
export const releaseGeneratedPaths = [];

export function filterReleaseChanges(
  paths,
  generatedPaths = releaseGeneratedPaths,
) {
  return paths.filter(
    (path) =>
      !generatedPaths.some(
        (generatedPath) =>
          path === generatedPath || path.startsWith(`${generatedPath}/`),
      ),
  );
}

const unpublishedNpmPackPath =
  /(^|\/)tests(\/|$)|(?:^|\/)[^/]+\.(?:spec|test)\.(?:[cm]?[jt]sx?)$/;

export function unpublishedNpmPackPaths(paths) {
  return paths.filter((path) => unpublishedNpmPackPath.test(path));
}

export function assertNpmPackExcludesTests(packageName, paths) {
  const leaked = unpublishedNpmPackPaths(paths);
  if (leaked.length === 0) return;
  throw new Error(
    `${packageName} tarball must not include tests; found ${leaked.join(', ')}.`,
  );
}

export function parseReleaseVersion(version) {
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(beta|rc)\.(0|[1-9]\d*))?$/.exec(
      version,
    );

  if (!match) {
    throw new Error(
      `Invalid release version "${version}". Expected x.y.z, x.y.z-beta.N, or x.y.z-rc.N.`,
    );
  }

  const [, major, minor, patch, preid, prereleaseNumber] = match;
  const prerelease = Boolean(preid);

  return {
    version,
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    preid: preid ?? null,
    prereleaseNumber:
      prereleaseNumber === undefined ? null : Number(prereleaseNumber),
    prerelease,
    channel: preid === 'beta' ? 'beta' : preid === 'rc' ? 'next' : 'latest',
    branch: `release/v${version}`,
    tag: `v${version}`,
  };
}

export function compareReleaseVersions(left, right) {
  const a = typeof left === 'string' ? parseReleaseVersion(left) : left;
  const b = typeof right === 'string' ? parseReleaseVersion(right) : right;

  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }

  if (!a.prerelease && !b.prerelease) return 0;
  if (!a.prerelease) return 1;
  if (!b.prerelease) return -1;
  if (a.preid !== b.preid) return a.preid < b.preid ? -1 : 1;
  if (a.prereleaseNumber === b.prereleaseNumber) return 0;
  return a.prereleaseNumber < b.prereleaseNumber ? -1 : 1;
}

export function bumpReleaseVersion(currentVersion, bump) {
  const current = parseReleaseVersion(currentVersion);

  switch (bump) {
    case 'patch':
      return current.prerelease
        ? `${current.major}.${current.minor}.${current.patch}`
        : `${current.major}.${current.minor}.${current.patch + 1}`;
    case 'minor':
      return `${current.major}.${current.minor + 1}.0`;
    case 'major':
      return `${current.major + 1}.0.0`;
    default:
      throw new Error(
        `Unsupported release bump "${bump}". Expected patch, minor, or major.`,
      );
  }
}

export function resolveReleaseVersion(version, bump, publishedVersions) {
  const exactVersion = version.trim();
  const requestedBump = bump.trim();

  if (Boolean(exactVersion) === Boolean(requestedBump)) {
    throw new Error('Provide exactly one of version or bump.');
  }

  if (exactVersion) {
    return parseReleaseVersion(exactVersion).version;
  }

  const supportedVersions = publishedVersions.filter((candidate) => {
    try {
      parseReleaseVersion(candidate);
      return true;
    } catch {
      return false;
    }
  });

  const latestVersion = supportedVersions.sort(compareReleaseVersions).at(-1);
  if (!latestVersion) {
    throw new Error('No supported published versions were found on npm.');
  }

  return bumpReleaseVersion(latestVersion, requestedBump);
}

export function extractChangelogEntry(contents, version) {
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const heading = new RegExp(
    `^## ${escapedVersion}(?: \\([^\\n]+\\))?\\s*$`,
    'm',
  );
  const match = heading.exec(contents);

  if (!match) {
    throw new Error(`CHANGELOG.md does not contain a "## ${version}" entry.`);
  }

  const entryStart = match.index;
  const remaining = contents.slice(entryStart + match[0].length);
  const nextHeading = /^## /m.exec(remaining);
  const entryEnd = nextHeading
    ? entryStart + match[0].length + nextHeading.index
    : contents.length;

  return contents.slice(entryStart, entryEnd).trim() + '\n';
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    ...options,
  });
}

function npmViewJson(spec, field) {
  const result = spawnSync('npm', ['view', spec, field, '--json'], {
    encoding: 'utf8',
  });

  if (result.status === 0) {
    return JSON.parse(result.stdout || 'null');
  }

  const failure = `${result.stdout}\n${result.stderr}`;
  if (failure.includes('E404')) return null;
  throw new Error(`npm view failed for ${spec}:\n${failure.trim()}`);
}

function publishedReleaseVersions() {
  return releasePackages.flatMap((pkg) => {
    const versions = npmViewJson(pkg.name, 'versions');
    if (versions === null) return [];
    if (!Array.isArray(versions) || versions.length === 0) {
      throw new Error(`No published versions were found for ${pkg.name}.`);
    }
    return versions;
  });
}

function assertTargetVersion(version, allowExisting = false) {
  parseReleaseVersion(version);

  for (const pkg of releasePackages) {
    const versions = npmViewJson(pkg.name, 'versions');
    if (versions === null) continue;
    if (!Array.isArray(versions) || versions.length === 0) {
      throw new Error(`No published versions were found for ${pkg.name}.`);
    }
    if (!allowExisting && versions.includes(version)) {
      throw new Error(`${pkg.name}@${version} is already published.`);
    }

    const supportedVersions = versions.filter((candidate) => {
      try {
        parseReleaseVersion(candidate);
        return true;
      } catch {
        return false;
      }
    });
    const latest = supportedVersions.sort(compareReleaseVersions).at(-1);
    if (!latest) continue;
    const order = compareReleaseVersions(version, latest);
    if (order < 0 || (!allowExisting && order === 0)) {
      throw new Error(
        `${version} must be greater than the latest ${pkg.name} version (${latest ?? 'unknown'}).`,
      );
    }
  }
}

function assertManifests(version) {
  parseReleaseVersion(version);
  for (const pkg of releasePackages) {
    const manifest = readJson(pkg.sourceManifest);
    if (manifest.name !== pkg.name) {
      throw new Error(
        `${pkg.sourceManifest} has package name ${manifest.name}; expected ${pkg.name}.`,
      );
    }
    if (manifest.version !== version) {
      throw new Error(
        `${pkg.sourceManifest} has version ${manifest.version}; expected ${version}.`,
      );
    }
  }

  assertReleaseGroup();
  extractChangelogEntry(readFileSync('CHANGELOG.md', 'utf8'), version);
}

function changedFiles(base, head) {
  const args = ['diff', '--name-only'];
  if (base && head) args.push(base, head);
  const unstaged = run('git', args, { capture: true })
    .split('\n')
    .filter(Boolean);

  if (base || head) return filterReleaseChanges([...new Set(unstaged)]).sort();

  const staged = run('git', ['diff', '--cached', '--name-only'], {
    capture: true,
  })
    .split('\n')
    .filter(Boolean);
  return filterReleaseChanges([...new Set([...unstaged, ...staged])]).sort();
}

function assertChangedFiles(
  base,
  head,
  allowSubset = false,
  changelogAlreadyWritten = false,
) {
  const actual = changedFiles(base, head);
  assertFileNames(actual, allowSubset, changelogAlreadyWritten);
}

export function assertFileNames(
  actual,
  allowSubset = false,
  changelogAlreadyWritten = false,
) {
  actual = [...new Set(actual)].sort();
  const unexpected = actual.filter(
    (path) => !releaseTrackedFiles.includes(path),
  );
  if (unexpected.length > 0) {
    throw new Error(
      `Release changes contain unexpected files: ${unexpected.join(', ')}.`,
    );
  }
  if (allowSubset) return;
  // `extract-changelog` refuses to publish a version with no `## <version>`
  // heading, so that entry is written before the release runs and can already
  // be committed. The release then has nothing left to change in CHANGELOG.md,
  // and requiring it among the changed files aborts a release that is correct.
  // The entry is optional, not forbidden: a release that writes it itself stays
  // the normal case.
  const withoutChangelog = (paths) =>
    changelogAlreadyWritten
      ? paths.filter((path) => path !== 'CHANGELOG.md')
      : paths;
  if (
    JSON.stringify(withoutChangelog(actual)) !==
    JSON.stringify(withoutChangelog(releaseTrackedFiles))
  ) {
    throw new Error(
      `Release changes must be exactly ${releaseTrackedFiles.join(', ')}${changelogAlreadyWritten ? ' (CHANGELOG.md optional, its entry is already committed)' : ''}; received ${actual.join(', ') || 'none'}.`,
    );
  }
}

function assertFileList(path) {
  assertFileNames(readFileSync(path, 'utf8').split('\n').filter(Boolean));
}

function packedTarballPaths(tarball) {
  return execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((entry) => entry.replace(/^package\//, ''));
}

export function appendJsExtensions(root) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      appendJsExtensions(path);
      continue;
    }
    if (!entry.name.endsWith('.js') && !entry.name.endsWith('.d.ts')) continue;

    const source = readFileSync(path, 'utf8');
    const updated = source.replace(
      /(from\s+|import\s+|import\s*\(\s*|export\s+from\s+)(['"])(\.\.?\/[^'"]+)\2/g,
      (match, prefix, quote, specifier) => {
        if (specifier.endsWith('.js')) return match;
        const candidate = join(dirname(path), `${specifier}.js`);
        const indexCandidate = join(dirname(path), specifier, 'index.js');
        if (existsSync(candidate)) {
          return `${prefix}${quote}${specifier}.js${quote}`;
        }
        if (existsSync(indexCandidate)) {
          return `${prefix}${quote}${specifier.replace(/\/$/, '')}/index.js${quote}`;
        }
        return match;
      },
    );
    if (updated !== source) writeFileSync(path, updated);
  }
}

// `typeof import('./x')` is a type position, never a runtime import.
const relativeSpecifierPattern =
  /(?<!typeof\s+)(?:from\s+|import\s+|import\s*\(\s*|export\s+from\s+)(['"])(\.\.?\/[^'"]+)\1/g;

/**
 * Lists every relative import of a packed package's runtime files (`.js`) that
 * does not point at an existing file, once extensions are appended. A
 * directory import left as is, or an `X.js` with no file behind it, breaks
 * consumers' bundlers. Declaration files are left out: their specifiers are
 * resolved by TypeScript, not by a bundler. Comments and string or template
 * literals (generators embed code that the package itself never imports) are
 * ignored.
 */
export function unresolvedRelativeImports(root) {
  const unresolved = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(path);
        continue;
      }
      if (!entry.name.endsWith('.js')) continue;
      const source = readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``')
        .replace(
          /(\b(?:from|import)\s*\(?\s*)?("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/g,
          (match, lead) => (lead ? match : '""'),
        );
      for (const match of source.matchAll(relativeSpecifierPattern)) {
        const target = join(dirname(path), match[2]);
        if (!existsSync(target) || statSync(target).isDirectory()) {
          unresolved.push(`${path}: ${match[2]}`);
        }
      }
    }
  };
  walk(root);
  return unresolved;
}

const declarationSpecifierPattern =
  /(?:\bfrom\s+|\bimport\s+|\bimport\s*\(\s*|<reference\s+path\s*=\s*)(['"])([^'"]+)\1/g;

/**
 * Lists every specifier of a packed package's declaration files (`.d.ts`) that
 * only works inside this workspace: one naming a `dist/` folder, an absolute
 * path, or a relative path that leaves the package. Nx compiles a library
 * against the `dist` folders of its dependencies, and TypeScript once wrote
 * `import("../../../../dist/libs/style/src/index")` into `@craft-ts/ui` for the
 * types no import of the file named: they resolve here and nowhere else.
 */
export function declarationsLeavingPackage(root) {
  const packageRoot = resolve(root);
  const leaving = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(path);
        continue;
      }
      if (!/\.d\.[cm]?ts$/.test(entry.name)) continue;
      // Examples in JSDoc are not imports; triple-slash references are.
      const source = readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/(?!\/\s*<reference).*$/gm, '');
      for (const [, , specifier] of source.matchAll(
        declarationSpecifierPattern,
      )) {
        const outside =
          isAbsolute(specifier) ||
          (/^\.\.?\//.test(specifier) &&
            relative(packageRoot, resolve(dirname(path), specifier)).startsWith(
              '..',
            ));
        if (outside || /(^|\/)dist\//.test(specifier)) {
          leaving.push(`${relative(packageRoot, path)}: ${specifier}`);
        }
      }
    }
  };
  walk(packageRoot);
  return [...new Set(leaving)];
}

export function assertDeclarationsStayInPackage(root, label = root) {
  const leaving = declarationsLeavingPackage(root);
  if (leaving.length > 0) {
    throw new Error(
      `${label} has declarations that point outside the package:\n${leaving
        .slice(0, 20)
        .join(
          '\n',
        )}${leaving.length > 20 ? `\n... ${leaving.length - 20} more` : ''}`,
    );
  }
}

export function assertRelativeImportsResolve(root, label = root) {
  const unresolved = unresolvedRelativeImports(root);
  if (unresolved.length > 0) {
    throw new Error(
      `${label} has relative imports that do not resolve:\n${unresolved
        .slice(0, 20)
        .join(
          '\n',
        )}${unresolved.length > 20 ? `\n... ${unresolved.length - 20} more` : ''}`,
    );
  }
}

function packRelease(version, outputDirectory) {
  assertManifests(version);
  const absoluteOutput = resolve(outputDirectory);
  mkdirSync(absoluteOutput, { recursive: true });
  const artifacts = [];

  for (const pkg of releasePackages) {
    const packRoot = resolve(pkg.distRoot);
    const distManifest = readJson(`${packRoot}/package.json`);
    if (distManifest.name !== pkg.name || distManifest.version !== version) {
      throw new Error(
        `${pkg.distRoot}/package.json must contain ${pkg.name}@${version}.`,
      );
    }
    appendJsExtensions(packRoot);
    assertRelativeImportsResolve(packRoot, pkg.name);
    assertDeclarationsStayInPackage(packRoot, pkg.name);

    const output = run(
      'npm',
      ['pack', packRoot, '--json', '--pack-destination', absoluteOutput],
      { capture: true },
    );
    const [artifact] = JSON.parse(output);
    if (
      !artifact ||
      artifact.name !== pkg.name ||
      artifact.version !== version
    ) {
      throw new Error(`npm pack returned invalid metadata for ${pkg.name}.`);
    }
    const packedPaths = packedTarballPaths(
      `${absoluteOutput}/${artifact.filename}`,
    );
    assertNpmPackExcludesTests(pkg.name, packedPaths);
    assertNpmPackHasDocuments(pkg.name, packedPaths);
    artifacts.push({
      key: pkg.key,
      name: pkg.name,
      project: pkg.project,
      filename: artifact.filename,
      shasum: artifact.shasum,
      integrity: artifact.integrity,
    });
  }

  writeFileSync(
    `${absoluteOutput}/manifest.json`,
    JSON.stringify({ version, artifacts }, null, 2) + '\n',
  );
}

function registryPlan(version, manifestPath) {
  const manifest = readJson(manifestPath);
  if (manifest.version !== version || !Array.isArray(manifest.artifacts)) {
    throw new Error(`Invalid artifact manifest for ${version}.`);
  }

  for (const artifact of manifest.artifacts) {
    const registryShasum = npmViewJson(
      `${artifact.name}@${version}`,
      'dist.shasum',
    );
    if (registryShasum === null) {
      process.stdout.write(`${artifact.key}=publish\n`);
      continue;
    }
    if (registryShasum !== artifact.shasum) {
      throw new Error(
        `${artifact.name}@${version} already exists with shasum ${registryShasum}, but the local artifact is ${artifact.shasum}.`,
      );
    }
    process.stdout.write(`${artifact.key}=skip\n`);
  }
}

function metadata(version) {
  const info = parseReleaseVersion(version);
  for (const [key, value] of Object.entries(info)) {
    if (
      ['major', 'minor', 'patch', 'preid', 'prereleaseNumber'].includes(key)
    ) {
      continue;
    }
    process.stdout.write(`${key}=${value}\n`);
  }
}

function resolveReleaseRequest(version, bump) {
  const publishedVersions = bump ? publishedReleaseVersions() : [];
  metadata(resolveReleaseVersion(version ?? '', bump ?? '', publishedVersions));
}

function main([command, ...args]) {
  switch (command) {
    case 'resolve':
      resolveReleaseRequest(args[0], args[1]);
      break;
    case 'metadata':
      metadata(args[0]);
      break;
    case 'assert-target':
      assertTargetVersion(args[0], args[1] === '--allow-existing');
      break;
    case 'assert-manifests':
      assertManifests(args[0]);
      break;
    case 'assert-group':
      assertReleaseGroup();
      break;
    case 'assert-changes': {
      // Options must not land in `base`/`head`: `changedFiles` then reads a
      // revision range instead of the working copy, and stops looking at the
      // staged files a release puts there.
      const revisions = args.filter((argument) => !argument.startsWith('--'));
      assertChangedFiles(
        revisions[0],
        revisions[1],
        args.includes('--allow-subset'),
        args.includes('--changelog-already-written'),
      );
      break;
    }
    case 'assert-file-list':
      assertFileList(args[0]);
      break;
    case 'pack':
      packRelease(args[0], args[1]);
      break;
    case 'registry-plan':
      registryPlan(args[0], args[1]);
      break;
    case 'extract-changelog':
      writeFileSync(
        args[1],
        extractChangelogEntry(readFileSync('CHANGELOG.md', 'utf8'), args[0]),
      );
      break;
    default:
      throw new Error(
        'Usage: release.mjs <resolve|metadata|assert-target|assert-manifests|assert-group|assert-changes|assert-file-list|pack|registry-plan|extract-changelog> ...',
      );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}
