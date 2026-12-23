#!/usr/bin/env node
/**
 * Compares what a published library imports with what its `package.json`
 * declares: a missing package, an unused one, or a range that leaves out the
 * version installed here fails.
 *
 * It is `@nx/dependency-checks` without ESLint: Oxlint reads no JSON.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const repoRoot = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);

const CONFIGS = '{projectRoot}/{eslint,oxlint}.config.{js,cjs,mjs,ts,cts,mts}';

/** The checked libraries, and what they may leave undeclared. */
const LIBRARIES = {
  'libs/core': { ignored: ['tslib', 'vitest'], ignoredFiles: [CONFIGS] },
  'libs/component': { ignored: ['tslib', 'vitest'], ignoredFiles: [CONFIGS] },
  'libs/dev-tools': {
    ignored: ['tslib'],
    ignoredFiles: [CONFIGS, '{projectRoot}/vite.config.{js,ts,mjs,mts}'],
  },
  'libs/test-type': { ignored: ['tslib'], ignoredFiles: [CONFIGS] },
};

/**
 * @param manifest the `package.json`
 * @param expected the imported packages, with their installed version
 * @param ignored the packages the check leaves alone
 */
export function dependencyProblems(manifest, expected, ignored = []) {
  const { satisfies } = require('semver');
  const problems = [];
  const sections = [
    manifest.dependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
  ].map((section) => section ?? {});

  for (const name of Object.keys(expected)) {
    if (ignored.includes(name)) continue;
    if (!sections.some((section) => name in section))
      problems.push(`imports "${name}" without declaring it`);
  }
  for (const [name, range] of sections.flatMap(Object.entries)) {
    if (ignored.includes(name)) continue;
    const installed = expected[name];
    if (installed === undefined) {
      problems.push(`declares "${name}" and never imports it`);
      continue;
    }
    const anyVersion = [installed, range].some(
      (version) => version === '*' || /^(file|workspace):/.test(version),
    );
    if (
      !anyVersion &&
      !satisfies(installed, range, { includePrerelease: true })
    ) {
      problems.push(
        `declares "${name}" ${range}, but ${installed} is installed`,
      );
    }
  }
  return problems;
}

async function main() {
  const { createProjectGraphAsync } = require('@nx/devkit');
  const { findNpmDependencies } = require('@nx/js/internal');
  const { readFileMapCache } = require('nx/src/project-graph/nx-deps-cache');

  const graph = await createProjectGraphAsync({ exitOnError: true });
  const { projectFileMap } = readFileMapCache().fileMap;
  const projects = Object.values(graph.nodes);

  let failed = false;
  for (const [root, { ignored, ignoredFiles }] of Object.entries(LIBRARIES)) {
    const project = projects.find(({ data }) => data.root === root);
    if (!project) throw new Error(`No Nx project in ${root}.`);
    const expected = findNpmDependencies(
      repoRoot,
      project,
      graph,
      projectFileMap,
      'build',
      {
        includeTransitiveDependencies: false,
        ignoredFiles,
        useLocalPathsForWorkspaceDependencies: false,
        runtimeHelpers: [],
      },
    );
    const manifest = JSON.parse(
      readFileSync(join(repoRoot, root, 'package.json'), 'utf8'),
    );
    const problems = dependencyProblems(manifest, expected, ignored);
    failed ||= problems.length > 0;
    console.log(
      `${problems.length === 0 ? '✓' : '✗'} ${root}: ${Object.keys(expected).length} imported packages`,
    );
    for (const problem of problems) console.error(`    ${problem}`);
  }
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Nx keeps its daemon's socket open.
  process.exit(await main());
}
