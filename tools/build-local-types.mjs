#!/usr/bin/env node

// Builds the declarations an app type-checks against: the projects its
// tsconfig REFERENCES, and nothing else. The list used to be written a second
// time in each `build-local-types` target, and each time a reference was added
// to the tsconfig (`ui`, `ai`, `stream`, ...) the copy fell behind and
// `typecheck` failed with TS6305 on a clean checkout.
//
//   node tools/build-local-types.mjs apps/demo/tsconfig.app.json [--force]
//   node tools/build-local-types.mjs apps/demo/tsconfig.app.json --print

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The projects `tsconfigPath` references, as `tsc -b` takes them: a path to a
 * tsconfig file, relative to the workspace root. A reference to a directory is
 * resolved to the `tsconfig.json` it holds.
 */
export function referencedProjects(tsconfigPath, root = workspaceRoot) {
  const file = resolve(root, tsconfigPath);
  const { config, error } = ts.readConfigFile(file, ts.sys.readFile);
  if (error) {
    throw new Error(
      `${tsconfigPath}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`,
    );
  }
  const references = config?.references ?? [];
  if (references.length === 0) {
    throw new Error(
      `${tsconfigPath} references no project: there is nothing to build.`,
    );
  }
  return references.map(({ path }) => {
    const target = resolve(dirname(file), path);
    const project =
      existsSync(target) && statSync(target).isDirectory()
        ? resolve(target, 'tsconfig.json')
        : target;
    if (!existsSync(project)) {
      throw new Error(
        `${tsconfigPath}: the reference "${path}" does not exist.`,
      );
    }
    return relative(root, project);
  });
}

function main(argv) {
  const [tsconfig, ...flags] = argv;
  if (!tsconfig || tsconfig.startsWith('--')) {
    console.error(
      'usage: build-local-types.mjs <tsconfig> [--force] [--print]',
    );
    return 2;
  }
  const projects = referencedProjects(tsconfig);
  if (flags.includes('--print')) {
    console.log(projects.join('\n'));
    return 0;
  }
  const result = spawnSync(
    resolve(workspaceRoot, 'node_modules/.bin/tsc'),
    [
      '-b',
      ...projects,
      ...(flags.includes('--force') ? ['--force'] : []),
      '--pretty',
      'false',
    ],
    { cwd: workspaceRoot, stdio: 'inherit' },
  );
  return result.status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main(process.argv.slice(2));
}
