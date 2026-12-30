/**
 * The published packages an application puts in a browser, built, packed and
 * installed the way a user gets them.
 */
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';

import {
  appendJsExtensions,
  assertDeclarationsStayInPackage,
  assertNpmPackExcludesTests,
  assertNpmPackHasDocuments,
  assertRelativeImportsResolve,
  releasePackages,
} from '../release.mjs';
import { run, runOrFail } from './run.mjs';

const keys = [
  'core',
  'component',
  'style',
  'i18n',
  'stream',
  'browser',
  'ui',
  'ai',
];
export const testedPackages = releasePackages.filter(({ key }) =>
  keys.includes(key),
);

/** Tools the consumer needs and that are not under test: linked, not packed. */
const linkedTools = ['vite', '@types/node'];

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/**
 * One link per package, not one for the folder: what the build's tools write in
 * `node_modules` (`.vite-temp`, `.cache`) must stay in the copy.
 */
function linkModules(from, to) {
  mkdirSync(to);
  for (const name of readdirSync(from)) {
    if (name.startsWith('.') && name !== '.bin') continue;
    symlinkSync(realpathSync(join(from, name)), join(to, name));
  }
}

/**
 * Builds in a copy of the workspace: the build executor empties `dist/` before
 * it writes, and the worktree's own output must stay as it is.
 */
export async function buildInCopy(root, copy, env) {
  const { stdout } = await runOrFail(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root },
  );
  for (const file of stdout.split('\0')) {
    if (!file || !existsSync(join(root, file))) continue;
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    cpSync(join(root, file), join(copy, file), { verbatimSymlinks: true });
  }
  linkModules(join(root, 'node_modules'), join(copy, 'node_modules'));
  // An outer Nx run would otherwise point this one back at the worktree.
  const buildEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('NX_')),
  );
  const build = await run(
    process.execPath,
    [
      join(copy, 'node_modules/.bin/nx'),
      'run-many',
      '-t',
      'build',
      `--projects=${testedPackages.map(({ project }) => project).join(',')}`,
      '--skipNxCache',
      '--skipSync',
      '--parallel=2',
      '--outputStyle=static',
    ],
    { cwd: copy, env: { ...buildEnv, NX_DAEMON: 'false' } },
  );
  if (build.code !== 0) {
    throw new Error(`build failed\n${build.stdout}${build.stderr}`);
  }
}

/** Every file an `exports` entry names, so none points at nothing. */
export function exportTargets(exports) {
  return Object.values(exports ?? {}).flatMap((target) =>
    typeof target === 'string' ? [target] : exportTargets(target),
  );
}

async function pack(directory, destination, options) {
  const { stdout } = await runOrFail(
    'npm',
    [
      'pack',
      directory,
      '--json',
      '--ignore-scripts',
      '--pack-destination',
      destination,
    ],
    options,
  );
  const [packed] = JSON.parse(stdout);
  return {
    tarball: join(destination, packed.filename),
    files: packed.files.map(({ path }) => path),
  };
}

/**
 * The third-party packages the manifests ask for, followed through their own
 * dependencies. Optional peers stay out.
 */
export function externalDependencies(manifests, readManifest) {
  const found = new Set();
  const visit = (manifest) => {
    const wanted = Object.keys({
      ...manifest.dependencies,
      ...manifest.peerDependencies,
    }).filter((name) => !manifest.peerDependenciesMeta?.[name]?.optional);
    for (const name of wanted) {
      if (name.startsWith('@craft-ts/') || found.has(name)) continue;
      found.add(name);
      visit(readManifest(name));
    }
  };
  manifests.forEach(visit);
  return [...found].sort();
}

/**
 * Packs the built packages and installs the tarballs in `consumer`. npm runs
 * offline, with an empty cache and no registry: what the manifests ask for and
 * the tarballs do not bring fails instead of being downloaded.
 */
export async function packAndInstall({ root, copy, scratch, consumer, env }) {
  const tarballs = join(scratch, 'tarballs');
  mkdirSync(tarballs);
  mkdirSync(consumer);
  const npmEnv = {
    ...env,
    npm_config_cache: join(scratch, 'npm-cache'),
    npm_config_registry: 'http://127.0.0.1:9/',
    npm_config_offline: 'true',
    npm_config_update_notifier: 'false',
  };
  const options = { cwd: consumer, env: npmEnv };

  const packed = [];
  for (const pkg of testedPackages) {
    const dist = join(copy, pkg.distRoot);
    appendJsExtensions(dist);
    assertRelativeImportsResolve(dist, pkg.name);
    assertDeclarationsStayInPackage(dist, pkg.name);
    const manifest = readJson(join(dist, 'package.json'));
    const missing = exportTargets(manifest.exports).filter(
      (target) => !existsSync(join(dist, target)),
    );
    if (missing.length > 0) {
      throw new Error(
        `${pkg.name} exports files it does not have: ${missing.join(', ')}`,
      );
    }
    const { tarball, files } = await pack(dist, tarballs, options);
    assertNpmPackHasDocuments(pkg.name, files);
    assertNpmPackExcludesTests(pkg.name, files);
    packed.push({ name: pkg.name, manifest, tarball });
  }

  const dependencies = externalDependencies(
    packed.map(({ manifest }) => manifest),
    (name) => readJson(join(root, 'node_modules', name, 'package.json')),
  );
  const externals = [];
  for (const name of dependencies) {
    const { tarball } = await pack(
      join(root, 'node_modules', name),
      tarballs,
      options,
    );
    externals.push(tarball);
  }

  writeFileSync(
    join(consumer, 'package.json'),
    JSON.stringify({ name: 'consumer', private: true, type: 'module' }),
  );
  await runOrFail(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      ...packed.map(({ tarball }) => tarball),
      ...externals,
    ],
    options,
  );

  for (const { name, manifest } of packed) {
    const installed = join(consumer, 'node_modules', name);
    const real =
      !lstatSync(installed).isSymbolicLink() &&
      readJson(join(installed, 'package.json')).version === manifest.version;
    if (!real) throw new Error(`${name} is not the package packed here.`);
  }

  for (const name of linkedTools) {
    const link = join(consumer, 'node_modules', name);
    if (existsSync(link)) continue;
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(realpathSync(join(root, 'node_modules', name)), link);
  }

  return { packages: packed, dependencies };
}
