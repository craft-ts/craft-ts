import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { extractChangelogEntry } from './release.mjs';

import {
  gitSynchronizationError,
  lockfileRefreshArguments,
  npmDistTagArguments,
  npmPublishArguments,
  parseReleaseArgument,
  prereleaseTagsToAlign,
  releaseAffectedTestArguments,
  releasePeerDependencyRange,
  syncBuiltDocumentation,
  syncDemoWorkspace,
  trackedArtifacts,
  untrackGeneratedReleaseFiles,
  releaseEnvironment,
} from './release-local.mjs';
import * as releaseLocal from './release-local.mjs';

const workspaceRootForTests = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
);

function write(path, contents) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

test('accepts automatic bumps and exact versions', () => {
  assert.deepEqual(parseReleaseArgument('patch'), {
    bump: 'patch',
    version: '',
  });
  assert.deepEqual(parseReleaseArgument('minor'), {
    bump: 'minor',
    version: '',
  });
  assert.deepEqual(parseReleaseArgument('1.0.0-rc.0'), {
    bump: '',
    version: '1.0.0-rc.0',
  });
  assert.throws(() => parseReleaseArgument(''), /Missing release argument/);
});

test('publishes fixed-group packages directly from their dist directories', () => {
  assert.deepEqual(npmPublishArguments('dist/libs/core', 'beta'), [
    'publish',
    'dist/libs/core',
    '--tag',
    'beta',
    '--access',
    'public',
  ]);
  assert.deepEqual(npmPublishArguments('dist/libs/core', 'beta', '123456'), [
    'publish',
    'dist/libs/core',
    '--tag',
    'beta',
    '--access',
    'public',
    '--otp=123456',
  ]);
});

test('runs release tests only for projects affected since the release tag', () => {
  assert.deepEqual(releaseAffectedTestArguments('v0.7.0-beta.11'), [
    'nx',
    'affected',
    '--target=test',
    '--base=v0.7.0-beta.11',
    '--head=HEAD',
    '--exclude=docs',
    '--skipSync',
    '--parallel=1',
  ]);
  assert.throws(
    () => releaseAffectedTestArguments(''),
    /Missing affected base/,
  );
});

test('keeps internal peer dependencies on the release line', () => {
  assert.equal(releasePeerDependencyRange('0.7.0-beta.1'), '^0.7.0-beta.0');
  assert.equal(releasePeerDependencyRange('0.7.0-rc.1'), '^0.7.0-rc.0');
  assert.equal(releasePeerDependencyRange('0.7.0'), '^0.7.0');
});

test('explains how to synchronize a repository with its remote', () => {
  const repository = '/tmp/craft docs';

  assert.equal(
    gitSynchronizationError({
      path: repository,
      branch: 'main',
      label: 'documentation',
      ahead: 1,
      behind: 0,
    }).message,
    [
      'documentation has 1 local commit not pushed to origin/main.',
      'Push it before retrying:',
      "  git -C '/tmp/craft docs' push origin main",
    ].join('\n'),
  );

  assert.equal(
    gitSynchronizationError({
      path: repository,
      branch: 'main',
      label: 'documentation',
      ahead: 0,
      behind: 2,
    }).message,
    [
      'documentation is 2 remote commits behind origin/main.',
      'Update it before retrying:',
      "  git -C '/tmp/craft docs' pull --ff-only origin main",
    ].join('\n'),
  );

  assert.equal(
    gitSynchronizationError({
      path: repository,
      branch: 'main',
      label: 'documentation',
      ahead: 1,
      behind: 2,
    }).message,
    [
      'documentation has diverged from origin/main (1 local commit, 2 remote commits).',
      'Inspect and reconcile both histories before retrying:',
      "  git -C '/tmp/craft docs' log --oneline --left-right HEAD...origin/main",
    ].join('\n'),
  );
});

test('keeps only the tracked release-check artifacts, so one ignored file does not abort the restore', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-release-git-'));

  try {
    write(join(temporaryRoot, '.gitignore'), '*.tsbuildinfo\n');
    write(
      join(temporaryRoot, 'architecture/catalog.ts'),
      'export const a = 1;\n',
    );
    write(join(temporaryRoot, 'tsconfig.tsbuildinfo'), '{}\n');
    execFileSync('git', ['init', '--quiet', temporaryRoot]);
    execFileSync('git', ['-C', temporaryRoot, 'add', '--all']);
    execFileSync('git', [
      '-C',
      temporaryRoot,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--quiet',
      '--message',
      'initial',
    ]);

    const artifacts = ['architecture/catalog.ts', 'tsconfig.tsbuildinfo'];

    // The ignored build-info file is dropped; `git restore` would have failed
    // on it and left the catalogue dirty.
    assert.deepEqual(trackedArtifacts(temporaryRoot, artifacts), [
      'architecture/catalog.ts',
    ]);

    write(
      join(temporaryRoot, 'architecture/catalog.ts'),
      'export const a = 2;\n',
    );
    execFileSync('git', [
      '-C',
      temporaryRoot,
      'restore',
      '--worktree',
      '--',
      ...trackedArtifacts(temporaryRoot, artifacts),
    ]);
    assert.equal(
      readFileSync(join(temporaryRoot, 'architecture/catalog.ts'), 'utf8'),
      'export const a = 1;\n',
    );

    assert.deepEqual(trackedArtifacts(temporaryRoot, []), []);
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('untracks generated release files without deleting their local copies', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-release-git-'));

  try {
    write(join(temporaryRoot, '.gitignore'), 'generated/\n');
    write(join(temporaryRoot, 'generated/cache.json'), '{"local":true}\n');
    execFileSync('git', ['init', '--quiet', temporaryRoot]);
    execFileSync('git', ['-C', temporaryRoot, 'add', '--all', '--force']);
    execFileSync('git', [
      '-C',
      temporaryRoot,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--quiet',
      '--message',
      'initial',
    ]);

    assert.equal(
      untrackGeneratedReleaseFiles(temporaryRoot, ['generated']),
      true,
    );
    assert.equal(existsSync(join(temporaryRoot, 'generated/cache.json')), true);
    assert.match(
      execFileSync('git', ['-C', temporaryRoot, 'status', '--porcelain'], {
        encoding: 'utf8',
      }),
      /D  generated\/cache\.json/,
    );
    assert.equal(
      untrackGeneratedReleaseFiles(temporaryRoot, ['generated']),
      false,
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('untracks nothing when there are no generated paths', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-release-git-'));

  try {
    write(join(temporaryRoot, 'kept.json'), '{}\n');
    execFileSync('git', ['init', '--quiet', temporaryRoot]);
    execFileSync('git', ['-C', temporaryRoot, 'add', '--all']);
    execFileSync('git', [
      '-C',
      temporaryRoot,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--quiet',
      '--message',
      'initial',
    ]);

    assert.equal(untrackGeneratedReleaseFiles(temporaryRoot, []), false);
    assert.equal(
      execFileSync('git', ['-C', temporaryRoot, 'status', '--porcelain'], {
        encoding: 'utf8',
      }),
      '',
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('mirrors the complete demo source and pins CraftTS dependencies', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-demo-sync-'));
  const source = join(temporaryRoot, 'source');
  const target = join(temporaryRoot, 'target');

  try {
    write(
      join(source, 'src/app/examples/new.ts'),
      'export const fresh = true;\n',
    );
    write(
      join(source, 'src/app/app.config.ts'),
      [
        'import {',
        '  provideCorrelationIdTracking,',
        "} from '@craft-ts/core';",
        "import { provideLogForwarding } from './log-forwarder';",
        'export const appConfig = {',
        '  providers: [',
        '    provideLogForwarding(),',
        '    provideCorrelationIdTracking(),',
        '  ],',
        '};',
        '',
      ].join('\n'),
    );
    write(join(source, 'src/app/app.routes.ts'), 'export const routes = [];\n');
    write(join(source, 'public/favicon.ico'), 'new-icon');
    write(join(source, 'index.html'), '<craft-root></craft-root>\n');
    write(join(target, 'libs/ui/src/stale.ts'), 'obsolete\n');
    write(
      join(source, 'oxlint.config.standalone.mts'),
      "export default ['standalone'];\n",
    );
    write(
      join(source, 'craft-lint-rules.mts'),
      "import craftRules from '../../libs/dev-tools/src/oxlint-rules/index.cjs';\n",
    );
    write(
      join(source, 'vite.config.standalone.ts'),
      "export default { plugins: ['craft-style'] };\n",
    );
    write(
      join(source, 'tsconfig.standalone.json'),
      '{"compilerOptions":{"strict":true}}\n',
    );
    write(join(target, 'src/app/examples/old.ts'), 'obsolete\n');
    write(join(target, 'public/old.txt'), 'obsolete\n');
    write(join(target, 'angular.json'), '{"preserved":true}\n');
    write(join(target, 'eslint.config.js'), 'module.exports = [];\n');
    write(join(target, 'eslint.config.standalone.mjs'), 'export default [];\n');
    write(join(target, 'README copy.md'), 'stray\n');
    write(join(target, '.gitignore'), 'dist\n\n# generated files\n');
    write(join(target, 'package-lock.json'), '{}\n');
    write(
      join(target, 'package.json'),
      JSON.stringify({
        name: 'craft-ts-demo',
        engines: { node: '>=20.19.0' },
        dependencies: {
          '@craft-ts/core': '^0.5.0-beta.1',
          '@craft-ts/component': '^0.5.0-beta.1',
          '@craft-ts/dev-tools': '^0.5.0-beta.1',
          '@craft-ts/not-listed': '0.5.0',
          rxjs: '~7.8.0',
        },
        devDependencies: {
          typescript: '6.0.3',
          '@typescript/native': 'npm:typescript@7.1.2',
          eslint: '^9.8.0',
        },
        scripts: { lint: 'eslint . --fix' },
      }),
    );

    syncDemoWorkspace(source, target, '0.6.0');
    syncDemoWorkspace(source, target, '0.6.0');

    // The design system is installed from npm; the copy of its sources an
    // earlier export left is gone.
    assert.equal(existsSync(join(target, 'libs/ui')), false);
    assert.equal(
      readFileSync(join(target, 'index.html'), 'utf8'),
      '<craft-root></craft-root>\n',
    );

    assert.equal(
      readFileSync(join(target, 'src/app/examples/new.ts'), 'utf8'),
      'export const fresh = true;\n',
    );
    assert.equal(existsSync(join(target, 'src/app/examples/old.ts')), false);
    assert.equal(existsSync(join(target, 'public/old.txt')), false);
    assert.equal(
      readFileSync(join(target, 'oxlint.config.mts'), 'utf8'),
      "export default ['standalone'];\n",
    );
    assert.equal(
      readFileSync(join(target, 'craft-lint-rules.mts'), 'utf8'),
      "import craftRules from '@craft-ts/dev-tools/oxlint-rules';\n",
    );
    assert.equal(
      readFileSync(join(target, 'vite.config.ts'), 'utf8'),
      "export default { plugins: ['craft-style'] };\n",
    );
    assert.equal(
      readFileSync(join(target, 'tsconfig.json'), 'utf8'),
      '{"compilerOptions":{"strict":true}}\n',
    );
    assert.match(
      readFileSync(join(target, 'src/app/app.config.ts'), 'utf8'),
      /\/\/ Log forwarding imports disabled for the target demo\./,
    );
    assert.match(
      readFileSync(join(target, 'src/app/app.config.ts'), 'utf8'),
      /\/\/ provideLogForwarding\(\),/,
    );
    assert.match(
      readFileSync(join(target, 'src/app/app.config.ts'), 'utf8'),
      /provideCorrelationIdTracking,/,
    );
    assert.match(
      readFileSync(join(target, 'src/app/app.config.ts'), 'utf8'),
      /provideCorrelationIdTracking\(\),/,
    );
    assert.equal(existsSync(join(target, 'eslint.config.js')), false);
    assert.equal(
      existsSync(join(target, 'eslint.config.standalone.mjs')),
      false,
    );
    assert.equal(existsSync(join(target, 'README copy.md')), false);
    const exported = JSON.parse(
      readFileSync(join(target, 'package.json'), 'utf8'),
    );
    assert.deepEqual(
      exported.engines,
      JSON.parse(
        readFileSync(resolve(workspaceRootForTests, 'package.json'), 'utf8'),
      ).engines,
    );
    assert.equal(exported.scripts.typecheck, 'tsc -p src/app/examples/cart');
    assert.equal(
      readFileSync(join(target, 'angular.json'), 'utf8'),
      '{"preserved":true}\n',
    );
    assert.equal(existsSync(join(target, 'package-lock.json')), false);

    const manifest = JSON.parse(
      readFileSync(join(target, 'package.json'), 'utf8'),
    );
    assert.equal(manifest.dependencies['@craft-ts/core'], '0.6.0');
    assert.equal(manifest.dependencies['@craft-ts/component'], '0.6.0');
    assert.equal(manifest.dependencies['@craft-ts/dev-tools'], '0.6.0');
    assert.equal(manifest.dependencies['@craft-ts/i18n'], '0.6.0');
    assert.equal(manifest.dependencies['@craft-ts/style'], '0.6.0');
    assert.equal(manifest.dependencies['@craft-ts/ui'], '0.6.0');
    assert.equal(manifest.devDependencies['@craft-ts/style-testing'], '0.6.0');
    // One package left on an older line makes `npm install` fail on its peers.
    assert.equal(manifest.dependencies['@craft-ts/not-listed'], '0.6.0');
    assert.equal(manifest.dependencies.rxjs, '~7.8.0');
    // Every package the real demo imports is installed with the export.
    const installed = {
      ...manifest.dependencies,
      ...manifest.devDependencies,
    };
    const demoSources = fileURLToPath(
      new URL('../apps/demo/src', import.meta.url),
    );
    const imported = new Set(
      readdirSync(demoSources, { recursive: true })
        .filter((file) => /\.tsx?$/.test(file))
        .flatMap((file) =>
          [
            ...readFileSync(join(demoSources, file), 'utf8').matchAll(
              /from '(@craft-ts\/[a-z0-9-]+)/g,
            ),
          ].map(([, name]) => name),
        ),
    );
    assert.ok(imported.size > 0);
    assert.deepEqual(
      [...imported].filter((name) => installed[name] !== '0.6.0'),
      [],
    );
    // Next to `typescript`, the native TS 7 would take over `tsc`, which does
    // not run in StackBlitz.
    assert.equal(manifest.devDependencies.typescript, '6.0.3');
    assert.equal(manifest.devDependencies['@typescript/native'], undefined);
    assert.equal(manifest.devDependencies.eslint, undefined);
    assert.equal(typeof manifest.devDependencies.oxlint, 'string');
    assert.equal(manifest.scripts.lint, 'oxlint . --fix');
    assert.equal(manifest.scripts['lint:check'], 'oxlint .');
    assert.equal(
      readFileSync(join(target, '.gitignore'), 'utf8')
        .split('\n')
        .filter((line) => line === '/package-lock.json').length,
      1,
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('local releases publish the docs-herbier build, not the VitePress one', () => {
  const releaseLocal = readFileSync(
    new URL('./release-local.mjs', import.meta.url),
    'utf8',
  );

  assert.match(releaseLocal, /\['nx', 'build', 'docs-herbier'\]/);
  assert.match(releaseLocal, /'dist\/apps\/docs-herbier'/);
  assert.doesNotMatch(releaseLocal, /\['nx', 'build', 'docs'\]/);
  assert.doesNotMatch(releaseLocal, /\.vitepress\/dist/);
});

test('does not publish the bundler manifest the documentation build leaves behind', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-docs-sync-'));
  const build = join(temporaryRoot, 'build');
  const target = join(temporaryRoot, 'target');

  try {
    write(join(build, 'index.html'), '<h1>new</h1>\n');
    write(join(build, 'guide.md'), '# Guide\n');
    write(join(build, '.nojekyll'), '');
    write(join(build, 'static/client.js'), 'client\n');
    write(join(build, '.vite/manifest.json'), '{}\n');
    write(join(target, '.git/HEAD'), 'ref: refs/heads/main\n');

    syncBuiltDocumentation(build, target);

    assert.equal(existsSync(join(target, 'index.html')), true);
    assert.equal(existsSync(join(target, 'guide.md')), true);
    assert.equal(existsSync(join(target, '.nojekyll')), true);
    assert.equal(existsSync(join(target, 'static/client.js')), true);
    assert.equal(existsSync(join(target, '.vite')), false);
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('refuses a documentation build GitHub Pages would hand to Jekyll', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-docs-sync-'));
  const build = join(temporaryRoot, 'build');
  const target = join(temporaryRoot, 'target');

  try {
    write(join(build, 'index.html'), '<h1>new</h1>\n');
    write(join(target, 'index.html'), '<h1>published</h1>\n');

    assert.throws(
      () => syncBuiltDocumentation(build, target),
      /missing \.nojekyll/,
    );
    assert.equal(
      readFileSync(join(target, 'index.html'), 'utf8'),
      '<h1>published</h1>\n',
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('replaces published documentation while preserving repository metadata', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-docs-sync-'));
  const build = join(temporaryRoot, 'build');
  const target = join(temporaryRoot, 'target');

  try {
    write(join(build, 'index.html'), '<h1>new</h1>\n');
    write(join(build, 'assets/app.js'), 'new-app\n');
    write(join(build, '.nojekyll'), '');
    write(join(target, 'old.html'), 'obsolete\n');
    write(join(target, '.git/HEAD'), 'ref: refs/heads/main\n');
    write(join(target, '.github/workflows/pages.yml'), 'name: Pages\n');
    write(join(target, 'CNAME'), 'docs.example.test\n');

    syncBuiltDocumentation(build, target);

    assert.equal(existsSync(join(target, 'old.html')), false);
    assert.equal(
      readFileSync(join(target, 'index.html'), 'utf8'),
      '<h1>new</h1>\n',
    );
    assert.equal(
      readFileSync(join(target, '.git/HEAD'), 'utf8'),
      'ref: refs/heads/main\n',
    );
    assert.equal(
      readFileSync(join(target, '.github/workflows/pages.yml'), 'utf8'),
      'name: Pages\n',
    );
    assert.equal(
      readFileSync(join(target, 'CNAME'), 'utf8'),
      'docs.example.test\n',
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test('refreshes only the lockfile, without running scripts or touching node_modules', () => {
  const args = lockfileRefreshArguments();
  assert.equal(args[0], 'install');
  assert.ok(args.includes('--package-lock-only'));
  assert.ok(args.includes('--ignore-scripts'));
});

test('release-local refreshes the npm lockfile before npm ci and restores it on a dry run', () => {
  const source = readFileSync(
    new URL('./release-local.mjs', import.meta.url),
    'utf8',
  );
  assert.ok(
    source.indexOf('refreshLockfile();') <
      source.indexOf("run('npm', ['ci', '--no-audit', '--no-fund'])"),
  );
  assert.equal(source.indexOf("run('pnpm'"), -1);
  assert.ok(
    source.indexOf("run('npm', ['ci', '--no-audit', '--no-fund'])") > 0,
  );
  assert.match(source, /'restore', '--worktree', '--', 'package-lock\.json'/);
});

test('keeps @craft-ts/ui installable: it only imports its peer dependencies', () => {
  // The exported demo installs `@craft-ts/ui` from npm, with the packages it
  // declares as peers. A file that reached for another library of this
  // workspace, or for a path outside `libs/ui/src`, would work here and break
  // there.
  const sourceRoot = join(workspaceRootForTests, 'libs/ui/src');
  const installed = new Set(
    Object.keys(
      JSON.parse(
        readFileSync(
          join(workspaceRootForTests, 'libs/ui/package.json'),
          'utf8',
        ),
      ).peerDependencies,
    ),
  );
  assert.deepEqual([...installed].sort(), [
    '@craft-ts/component',
    '@craft-ts/core',
    '@craft-ts/style',
  ]);
  const files = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (
        entry.name.endsWith('.ts') &&
        !/\.(spec|test)\.ts$/.test(entry.name)
      )
        files.push(path);
    }
  };
  walk(sourceRoot);
  assert.ok(files.length > 20, 'the UI library has sources to export');

  const offenders = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const specifiers = [
      ...text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g),
    ].map((match) => match[1]);
    for (const specifier of specifiers) {
      if (specifier.startsWith('.')) {
        const resolved = resolve(dirname(file), specifier);
        if (!resolved.startsWith(sourceRoot))
          offenders.push(`${file}: ${specifier}`);
      } else if (!installed.has(specifier)) {
        offenders.push(`${file}: ${specifier}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test('a stable release moves the prerelease tags along with latest', () => {
  assert.deepEqual(prereleaseTagsToAlign('latest'), ['beta', 'next']);
  assert.deepEqual(prereleaseTagsToAlign('beta'), []);
  assert.deepEqual(prereleaseTagsToAlign('next'), []);
  assert.deepEqual(npmDistTagArguments('@craft-ts/core', '0.13.0', 'beta'), [
    'dist-tag',
    'add',
    '@craft-ts/core@0.13.0',
    'beta',
  ]);
  assert.deepEqual(
    npmDistTagArguments('@craft-ts/core', '0.13.0', 'beta', '123456'),
    ['dist-tag', 'add', '@craft-ts/core@0.13.0', 'beta', '--otp=123456'],
  );
});

const lockEntry = 'node_modules/@craft-ts/dev-tools';

function lockfile(version) {
  return `${JSON.stringify(
    { packages: { [lockEntry]: { version, integrity: `sha512-${version}` } } },
    null,
    2,
  )}\n`;
}

function gitIn(path, ...args) {
  return execFileSync('git', ['-C', path, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

// A release workspace right after publication: the publish commit is pushed and
// the lockfile still names the previous dev-tools.
function releaseRepository(lockedVersion = '0.17.0') {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'craft-release-lock-'));
  const origin = join(temporaryRoot, 'origin.git');
  const root = join(temporaryRoot, 'work');
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['init', '--quiet', '-b', 'main', root]);
  gitIn(root, 'config', 'user.name', 'Test');
  gitIn(root, 'config', 'user.email', 'test@example.test');
  gitIn(root, 'config', 'commit.gpgsign', 'false');
  gitIn(root, 'config', 'tag.gpgsign', 'false');
  gitIn(root, 'remote', 'add', 'origin', origin);
  write(join(root, 'package-lock.json'), lockfile(lockedVersion));
  write(join(root, 'kept.txt'), 'kept\n');
  gitIn(root, 'add', '--all');
  gitIn(root, 'commit', '--quiet', '-m', 'chore(release): publish 0.18.0');
  gitIn(root, 'push', '--quiet', 'origin', 'main');
  return {
    root,
    origin,
    dispose: () => rmSync(temporaryRoot, { recursive: true, force: true }),
  };
}

// Stands for npm: `resolved` lists what each `npm install` writes in the lock.
function fakeNpm(root, resolved, onCi = () => undefined) {
  const calls = [];
  const pauses = [];
  return {
    calls,
    pauses,
    sleep: (ms) => pauses.push(ms),
    runNpm: (args) => {
      calls.push(args);
      if (args[0] === 'ci') return onCi();
      const next = resolved.length > 1 ? resolved.shift() : resolved[0];
      if (next instanceof Error) throw next;
      writeFileSync(join(root, 'package-lock.json'), lockfile(next));
    },
  };
}

function finish(repository, npm, version = '0.18.0') {
  return releaseLocal.finishRelease({
    root: repository.root,
    version,
    tag: `v${version}`,
    runNpm: npm.runNpm,
    sleep: npm.sleep,
    attempts: 3,
  });
}

const lockMessage = 'chore(release): refresh lockfile for 0.18.0';

function subjects(path, range = 'HEAD') {
  return gitIn(path, 'log', '--format=%s', range).split('\n');
}

function assertTagOnHead(repository) {
  const head = gitIn(repository.root, 'rev-parse', 'HEAD');
  assert.equal(gitIn(repository.origin, 'rev-parse', 'main'), head);
  assert.equal(gitIn(repository.origin, 'rev-parse', 'v0.18.0^{commit}'), head);
}

test('commits the lockfile of the published release and tags that commit', () => {
  const repository = releaseRepository();
  try {
    const npm = fakeNpm(repository.root, ['0.18.0']);
    assert.deepEqual(finish(repository, npm), { alreadyReleased: false });

    assert.deepEqual(subjects(repository.root), [
      lockMessage,
      'chore(release): publish 0.18.0',
    ]);
    assert.equal(
      gitIn(repository.root, 'show', '--name-only', '--format=', 'HEAD'),
      'package-lock.json',
    );
    assertTagOnHead(repository);
    assert.ok(npm.calls[0].includes('--package-lock-only'));
    assert.deepEqual(npm.calls.at(-1), ['ci', '--dry-run', '--ignore-scripts']);
  } finally {
    repository.dispose();
  }
});

test('waits for a registry that lags behind the publication', () => {
  const repository = releaseRepository();
  try {
    const npm = fakeNpm(repository.root, [
      new Error('ETARGET'),
      '0.17.0',
      '0.18.0',
    ]);
    finish(repository, npm);
    assert.equal(npm.pauses.length, 2);
    assert.equal(subjects(repository.root)[0], lockMessage);
    assertTagOnHead(repository);
  } finally {
    repository.dispose();
  }
});

test('stops before the tag when the lockfile cannot be brought up to date', () => {
  const repository = releaseRepository();
  try {
    const npm = fakeNpm(repository.root, ['0.17.0']);
    assert.throws(
      () => finish(repository, npm),
      /already published[\s\S]*npm run release:local -- 0\.18\.0/,
    );
    assert.equal(gitIn(repository.root, 'tag', '--list'), '');
    assert.equal(subjects(repository.root).length, 1);
    // The rerun starts with a clean-tree check.
    assert.equal(gitIn(repository.root, 'status', '--porcelain'), '');
  } finally {
    repository.dispose();
  }
});

test('stops when the lockfile refresh touches another file', () => {
  const repository = releaseRepository();
  try {
    const npm = fakeNpm(repository.root, ['0.18.0'], () =>
      writeFileSync(join(repository.root, 'kept.txt'), 'changed\n'),
    );
    assert.throws(() => finish(repository, npm), /kept\.txt/);
    assert.equal(gitIn(repository.root, 'tag', '--list'), '');
    assert.equal(subjects(repository.root).length, 1);
  } finally {
    repository.dispose();
  }
});

test('makes no commit when the lockfile is already up to date', () => {
  const repository = releaseRepository('0.18.0');
  try {
    finish(repository, fakeNpm(repository.root, ['0.18.0']));
    assert.equal(subjects(repository.root).length, 1);
    assertTagOnHead(repository);
  } finally {
    repository.dispose();
  }
});

test('keeps an older prerelease that still satisfies the release range', () => {
  const repository = releaseRepository('0.19.0-beta.0');
  try {
    finish(
      repository,
      fakeNpm(repository.root, ['0.19.0-beta.0']),
      '0.19.0-beta.1',
    );
    assert.equal(subjects(repository.root).length, 1);
  } finally {
    repository.dispose();
  }
});

test('a rerun after the lockfile commit was pushed only adds the tag', () => {
  const repository = releaseRepository('0.18.0');
  try {
    gitIn(
      repository.root,
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      lockMessage,
    );
    gitIn(repository.root, 'push', '--quiet', 'origin', 'main');
    finish(repository, fakeNpm(repository.root, ['0.18.0']));
    assert.equal(subjects(repository.root).length, 2);
    assertTagOnHead(repository);
  } finally {
    repository.dispose();
  }
});

test('a rerun pushes a lockfile commit and a tag that stayed local', () => {
  const repository = releaseRepository();
  try {
    write(join(repository.root, 'package-lock.json'), lockfile('0.18.0'));
    gitIn(repository.root, 'commit', '--quiet', '-am', lockMessage);
    gitIn(repository.root, 'tag', '-a', 'v0.18.0', '-m', 'v0.18.0');

    assert.equal(
      releaseLocal.holdsOnlyLockfileRefresh(repository.root, 'main'),
      true,
    );
    assert.deepEqual(finish(repository, fakeNpm(repository.root, ['0.18.0'])), {
      alreadyReleased: false,
    });
    assert.equal(subjects(repository.root).length, 2);
    assertTagOnHead(repository);

    // Tag on origin: nothing left to release.
    assert.deepEqual(finish(repository, fakeNpm(repository.root, ['0.18.0'])), {
      alreadyReleased: true,
    });
  } finally {
    repository.dispose();
  }
});

test('refuses a local tag that is not on the lockfile commit', () => {
  const repository = releaseRepository();
  try {
    gitIn(repository.root, 'tag', '-a', 'v0.18.0', '-m', 'v0.18.0');
    assert.throws(
      () => finish(repository, fakeNpm(repository.root, ['0.18.0'])),
      /v0\.18\.0 does not point at HEAD/,
    );
    assert.equal(gitIn(repository.origin, 'tag', '--list'), '');
  } finally {
    repository.dispose();
  }
});

test('tolerates no other unpushed commit than a lockfile refresh', () => {
  const repository = releaseRepository();
  const holds = () =>
    releaseLocal.holdsOnlyLockfileRefresh(repository.root, 'main');
  try {
    assert.equal(holds(), false);
    write(join(repository.root, 'kept.txt'), 'changed\n');
    gitIn(repository.root, 'commit', '--quiet', '-am', lockMessage);
    assert.equal(holds(), false);
  } finally {
    repository.dispose();
  }
});

test('a rerun does not commit the refreshed lockfile as a second publish commit', () => {
  const repository = releaseRepository();
  const committed = (prepared = true) =>
    releaseLocal.releaseIsAlreadyCommitted(repository.root, '0.18.0', prepared);
  try {
    write(join(repository.root, 'package-lock.json'), lockfile('0.18.0'));
    assert.equal(committed(), true);
    assert.equal(committed(false), false);
    write(join(repository.root, 'kept.txt'), 'changed\n');
    assert.equal(committed(), false);
  } finally {
    repository.dispose();
  }
});

test('a rerun with a bump finishes the untagged release instead of the next one', () => {
  const repository = releaseRepository();
  const unfinished = (prepared = true) =>
    releaseLocal.unfinishedReleaseVersion(repository.root, '0.18.0', prepared);
  try {
    assert.equal(unfinished(), '0.18.0');
    assert.equal(unfinished(false), '');
    // A tag that stayed local does not finish a release.
    gitIn(repository.root, 'tag', '-a', 'v0.18.0', '-m', 'v0.18.0');
    assert.equal(unfinished(), '0.18.0');
    gitIn(repository.root, 'push', '--quiet', 'origin', 'v0.18.0');
    assert.equal(unfinished(), '');
  } finally {
    repository.dispose();
  }
});

test('a rerun publishes only what the registry does not have yet', () => {
  const published = [];
  releaseLocal.publishPendingPackages(
    { core: 'skip', component: 'publish' },
    [{ key: 'core' }, { key: 'component' }],
    (pkg) => published.push(pkg.key),
  );
  assert.deepEqual(published, ['component']);
});

test('release-local finishes the release after publication, never on a dry run', () => {
  const source = readFileSync(
    new URL('./release-local.mjs', import.meta.url),
    'utf8',
  );
  const main = source.slice(source.indexOf('async function main'));
  const order = [
    'if (dryRun) {',
    'publishPendingPackages(',
    'verifyPublishedArtifacts(',
    'npmDistTagArguments(',
    'finishRelease(',
    "'create',",
  ].map((marker) => main.indexOf(marker));
  assert.ok(order.every((index) => index >= 0));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
});

// Trimmed from `f92978120:CHANGELOG.md`: what `nx release changelog` wrote above
// the hand-written notes.
const changelogAfterNx = `## 0.18.0 (2026-12-24)

### 🚀 Features

- **ai:** ne pas enregistrer les en-têtes HTTP communs
- **component:** ajouter la fonction i

### ⚠️  Breaking Changes

- **router:** libérer les services d'une route quand sa page est quittée
  les services fournis par une route s'arrêtent quand sa page
  quitte l'écran.

### ❤️ Thank You

- Romain

## Unreleased

### 🚀 Features

- **core:** \`loadChildren\` accepte un générateur
- **component:** fonction \`i\` pour l'élément \`<i>\`

### 🩹 Fixes

- **router:** les gardes sont relancées

## 0.17.0 (2026-12-20)

### 🚀 Features

- **component:** slots typés

### ❤️ Thank You

- Romain

## Unreleased

### ⚠️ Breaking changes

- **all packages:** Node.js 24.11+
`;

const merge = (contents, version = '0.18.0') =>
  releaseLocal.mergeUnreleasedNotes(contents, version);

test('merges the hand-written notes into the new version, commit list after them', () => {
  assert.equal(
    merge(changelogAfterNx),
    `## 0.18.0 (2026-12-24)

### 🚀 Features

- **core:** \`loadChildren\` accepte un générateur
- **component:** fonction \`i\` pour l'élément \`<i>\`

### 🩹 Fixes

- **router:** les gardes sont relancées

### Liste des commits

#### 🚀 Features

- **ai:** ne pas enregistrer les en-têtes HTTP communs
- **component:** ajouter la fonction i

#### ⚠️  Breaking Changes

- **router:** libérer les services d'une route quand sa page est quittée
  les services fournis par une route s'arrêtent quand sa page
  quitte l'écran.

### ❤️ Thank You

- Romain

${changelogAfterNx.slice(changelogAfterNx.indexOf('## 0.17.0'))}`,
  );
});

test('neither loses nor duplicates a changelog line', () => {
  const lines = (contents) =>
    contents
      .split('\n')
      .map((line) => line.replace(/^####/, '###'))
      .filter((line) => line && line !== '### Liste des commits')
      .sort();
  const expected = lines(changelogAfterNx);
  // The merged `## Unreleased` heading is the only line that goes.
  expected.splice(expected.indexOf('## Unreleased'), 1);

  assert.deepEqual(lines(merge(changelogAfterNx)), expected);
});

test('merging twice changes nothing more, and leaves the older Unreleased section', () => {
  const once = merge(changelogAfterNx);
  assert.equal(merge(once), once);
  assert.equal(once.match(/^## Unreleased$/gm).length, 1);
});

test('leaves a changelog without notes right after the version untouched', () => {
  const merged = merge(changelogAfterNx);
  assert.equal(merge(merged, '0.18.0'), merged);
  assert.equal(merge(changelogAfterNx, '0.19.0'), changelogAfterNx);
  const noNotes = '## 0.18.0 (2026-12-24)\n\n- one\n';
  assert.equal(merge(noNotes), noNotes);
});

test('puts the hand-written notes in the GitHub release notes', () => {
  const notes = extractChangelogEntry(merge(changelogAfterNx), '0.18.0');
  assert.match(notes, /`loadChildren` accepte un générateur/);
  assert.match(notes, /les gardes sont relancées/);
  assert.match(notes, /### Liste des commits/);
  assert.doesNotMatch(notes, /slots typés|Node\.js 24/);
});

test('merges notes at the end of the file, without commits or authors', () => {
  assert.equal(
    merge('## 0.18.0 (2026-12-24)\n\n## Unreleased\n\n- written\n'),
    '## 0.18.0 (2026-12-24)\n\n- written\n',
  );
});

test('release-local merges the notes right after nx writes the changelog', () => {
  const source = readFileSync(
    new URL('./release-local.mjs', import.meta.url),
    'utf8',
  );
  const main = source.slice(source.indexOf('async function main'));
  const written = main.indexOf("'changelog', release.version]");
  const merged = main.indexOf('mergeUnreleasedChangelog(release.version)');
  assert.ok(written >= 0 && written < merged);
  assert.ok(merged < main.indexOf("'run-many'"));
});

test('release commands never inherit NODE_ENV from the shell', () => {
  const shell = { NODE_ENV: 'development', PATH: '/bin' };

  assert.deepEqual(releaseEnvironment(shell, { CI: 'true' }), {
    PATH: '/bin',
    NX_DAEMON: 'false',
    CI: 'true',
  });
  assert.equal(shell.NODE_ENV, 'development');
});

test('formats the changelog once its notes are merged, before checking the changes', () => {
  const source = readFileSync(
    new URL('./release-local.mjs', import.meta.url),
    'utf8',
  );
  const merged = source.indexOf('mergeUnreleasedChangelog(release.version);');
  const formatted = source.indexOf(
    "run('npx', ['prettier', '--write', 'CHANGELOG.md']);",
  );
  const checked = source.indexOf("'assert-changes',");

  assert.ok(merged > 0 && merged < formatted && formatted < checked);
});

const workspaceFile = (path) =>
  readFileSync(resolve(workspaceRootForTests, path), 'utf8');

test('the demo and the home page show the same example', () => {
  for (const file of ['cart-page.ts', 'cart.routes.ts']) {
    assert.equal(
      workspaceFile(`apps/demo/src/app/examples/cart/${file}`),
      workspaceFile(`apps/docs/tests/snippets/home/${file}`),
      file,
    );
  }
});

test('the online demo link of the home page opens a file the demo exports', () => {
  const [, link] = workspaceFile('apps/docs/index.md').match(
    /link: (https:\/\/stackblitz\.com\/\S+)/,
  );
  const parameters = new URL(link).searchParams;

  assert.ok(
    existsSync(
      resolve(workspaceRootForTests, 'apps/demo', parameters.get('file')),
    ),
    parameters.get('file'),
  );
  assert.ok(
    workspaceFile('apps/demo/src/app/app.routes.ts').includes(
      `path: '${parameters.get('initialpath').slice(1)}',`,
    ),
    parameters.get('initialpath'),
  );
});

test('the demo is pushed before the documentation that links to it', () => {
  const script = workspaceFile('tools/release-local.mjs');
  const push = (repository) =>
    script.indexOf(`git(${repository}, ['push', 'origin', 'main'])`);

  assert.ok(push('demoRepo') > 0);
  assert.ok(push('demoRepo') < push('docsRepo'));
});
