#!/usr/bin/env node
/**
 * Imports the built entry points of every published library, each in its own
 * Node process, and fails if one throws or does not settle.
 *
 * The packages declare `engines.node >=20.19.0`, but this repository's tooling
 * (Nx, Vite 8, TypeScript 7) needs the Node of `.nvmrc`. CI therefore builds
 * with that Node, then runs this script with the oldest supported ones: what
 * is checked is what a consumer on an older Node actually loads.
 *
 * Usage: node tools/smoke-published-packages.mjs [--list]
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { appendJsExtensions, releasePackages } from './release.mjs';

/** Runtime entry points (`exports` conditions resolved to `default`), by package. */
export function smokeEntries(packages = releasePackages, root = '.') {
  return packages.flatMap((pkg) => {
    if (!pkg.distRoot.startsWith('dist/')) return [];
    const manifestPath = join(root, pkg.distRoot, 'package.json');
    if (!existsSync(manifestPath)) return [];
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    return Object.entries(manifest.exports ?? {})
      .filter(([subpath]) => !subpath.endsWith('package.json'))
      .flatMap(([subpath, target]) => {
        const file = typeof target === 'string' ? target : target?.default;
        if (typeof file !== 'string' || !file.endsWith('.js')) return [];
        return [
          {
            name: `${pkg.name}${subpath === '.' ? '' : subpath.slice(1)}`,
            distRoot: pkg.distRoot,
            file: resolve(root, pkg.distRoot, file),
          },
        ];
      });
  });
}

/**
 * A built package imports its siblings by name (`@craft-ts/core`), as a
 * consumer's install would provide them. `dist/node_modules` links every built
 * package so Node resolves them from `dist/libs/*` the same way.
 */
export function linkBuiltPackages(packages = releasePackages, root = '.') {
  const modules = resolve(root, 'dist/node_modules');
  rmSync(modules, { recursive: true, force: true });
  for (const pkg of packages) {
    if (!pkg.distRoot.startsWith('dist/')) continue;
    const target = resolve(root, pkg.distRoot);
    if (!existsSync(join(target, 'package.json'))) continue;
    const link = join(modules, pkg.name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(target, link, 'dir');
  }
  return modules;
}

function main(args) {
  const entries = smokeEntries();
  if (args.includes('--list')) {
    for (const entry of entries) process.stdout.write(`${entry.name}\n`);
    return;
  }
  if (entries.length === 0) {
    throw new Error(
      'No built package found: run the build of the release projects first.',
    );
  }
  for (const distRoot of new Set(entries.map((entry) => entry.distRoot))) {
    appendJsExtensions(resolve(distRoot));
  }
  linkBuiltPackages();

  const failures = [];
  for (const entry of entries) {
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(pathToFileURL(entry.file).href)});`,
      ],
      { encoding: 'utf8', timeout: 60_000 },
    );
    const ok = result.status === 0 && !result.error;
    process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${entry.name}\n`);
    if (!ok) {
      failures.push(
        `${entry.name}: ${result.error?.message ?? ''}${result.stderr}`.trim(),
      );
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `${failures.length} entry point(s) fail on Node ${process.version}:\n${failures.join('\n\n')}`,
    );
  }
  process.stdout.write(
    `${entries.length} entry points load on Node ${process.version}.\n`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}
