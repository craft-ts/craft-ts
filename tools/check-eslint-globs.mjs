#!/usr/bin/env node
// A glob in a project's flat config can be silently inactive.
//
// `eslint .` run in a project resolves `files` and `ignores` from the directory
// of its eslint.config.mjs. The `@nx/eslint:lint` executor behind `nx lint`
// passes that config explicitly from the workspace root, and ESLint then
// resolves the same patterns from the root: `src/**/*.ts` matches nothing there,
// and the block stops applying without a word. A pattern must therefore start
// with `**/` and name nothing above its own project.
//
// This fails when (1) a file gets a different config from the two base paths,
// (2) no `files` pattern of a block matches a file of any project that uses it,
// or (3) a source file of a project is outside what every `lint` target runs on.
// A file that must not be linted belongs in a config's `ignores`, where the
// exclusion can be read.
import { createProjectGraphAsync } from '@nx/devkit';
import { ESLint } from 'eslint';
import { readdirSync } from 'node:fs';
import { dirname, join, matchesGlob, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const skipped = new Set([
  'node_modules',
  'dist',
  'out-tsc',
  'coverage',
  'tmp',
  'test-results',
]);
const walk = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || skipped.has(entry.name)) return [];
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walk(path);
    return /\.([cm]?[jt]sx?|json)$/.test(entry.name)
      ? [relative(root, path)]
      : [];
  });

const all = walk(root);
const configs = all.filter((file) => /(^|\/)eslint\.config\.mjs$/.test(file));
const projects = configs.map(dirname).filter((directory) => directory !== '.');
/** a block's globs -> whether some file of some project using them matches */
const patterns = new Map();
const failures = [];

for (const config of configs) {
  const directory = dirname(config);
  const nested = projects.filter(
    (other) =>
      other !== directory &&
      (directory === '.' || other.startsWith(`${directory}/`)),
  );
  const files = all
    .filter(
      (file) =>
        (directory === '.' || file.startsWith(`${directory}/`)) &&
        !nested.some((other) => file.startsWith(`${other}/`)),
    )
    .map((file) => relative(directory, file));

  const blocks = (await import(pathToFileURL(join(root, config)))).default;
  // Judged per block: a preset may list extensions nobody writes yet.
  for (const block of blocks.filter((candidate) => candidate.files)) {
    const globs = block.files.flat();
    const key = globs.join(', ');
    patterns.set(
      key,
      patterns.get(key) ||
        globs.some((glob) => files.some((file) => matchesGlob(file, glob))),
    );
  }

  if (directory === '.') continue;
  const local = new ESLint({ cwd: join(root, directory) });
  const viaNx = new ESLint({
    cwd: root,
    overrideConfigFile: join(root, config),
  });
  const differences = new Map();
  for (const file of files) {
    const path = join(root, directory, file);
    const [a, b] = await Promise.all(
      [local, viaNx].map(async (eslint) =>
        (await eslint.isPathIgnored(path))
          ? undefined
          : eslint.calculateConfigForFile(path),
      ),
    );
    const keys =
      !a !== !b
        ? ['ignored']
        : [
            ...new Set([
              ...Object.keys(a?.rules ?? {}),
              ...Object.keys(b?.rules ?? {}),
            ]),
          ].filter(
            (rule) =>
              JSON.stringify(a.rules[rule]) !== JSON.stringify(b.rules[rule]),
          );
    for (const key of keys) differences.set(key, file);
  }
  if (differences.size > 0) {
    const [rule, file] = differences.entries().next().value;
    failures.push(
      `${config}: ${differences.size} setting(s) depend on where ESLint runs, e.g. "${rule}" on ${file}`,
    );
  }
}

for (const [pattern, matched] of patterns)
  if (!matched) failures.push(`the block for "${pattern}" matches no file`);

const nodes = Object.values((await createProjectGraphAsync()).nodes)
  .map((node) => node.data)
  .filter((project) => project.root !== '.');
/** what each `lint` target runs on: directories, or globs, from the root */
const scopes = [];
for (const { root: project, targets } of nodes) {
  const lint = targets?.lint;
  if (!lint) continue;
  if (lint.executor === '@nx/eslint:lint') {
    const given = lint.options?.lintFilePatterns ?? ['{projectRoot}'];
    scopes.push(
      ...given.map((pattern) =>
        pattern
          .replace('{projectRoot}', project)
          .replace('{workspaceRoot}/', ''),
      ),
    );
  } else if (lint.options?.command === 'eslint .') {
    scopes.push(lint.options.cwd ?? project);
  } else {
    failures.push(`${project}: cannot tell which files its lint target reads`);
  }
}
const inScope = (file) =>
  scopes.some(
    (scope) => file.startsWith(`${scope}/`) || matchesGlob(file, scope),
  );
const uncovered = all.filter(
  (file) =>
    !file.endsWith('.json') &&
    nodes.some((project) => file.startsWith(`${project.root}/`)) &&
    !inScope(file),
);
failures.push(...uncovered.map((file) => `${file}: no lint target reads it`));

if (failures.length > 0) {
  console.error(
    `${failures.join('\n')}\n\nStart each pattern of a project config with \`**/\`. ` +
      'Let each lint target cover its whole project.',
  );
  process.exit(1);
}
console.log(
  `ESLint globs: ${configs.length} configs, ${patterns.size} file blocks, all active; ` +
    `${nodes.length} projects, every source file in a lint scope.`,
);
