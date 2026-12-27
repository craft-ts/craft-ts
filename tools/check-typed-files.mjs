#!/usr/bin/env node

// Every tracked TypeScript file is read by a type check: a folder no tsconfig
// covers, or a tsconfig nothing runs, lets type errors through unseen.
// A file counts when a run tsconfig includes it or one of its files imports it.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

/**
 * Files left unchecked on purpose, each with its reason. An entry that no
 * longer matches an unchecked file fails the check.
 */
export const UNCHECKED_FILES = [
  {
    files: /^libs\/tsrx\/tools\/hydration\//,
    reason:
      'Bench of the experimental .tsrx prototype, run by hand through measure-hydration.mjs. `provideCraftSsrPolicy` returns `unknown` in core, so a type check fails without a cast.',
  },
  {
    files: /(^|\/)oxlint(\.[a-z]+)?\.config(\.[a-z]+)?\.mts$/,
    reason:
      'Oxlint configs: Oxlint loads them, `nx lint` fails on a broken one.',
  },
  {
    files: /(^|\/)vite(\.[a-z]+)?\.config(\.[a-z]+)?\.m?ts$/,
    reason: 'Vite configs: run by every build or serve of their project.',
  },
  {
    files: /(^|\/)(vitest(\.[a-z]+)?\.config\.m?ts|vitest\.workspace\.ts)$/,
    reason: 'Vitest configs: run by every test of their project.',
  },
  {
    files: /(^|\/)playwright\.config\.ts$/,
    reason: 'Playwright configs: run by the e2e suite they configure.',
  },
  {
    files: /(^|\/)review-attest\.config\.ts$/,
    reason: 'Review configs: loaded and validated by the review-attest CLI.',
  },
  {
    files: /^apps\/demo\/craft-lint-rules\.mts$/,
    reason: 'Lint rule wiring, loaded by Oxlint through the demo config.',
  },
  {
    files: /^apps\/docs\/tests\/snippets\/learn\/[^/]+\/src\//,
    reason:
      'Compiled one program per step by apps/docs/tests/learn-tutorial.spec.ts.',
  },
  {
    files:
      /^apps\/framework-benchmark\/src\/(craft|foldkit|solid)\/main\.tsx?$/,
    reason: 'Benchmark entry points, not type-checked yet: built by Vite only.',
  },
  {
    files: /^apps\/framework-benchmark\/src\/(craft-page|solid\/page)\//,
    reason:
      'Benchmark pages: their tsconfig.page*.json are run by no target yet.',
  },
  {
    files:
      /^libs\/review-attestation\/attestation-app\/src\/bypasses-view\.service\.ts$/,
    reason: 'Orphan file, its imports are missing: to delete or restore.',
  },
  {
    files: /^tools\/packed-app\/fixture\/src\//,
    reason:
      'Compiled against the installed packages by tools/packed-app/check.mjs, in a workflow of its own.',
  },
  {
    files: /^tools\/sessions-check\//,
    reason:
      'Manual session check run by Playwright; tools/ has no TypeScript project.',
  },
  {
    files: /^tools\/vite-text-loader-plugin\.spec\.ts$/,
    reason: 'Spec of a .mjs tool; tools/ has no TypeScript project.',
  },
];

const OWN_FILES = /^tools\/check-typed-files(\.test)?\.mjs$/;

const gitFiles = (root, ...patterns) =>
  execFileSync('git', ['-C', root, 'ls-files', '-z', ...patterns], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => file && !file.startsWith('.references/'));

/** Nx `inputs` only feed the cache; CI runs neither of these targets. */
const NOT_A_CHECK = new Set([
  'inputs',
  'namedInputs',
  'typecheck-architecture',
  'typecheck-manifests',
]);

/** What can name a tsconfig to run. */
function readCallers(root) {
  return gitFiles(
    root,
    '*project.json',
    '*package.json',
    '.github/workflows/*.yml',
    'tools/*.mjs',
  )
    .filter((file) => !OWN_FILES.test(file))
    .map((file) => {
      const text = readFileSync(join(root, file), 'utf8');
      return {
        file,
        text: file.endsWith('.json')
          ? JSON.stringify(JSON.parse(text), (key, value) =>
              NOT_A_CHECK.has(key) ? undefined : value,
            )
          : text,
      };
    });
}

function readConfig(root, config) {
  const path = resolve(root, config);
  const { config: raw, error } = ts.readConfigFile(path, ts.sys.readFile);
  if (error)
    throw new Error(
      `${config}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`,
    );
  return {
    parsed: ts.parseJsonConfigFileContent(
      raw,
      ts.sys,
      dirname(path),
      undefined,
      path,
    ),
    references: (raw.references ?? []).map(({ path: reference }) => {
      const target = resolve(dirname(path), reference);
      return relative(
        root,
        target.endsWith('.json') ? target : join(target, 'tsconfig.json'),
      );
    }),
  };
}

/** The tsconfigs something runs, with those they reference. */
function runConfigs(root) {
  const configs = new Map(
    gitFiles(root, '*tsconfig*.json')
      // Bases are only extended: their own file list is never a program.
      .filter(
        (config) =>
          !/(^|\/)tsconfig\.(base|built-packages)\.json$/.test(config),
      )
      .map((config) => [config, readConfig(root, config)]),
  );
  const callers = readCallers(root);
  const isNamed = (config) =>
    callers.some(
      ({ file, text }) =>
        text.includes(config) ||
        (dirname(file) === dirname(config) && text.includes(basename(config))),
    ) ||
    // A project's own tsconfig.json is what editors and `typecheck` default to.
    (basename(config) === 'tsconfig.json' && dirname(config) !== '.');
  const reach = (seen, config) =>
    seen.has(config) || !configs.has(config)
      ? seen
      : configs.get(config).references.reduce(reach, seen.add(config));
  return [...[...configs.keys()].filter(isNamed).reduce(reach, new Set())].map(
    (config) => configs.get(config),
  );
}

/** Every file those programs read, imports followed. */
function readFiles(root) {
  const host = ts.createCompilerHost({});
  const parse = host.getSourceFile;
  const cache = new Map();
  host.getSourceFile = (file, ...rest) => {
    if (!cache.has(file)) cache.set(file, parse(file, ...rest));
    return cache.get(file);
  };
  return new Set(
    runConfigs(root).flatMap(({ parsed }) =>
      ts
        .createProgram({
          rootNames: parsed.fileNames,
          // Only the file list matters: skip the standard library and globals.
          options: { ...parsed.options, noLib: true, types: [] },
          host,
        })
        .getSourceFiles()
        .map((source) => relative(root, source.fileName)),
    ),
  );
}

/** One message per unchecked file, and per stale or unreasoned exception. */
export function checkTypedFiles(root, exceptions = UNCHECKED_FILES) {
  const read = readFiles(root);
  const unread = gitFiles(root, '*.ts', '*.mts', '*.cts', '*.tsx').filter(
    (file) => !/\.d(\.[a-z]+)?\.[mc]?ts$/.test(file) && !read.has(file),
  );
  return [
    ...unread
      .filter((file) => !exceptions.some(({ files }) => files.test(file)))
      .map(
        (file) =>
          `${file}: no type check reads it. Add it to a tsconfig a target runs, or a reasoned entry in UNCHECKED_FILES (tools/check-typed-files.mjs).`,
      ),
    ...exceptions.flatMap(({ files, reason }) => [
      ...(reason.trim() ? [] : [`${files}: the exception has no reason.`]),
      ...(unread.some((file) => files.test(file))
        ? []
        : [
            `${files}: the exception is stale, it matches no unchecked file. Remove it from tools/check-typed-files.mjs.`,
          ]),
    ]),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = checkTypedFiles(resolve(import.meta.dirname, '..'));
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('Every TypeScript file is read by a type check.');
}
