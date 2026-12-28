#!/usr/bin/env node

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { analyzeDependencyGraph } from '../scripts/dependency-graph.js';
import {
  assertArchitecture,
  type ArchitectureCheckTarget,
} from '../scripts/architecture-graph.js';
import {
  architectureWaivers,
  type ArchitectureWaiver,
} from '../scripts/architecture-waivers.js';
import { mergeStyleDump, type StyleDump } from '../scripts/style-graph.js';
import { assertReadableTsrx } from '../scripts/unreadable-tsrx.js';

export type ArchitectureCheckOptions = {
  rootDir: string;
  tsConfigFilePath?: string;
  target: ArchitectureCheckTarget;
  styleDumpPath?: string;
  projectDir?: string;
  /** App-owned files or directories to analyze; omitted means the full TS project. */
  include?: readonly string[];
  /** Runs the content mappers the tsconfig declares. */
  runExternalCode?: boolean;
};

export function parseArchitectureCheckArgs(
  argv: readonly string[],
): ArchitectureCheckOptions {
  const includes: string[] = [];
  const options: ArchitectureCheckOptions = {
    rootDir: process.cwd(),
    target: 'development',
    include: includes,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--root') {
      options.rootDir = argv[++index] ?? options.rootDir;
      continue;
    }
    if (argument === '--project' || argument === '--tsconfig') {
      options.tsConfigFilePath = argv[++index];
      continue;
    }
    if (argument === '--runExternalCode') {
      options.runExternalCode = true;
      continue;
    }
    if (argument === '--style-dump') {
      options.styleDumpPath = argv[++index];
      continue;
    }
    if (argument === '--project-dir') {
      options.projectDir = argv[++index];
      continue;
    }
    if (argument === '--include') {
      const include = argv[++index];
      if (!include || include.startsWith('-')) {
        throw new Error('--include requires a source path.');
      }
      includes.push(include);
      continue;
    }
    if (argument === '--target') {
      const target = argv[++index];
      if (target !== 'development' && target !== 'production') {
        throw new Error('--target must be development or production.');
      }
      options.target = target;
      continue;
    }
    if (argument === '--help' || argument === '-h') {
      console.log(`Usage: craft-architecture-check [options]

Options:
  --root <dir>                 Workspace root. Defaults to cwd.
  --project, --tsconfig <path> TypeScript project configuration.
  --runExternalCode            Run the content mappers the tsconfig declares
                               (.tsrx for instance), which execute project code.
  --target <target>            development or production. Defaults to development.
  --style-dump <path>          The style dump the build wrote (craftStyle({ dumpPath })).
                               Without it, the style rules cannot see what the sheets emit.
  --project-dir <dir>          Where architecture/waivers.ts lives. Defaults to the
                               directory of the TypeScript project.
  --include <path>              Restrict graph collection to this file or directory.
                               Repeat for multiple paths. Each must match a source file.
                               Omit to scan the full TypeScript project.
`);
      process.exit(0);
    }
    throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

export function runArchitectureCheck(options: ArchitectureCheckOptions): void {
  const analyzed = analyzeDependencyGraph({
    rootDir: options.rootDir,
    tsConfigFilePath: options.tsConfigFilePath,
    sourcePaths: options.include,
    ...(options.runExternalCode ? { runExternalCode: true } : {}),
  });
  assertReadableTsrx(analyzed);
  const graph = options.styleDumpPath
    ? mergeStyleDump(
        analyzed,
        JSON.parse(
          readFileSync(resolve(options.rootDir, options.styleDumpPath), 'utf8'),
        ) as StyleDump,
      )
    : analyzed;
  const projectDir = resolve(
    options.rootDir,
    options.projectDir ?? dirname(analyzed.tsConfigFilePath),
  );
  // Read statically, like the attestation does: the check never executes the
  // app's code to learn what it waives.
  const waivers = architectureWaivers(projectDir).map(
    ({ rule, target, reason }) => ({ rule, target, reason }),
  ) as ArchitectureWaiver[];
  assertArchitecture(graph, { target: options.target, waivers });
  console.log(
    `Craft architecture check passed for ${options.target}: ${graph.nodes.length} nodes, ${graph.edges.length} edges.`,
  );
}

const invokedFile = process.argv[1];
// Package managers can invoke the executable through a node_modules/.bin symlink.
if (
  invokedFile &&
  existsSync(invokedFile) &&
  realpathSync(invokedFile) === realpathSync(fileURLToPath(import.meta.url))
) {
  try {
    runArchitectureCheck(parseArchitectureCheckArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
