#!/usr/bin/env node
/**
 * Lints files with the ESLint config of the project that owns them.
 *
 * `npx eslint <path>` run from the repository root reads the root
 * `eslint.config.mjs` and never the project's: it reports rules the project
 * turned off (`no-explicit-any` in libs/component, `no-empty-object-type` in
 * libs/core) and an error where `nx lint` says warning. The verdict that
 * counts is the project's, so this runs ESLint from the project directory,
 * where the config of the project is the one found.
 *
 * Usage:
 *   npm run lint:file -- libs/core/src/lib/craft-router.ts
 *   npm run lint:file -- libs/core/src/lib/a.ts libs/ui/src/b.ts --fix
 *
 * Every argument that starts with `-` is handed to ESLint.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The directory whose `eslint.config.mjs` governs `file`: the nearest ancestor
 * that has one, the repository root when none does. Both are relative to
 * `root`; `hasConfig` says whether a directory has a config.
 */
export function owningDirectory(file, hasConfig) {
  let directory = dirname(file);
  while (directory !== '.' && directory !== '/') {
    if (hasConfig(directory)) return directory;
    directory = dirname(directory);
  }
  return '.';
}

/** Groups the files by owning directory, each path relative to it. */
export function groupByProject(files, hasConfig) {
  const groups = new Map();
  for (const file of files) {
    const directory = owningDirectory(file, hasConfig);
    const inside = directory === '.' ? file : relative(directory, file);
    groups.set(directory, [...(groups.get(directory) ?? []), inside]);
  }
  return groups;
}

function main() {
  const args = process.argv.slice(2);
  const flags = args.filter((arg) => arg.startsWith('-'));
  const files = args
    .filter((arg) => !arg.startsWith('-'))
    .map((arg) => relative(repoRoot, resolve(process.cwd(), arg)));
  if (files.length === 0) {
    console.error(
      'Usage: npm run lint:file -- <path> [<path>…] [eslint flags]',
    );
    return 1;
  }
  const hasConfig = (directory) =>
    existsSync(join(repoRoot, directory, 'eslint.config.mjs'));
  let status = 0;
  for (const [directory, paths] of groupByProject(files, hasConfig)) {
    const run = spawnSync(
      process.execPath,
      [join(repoRoot, 'node_modules/eslint/bin/eslint.js'), ...flags, ...paths],
      { cwd: join(repoRoot, directory), stdio: 'inherit' },
    );
    status = Math.max(status, run.status ?? 1);
  }
  return status;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
