import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  appendJsExtensions,
  assertDeclarationsStayInPackage,
  assertNpmPackExcludesTests,
  declarationsLeavingPackage,
  assertRelativeImportsResolve,
  missingNpmPackDocuments,
  readWorkspaceManifests,
  releaseGroupProblems,
  requiredPublishedFields,
  bumpReleaseVersion,
  compareReleaseVersions,
  extractChangelogEntry,
  filterReleaseChanges,
  parseReleaseVersion,
  releasePackages,
  assertFileNames,
  releaseTrackedFiles,
  resolveReleaseVersion,
  unpublishedNpmPackPaths,
} from './release.mjs';

test('maps supported versions to their release channel', () => {
  assert.deepEqual(parseReleaseVersion('0.5.8-beta.1'), {
    version: '0.5.8-beta.1',
    major: 0,
    minor: 5,
    patch: 8,
    preid: 'beta',
    prereleaseNumber: 1,
    prerelease: true,
    channel: 'beta',
    branch: 'release/v0.5.8-beta.1',
    tag: 'v0.5.8-beta.1',
  });
  assert.equal(parseReleaseVersion('1.0.0-rc.0').channel, 'next');
  assert.equal(parseReleaseVersion('1.0.0').channel, 'latest');
});

test('rejects unsupported or ambiguous versions', () => {
  for (const version of [
    'v1.0.0',
    '1.0',
    '01.0.0',
    '1.0.0-alpha.0',
    '1.0.0-beta',
    '1.0.0+build.1',
  ]) {
    assert.throws(
      () => parseReleaseVersion(version),
      /Invalid release version/,
    );
  }
});

test('compares stable, beta, and rc versions using semver order', () => {
  const versions = [
    '1.0.0',
    '0.5.8-rc.0',
    '0.5.8-beta.10',
    '0.5.8-beta.2',
    '0.5.7',
  ];
  assert.deepEqual(versions.sort(compareReleaseVersions), [
    '0.5.7',
    '0.5.8-beta.2',
    '0.5.8-beta.10',
    '0.5.8-rc.0',
    '1.0.0',
  ]);
});

test('calculates patch, minor, and major versions from the latest release', () => {
  assert.equal(bumpReleaseVersion('0.5.8', 'patch'), '0.5.9');
  assert.equal(bumpReleaseVersion('0.5.8', 'minor'), '0.6.0');
  assert.equal(bumpReleaseVersion('0.5.8', 'major'), '1.0.0');

  assert.equal(bumpReleaseVersion('0.5.8-beta.1', 'patch'), '0.5.8');
  assert.equal(bumpReleaseVersion('0.5.8-beta.1', 'minor'), '0.6.0');
  assert.equal(bumpReleaseVersion('0.5.8-rc.0', 'major'), '1.0.0');
});

test('resolves either an exact version or a bump from npm history', () => {
  assert.equal(resolveReleaseVersion('0.6.0-beta.3', '', []), '0.6.0-beta.3');
  assert.equal(
    resolveReleaseVersion('', 'minor', [
      '0.5.1-beta.0',
      '0.5.7-beta.0',
      'invalid',
    ]),
    '0.6.0',
  );
});

test('rejects ambiguous or unsupported automatic release requests', () => {
  assert.throws(
    () => resolveReleaseVersion('', '', []),
    /Provide exactly one of version or bump/,
  );
  assert.throws(
    () => resolveReleaseVersion('0.6.0', 'minor', ['0.5.8']),
    /Provide exactly one of version or bump/,
  );
  assert.throws(
    () => bumpReleaseVersion('0.5.8', 'prerelease'),
    /Unsupported release bump/,
  );
  assert.throws(
    () => resolveReleaseVersion('', 'minor', ['not-semver']),
    /No supported published versions/,
  );
});

test('extracts exactly one changelog entry', () => {
  const changelog = `# Changelog

## 1.0.0 (2026-07-18)

### Features

- stable

## 1.0.0-rc.0 (2026-07-10)

- candidate
`;

  assert.equal(
    extractChangelogEntry(changelog, '1.0.0'),
    `## 1.0.0 (2026-07-18)

### Features

- stable
`,
  );
  assert.throws(
    () => extractChangelogEntry(changelog, '2.0.0'),
    /does not contain/,
  );
});

test('release PRs are limited to manifests and changelog', () => {
  assert.deepEqual(releaseTrackedFiles, [
    'CHANGELOG.md',
    'apps/log-server/package.json',
    'libs/ai/package.json',
    'libs/attest/package.json',
    'libs/cli/package.json',
    'libs/component/package.json',
    'libs/core/package.json',
    'libs/deploy-alchemy/package.json',
    'libs/deploy/package.json',
    'libs/dev-tools/package.json',
    'libs/effect/package.json',
    'libs/i18n-effect/package.json',
    'libs/i18n/package.json',
    'libs/stream-effect/package.json',
    'libs/stream/package.json',
    'libs/style-testing/package.json',
    'libs/style/package.json',
    'libs/ui/package.json',
    'package-lock.json',
    'packages/function-registry-mcp/package.json',
    'packages/graph-mcp/package.json',
    'packages/log-mcp/package.json',
    'packages/mcp/package.json',
    'packages/session-trace/package.json',
  ]);
});

test('ignores the generated paths it is given during release validation', () => {
  assert.deepEqual(
    filterReleaseChanges(
      ['CHANGELOG.md', 'tmp/generated/file.json', 'libs/core/package.json'],
      ['tmp/generated'],
    ),
    ['CHANGELOG.md', 'libs/core/package.json'],
  );
});

test('accepts a release whose changelog entry is already committed', () => {
  const withoutChangelog = releaseTrackedFiles.filter(
    (path) => path !== 'CHANGELOG.md',
  );

  // Without the flag the release aborts after its preflight, which is what
  // broke the 0.14.0 publication: the entry had to exist beforehand, so the
  // release had nothing left to change in CHANGELOG.md.
  assert.throws(
    () => assertFileNames(withoutChangelog),
    /Release changes must be exactly/,
  );
  assert.doesNotThrow(() => assertFileNames(withoutChangelog, false, true));

  // The full set stays valid: a changelog written by the release itself is
  // still the normal case.
  assert.doesNotThrow(() => assertFileNames(releaseTrackedFiles, false, true));

  // Relaxing the completeness check must not relax the safety check.
  assert.throws(
    () =>
      assertFileNames(
        [...withoutChangelog, 'libs/core/src/index.ts'],
        false,
        true,
      ),
    /unexpected files: libs\/core\/src\/index\.ts/,
  );
});

test('release checks run typechecking, lint, and architecture verification first', () => {
  const packageJson = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );

  assert.match(
    packageJson.scripts['release:check'],
    /npm run release:preflight/,
  );
  for (const target of ['typecheck', 'lint', 'architecture']) {
    assert.match(
      packageJson.scripts['release:preflight'],
      new RegExp(`\\b${target}\\b`),
    );
  }
});

test('release checks execute the documentation test suite', () => {
  const packageJson = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );

  assert.match(packageJson.scripts['release:preflight'], /\bnx test docs\b/);
});

test('release checks test and build the documentation that is published', () => {
  const packageJson = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  const preflight = packageJson.scripts['release:preflight'];

  // The pages, the links between them and the headings they point to (docs-herbier),
  // the Markdown pipeline behind them (docs-ui), the design system both the docs and
  // the exported demo are written with (ui), and the build that writes the site.
  assert.match(preflight, /\bnx test docs-herbier\b/);
  assert.match(preflight, /\bnx test craft-ts-ui\b/);
  assert.match(preflight, /\bnx test craft-ts-docs-ui\b/);
  assert.match(preflight, /\bnx build docs-herbier\b/);
});

test('release preflight locks the static contrast guarantee', () => {
  const packageJson = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );

  assert.match(
    packageJson.scripts['release:preflight'],
    /npm run contrast:test/,
  );
  assert.match(
    packageJson.scripts['contrast:test'],
    /src\/scripts\/contrast\.spec\.ts/,
  );
  assert.match(
    packageJson.scripts['contrast:test'],
    /src\/scripts\/style-contrast\.spec\.ts/,
  );
  assert.match(
    packageJson.scripts['contrast:test'],
    /style-contrast-report\.spec\.ts/,
  );
  assert.match(
    packageJson.scripts['contrast:test'],
    /contrast-rules\.spec\.ts/,
  );
  assert.match(
    packageJson.scripts['contrast:test'],
    /design-system\.contrast\.spec\.ts/,
  );
});

test('release preflight runs the generated starter gate', () => {
  const packageJson = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.match(
    packageJson.scripts['release:preflight'],
    /generated-starters:release/,
  );
  assert.match(
    packageJson.scripts['release:preflight'],
    /CRAFT_RELEASE_SKIP_GENERATED_STARTERS/,
  );
  assert.match(
    packageJson.scripts['generated-starters:release'],
    /test-generated-starters.*--profile=release/,
  );
  assert.match(
    packageJson.scripts['generated-starters:release'],
    /CRAFT_RELEASE_VERSION=\$\{CRAFT_RELEASE_VERSION:-0\.0\.0-release\}/,
  );
  assert.match(
    packageJson.scripts['generated-starters:static'],
    /test-generated-starters.*--profile=static/,
  );
  assert.match(
    packageJson.scripts['generated-starters:full'],
    /test-generated-starters.*--profile=full/,
  );
});

test('local releases run affected unit tests without E2E', () => {
  const releaseLocal = readFileSync(
    new URL('./release-local.mjs', import.meta.url),
    'utf8',
  );

  assert.match(releaseLocal, /runAffectedReleaseTests\(\);/);
  assert.match(releaseLocal, /CRAFT_RELEASE_SKIP_SECURITY_TESTS/);
  assert.match(releaseLocal, /CRAFT_RELEASE_SKIP_GENERATED_STARTERS/);
  assert.match(releaseLocal, /CI: 'true'/);
  assert.match(releaseLocal, /'--target=test'/);
  assert.doesNotMatch(releaseLocal, /'--target=test,e2e'/);
  assert.match(releaseLocal, /'--exclude=docs'/);
  assert.doesNotMatch(
    releaseLocal,
    /run\('npx', \['nx', 'build', 'demo-effect'\]\);/,
  );
});

test('local releases pass the candidate version to generated starters', () => {
  const releaseLocal = readFileSync(
    new URL('./release-local.mjs', import.meta.url),
    'utf8',
  );
  assert.match(releaseLocal, /CRAFT_RELEASE_VERSION/);
});

test('release test targets keep successful tasks in the Nx cache', () => {
  const nxJson = JSON.parse(
    readFileSync(new URL('../nx.json', import.meta.url), 'utf8'),
  );

  assert.equal(nxJson.targetDefaults.test.cache, true);
  assert.deepEqual(nxJson.namedInputs.sharedGlobals, [
    { env: 'CRAFT_RELEASE_SKIP_SECURITY_TESTS' },
  ]);
});

test('releases all public CraftTS packages as one fixed group', () => {
  assert.deepEqual(
    releasePackages.map(({ name }) => name),
    [
      '@craft-ts/core',
      '@craft-ts/component',
      '@craft-ts/ai',
      '@craft-ts/effect',
      '@craft-ts/stream',
      '@craft-ts/stream-effect',
      '@craft-ts/dev-tools',
      '@craft-ts/deploy',
      '@craft-ts/attest',
      '@craft-ts/cli',
      '@craft-ts/deploy-alchemy',
      '@craft-ts/style',
      '@craft-ts/style-testing',
      '@craft-ts/ui',
      '@craft-ts/i18n',
      '@craft-ts/i18n-effect',
      '@craft-ts/mcp',
      '@craft-ts/session-trace',
      '@craft-ts/log-server',
      '@craft-ts/log-mcp',
      '@craft-ts/function-registry-mcp',
      '@craft-ts/graph-mcp',
    ],
  );
});

test('npm packs must not include the internal DevTools tests', () => {
  assert.deepEqual(
    unpublishedNpmPackPaths([
      'package.json',
      'src/index.js',
      'src/scripts/architecture-graph.js',
    ]),
    [],
  );
  assert.deepEqual(
    unpublishedNpmPackPaths([
      'src/index.js',
      'tests/architecture/architecture.spec.ts',
      'tests/architecture/fixtures/app/routes.ts',
      'src/scripts/architecture-graph.spec.js',
    ]),
    [
      'tests/architecture/architecture.spec.ts',
      'tests/architecture/fixtures/app/routes.ts',
      'src/scripts/architecture-graph.spec.js',
    ],
  );
  assert.throws(
    () =>
      assertNpmPackExcludesTests('@craft-ts/dev-tools', [
        'tests/architecture/architecture.spec.ts',
      ]),
    /must not include tests/,
  );

  const manifest = JSON.parse(
    readFileSync(
      new URL('../libs/dev-tools/package.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(manifest.files.includes('!tests/**'), true);
  assert.equal(manifest.files.includes('!src/**/*.spec.ts'), true);
});

test('appends .js to file imports and /index.js to directory imports', () => {
  const root = mkdtempSync(join(tmpdir(), 'append-js-'));
  try {
    mkdirSync(join(root, 'lib', 'kernel'), { recursive: true });
    writeFileSync(join(root, 'lib', 'kernel', 'index.js'), '');
    writeFileSync(join(root, 'lib', 'kernel', 'index.d.ts'), '');
    writeFileSync(join(root, 'lib', 'plain.js'), '');
    writeFileSync(
      join(root, 'index.js'),
      [
        "export * from './lib/kernel';",
        "export * from './lib/plain';",
        "import { x } from './lib/kernel/index';",
        "export * from 'external';",
        '',
      ].join('\n'),
    );
    writeFileSync(join(root, 'index.d.ts'), "export * from './lib/kernel';\n");

    appendJsExtensions(root);

    assert.equal(
      readFileSync(join(root, 'index.js'), 'utf8'),
      [
        "export * from './lib/kernel/index.js';",
        "export * from './lib/plain.js';",
        "import { x } from './lib/kernel/index.js';",
        "export * from 'external';",
        '',
      ].join('\n'),
    );
    assert.equal(
      readFileSync(join(root, 'index.d.ts'), 'utf8'),
      "export * from './lib/kernel/index.js';\n",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('flags runtime imports that point nowhere, ignoring strings and comments', () => {
  const root = mkdtempSync(join(tmpdir(), 'resolve-imports-'));
  try {
    writeFileSync(join(root, 'ok.js'), '');
    writeFileSync(
      join(root, 'good.js'),
      [
        "export * from './ok.js';",
        'const template = "import x from \'./generated\';\\n";',
        "// export * from './commented';",
        "type T = typeof import('./type-only');",
        '',
      ].join('\n'),
    );
    assertRelativeImportsResolve(root);

    writeFileSync(join(root, 'broken.js'), "export * from './kernel.js';\n");
    assert.throws(
      () => assertRelativeImportsResolve(root, '@craft-ts/core'),
      /@craft-ts\/core has relative imports that do not resolve[\s\S]*\.\/kernel\.js/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('flags declarations that point outside the package or at a dist folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'declarations-'));
  try {
    mkdirSync(join(root, 'src/button'), { recursive: true });
    writeFileSync(join(root, 'src/index.d.ts'), '');
    writeFileSync(
      join(root, 'src/button/button.d.ts'),
      [
        "import type { Input } from '@craft-ts/component';",
        "export * from '../index.js';",
        "export declare const a: import('@craft-ts/style').Token;",
        "export declare const b: import('../../../../dist/libs/style/src/index').Token;",
        "export declare const c: import('../../../core/src/index').Service;",
        "/** import type { App } from '../../../app.config'; */",
        "// export * from '../../../commented';",
        '/// <reference path="../../../../global.d.ts" />',
        '',
      ].join('\n'),
    );
    writeFileSync(join(root, 'src/button/button.js'), "import '../../../x';\n");

    assert.deepEqual(declarationsLeavingPackage(root), [
      join('src/button/button.d.ts') +
        ': ../../../../dist/libs/style/src/index',
      join('src/button/button.d.ts') + ': ../../../core/src/index',
      join('src/button/button.d.ts') + ': ../../../../global.d.ts',
    ]);
    assert.throws(
      () => assertDeclarationsStayInPackage(root, '@craft-ts/ui'),
      /@craft-ts\/ui has declarations that point outside the package[\s\S]*dist\/libs\/style/,
    );

    rmSync(join(root, 'src/button/button.d.ts'));
    assertDeclarationsStayInPackage(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('release preflight checks that packed imports resolve', () => {
  const packageJson = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.match(
    packageJson.scripts['release:preflight'],
    /npm run release:check-imports/,
  );
  assert.equal(
    packageJson.scripts['release:check-imports'],
    'node tools/check-package-imports.mjs --build',
  );
});

test('the workspace manifests agree with the fixed release group', () => {
  const root = join(import.meta.dirname, '..');
  assert.deepEqual(
    releaseGroupProblems({
      nxReleaseProjects: JSON.parse(readFileSync(join(root, 'nx.json'), 'utf8'))
        .release.projects,
      manifests: readWorkspaceManifests(root),
    }),
    [],
  );
});

test('flags a published dependency left out of the release group', () => {
  const projects = releasePackages.map(({ project }) => project);
  const manifests = releasePackages.map(({ sourceManifest, name }) => ({
    path: sourceManifest,
    manifest: {
      name,
      version: '0.12.0',
      ...Object.fromEntries(
        requiredPublishedFields.map((field) => [field, 'set']),
      ),
    },
  }));
  manifests[0].manifest.license = undefined;
  const cli = manifests.find(
    ({ manifest }) => manifest.name === '@craft-ts/cli',
  );
  cli.manifest.dependencies = { '@craft-ts/unknown': '^0.8.3' };
  manifests.push(
    {
      path: 'libs/orphan/package.json',
      manifest: { name: '@craft-ts/orphan', version: '0.8.3' },
    },
    {
      path: 'libs/docs-ui/package.json',
      manifest: {
        name: '@craft-ts/docs-ui',
        private: true,
        peerDependencies: {
          '@craft-ts/core': '^0.9.3',
          '@craft-ts/style': '*',
        },
      },
    },
  );

  assert.deepEqual(
    releaseGroupProblems({ nxReleaseProjects: projects.slice(1), manifests }),
    [
      `nx.json release.projects must list the releasePackages projects in the same order: ${projects.join(', ')}.`,
      'libs/core/package.json is published without license.',
      'libs/cli/package.json (dependencies) depends on @craft-ts/unknown, which is not released with it.',
      'libs/orphan/package.json publishes @craft-ts/orphan but is not in releasePackages; add it or mark it private.',
      "libs/docs-ui/package.json (peerDependencies) asks @craft-ts/core@^0.9.3; expected ^0.12.0 or '*'.",
    ],
  );
});

test('a packed package carries its README and licence', () => {
  assert.deepEqual(
    missingNpmPackDocuments(['package.json', 'README.md', 'LICENSE']),
    [],
  );
  assert.deepEqual(missingNpmPackDocuments(['package.json', 'src/index.js']), [
    'README.md',
    'LICENSE',
  ]);
});

/** The `@craft-ts/*` specifiers the TypeScript sources of a folder import. */
function craftSpecifiers(directory) {
  // Static imports and re-exports (single or multi-line), and dynamic imports.
  const pattern =
    /(?:^(?:import|export)\s[^'";]*?|^\}\s*from\s*|\bimport\(\s*)['"](@craft-ts\/[^'"]+)['"]/gm;
  return [
    ...new Set(
      readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter(
          (entry) =>
            entry.isFile() &&
            entry.name.endsWith('.ts') &&
            !/\.(?:spec|test)\.ts$/.test(entry.name),
        )
        .flatMap((entry) =>
          Array.from(
            readFileSync(join(entry.parentPath, entry.name), 'utf8').matchAll(
              pattern,
            ),
            ([, specifier]) => specifier,
          ),
        ),
    ),
  ].sort();
}

const readManifest = (path) => JSON.parse(readFileSync(path, 'utf8'));

test('dev-tools exports every subpath the CLI imports', () => {
  const { exports } = readManifest('libs/dev-tools/package.json');
  const subpaths = craftSpecifiers('libs/cli/src').filter((specifier) =>
    specifier.startsWith('@craft-ts/dev-tools/'),
  );

  assert.ok(subpaths.length > 0);
  assert.deepEqual(
    subpaths.filter(
      (specifier) =>
        !exports[`.${specifier.slice('@craft-ts/dev-tools'.length)}`],
    ),
    [],
  );
});

test('style-testing declares every package its published review app imports', () => {
  const manifest = readManifest('libs/style-testing/package.json');
  const declared = {
    ...manifest.dependencies,
    ...manifest.peerDependencies,
    [manifest.name]: manifest.version,
  };
  const imported = craftSpecifiers(
    'libs/style-testing/attestation-app/src',
  ).map((specifier) => specifier.split('/').slice(0, 2).join('/'));

  assert.ok(imported.includes('@craft-ts/component'));
  assert.deepEqual(
    [...new Set(imported.filter((name) => !declared[name]))],
    [],
  );
});
