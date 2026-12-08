#!/usr/bin/env node
/**
 * Ceiling on the escape hatches of the type system in the published libraries.
 *
 * For every package of the release group (`releasePackages` in
 * tools/release.mjs), it counts in the shipped sources — specs, tests,
 * fixtures, configuration files and generated files left out:
 *
 * - `any`: every explicit `any` type (an `AnyKeyword` node of the AST, so an
 *   `any` in a string, a comment or an identifier does not count);
 * - `asUnknownAs`: every `value as unknown as T` double assertion;
 * - `tsIgnore` and `tsExpectError`: every `@ts-ignore` / `@ts-expect-error`
 *   directive comment.
 *
 * The counts are compared with tools/unsafe-casts-baseline.json: the check
 * fails as soon as one of them grows. A count that went down is reported so
 * that the baseline can be lowered with `--update`, which rewrites it.
 *
 * Usage:
 *   node tools/check-unsafe-casts.mjs            # compare with the baseline
 *   node tools/check-unsafe-casts.mjs --update   # rewrite the baseline
 *   node tools/check-unsafe-casts.mjs --json     # print the current counts
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const COUNTERS = ['any', 'asUnknownAs', 'tsIgnore', 'tsExpectError'];

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_PATH = join(repoRoot, 'tools/unsafe-casts-baseline.json');

const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'tmp',
  'coverage',
  'e2e',
  'test',
  'tests',
  '__tests__',
  '__fixtures__',
  'fixtures',
  '__snapshots__',
]);
const SOURCE = /\.(?:[cm]?ts|tsx)$/;
const NOT_SHIPPED = [
  /\.(?:spec|test|e2e|test-d|bench)\.[cm]?tsx?$/,
  /\.generated\.[cm]?tsx?$/,
  /^(?:vite|vitest|playwright|jest|eslint|tsup)\.config\.[cm]?ts$/,
];
/** A first comment that says the file is produced by a tool. */
const GENERATED_HEADER =
  /^\s*(?:\/\/|\/\*+|\*)\s*<?\s*(?:auto-?generated|generated)\b/im;

/** Whether a source file ships with its package and is written by hand. */
export function isCountedFile(fileName, text) {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  if (!SOURCE.test(base)) return false;
  if (NOT_SHIPPED.some((pattern) => pattern.test(base))) return false;
  const head = text.split('\n', 5).join('\n');
  return !GENERATED_HEADER.test(head);
}

/** A comment TypeScript reads as a suppression directive, or undefined. */
function directiveOf(comment) {
  const match =
    /^\/\/\/?\s*@ts-(ignore|expect-error)(?![\w-])/.exec(comment) ??
    /^\/\*[\s*]*@ts-(ignore|expect-error)(?![\w-])/.exec(comment);
  if (!match) return undefined;
  return match[1] === 'ignore' ? 'tsIgnore' : 'tsExpectError';
}

function skipParentheses(node) {
  let current = node;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  return current;
}

function isAssertion(node) {
  return ts.isAsExpression(node) || ts.isTypeAssertionExpression(node);
}

/** Counts the escape hatches of one source text. */
export function countUnsafeCasts(text, fileName = 'file.ts') {
  const counts = Object.fromEntries(COUNTERS.map((name) => [name, 0]));
  const kind = /\.tsx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const seenComments = new Set();
  // TypeScript honours a directive wherever its comment sits, a comment at
  // the end of a line included: leading and trailing ranges both count.
  const readComments = (position) => {
    for (const range of [
      ...(ts.getTrailingCommentRanges(text, position) ?? []),
      ...(ts.getLeadingCommentRanges(text, position) ?? []),
    ]) {
      if (seenComments.has(range.pos)) continue;
      seenComments.add(range.pos);
      const directive = directiveOf(text.slice(range.pos, range.end));
      if (directive) counts[directive] += 1;
    }
  };

  const visit = (node) => {
    // A JSDoc comment is a comment: `{any}` in it types nothing.
    if (
      node.kind >= ts.SyntaxKind.FirstJSDocNode &&
      node.kind <= ts.SyntaxKind.LastJSDocNode
    ) {
      return;
    }
    if (node.kind === ts.SyntaxKind.AnyKeyword) counts.any += 1;
    if (isAssertion(node)) {
      const inner = skipParentheses(node.expression);
      if (
        isAssertion(inner) &&
        inner.type.kind === ts.SyntaxKind.UnknownKeyword
      ) {
        counts.asUnknownAs += 1;
      }
    }
    const children = node.getChildren(source);
    // Comments live in the trivia before a token: punctuation included.
    if (children.length === 0) readComments(node.pos);
    for (const child of children) visit(child);
  };
  visit(source);
  readComments(source.endOfFileToken.pos);
  return counts;
}

function isNestedProject(directory) {
  return (
    existsSync(join(directory, 'project.json')) ||
    existsSync(join(directory, 'package.json'))
  );
}

/** The counted source files of one package directory, relative to `root`. */
export function packageSourceFiles(root, packageDirectory) {
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue;
        if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
        // Another project nested in the package (an example app, an
        // attestation app) is not part of what the package ships.
        if (isNestedProject(path)) continue;
        visit(path);
      } else if (entry.isFile()) {
        files.push(path);
      }
    }
  };
  visit(join(root, packageDirectory));
  return files.map((file) => relative(root, file)).sort();
}

/**
 * Counts every package. `packages` are `releasePackages` entries: their
 * `sourceManifest` locates the package directory.
 */
export function collectUnsafeCasts(root, packages) {
  const report = {};
  for (const { name, sourceManifest } of packages) {
    const totals = Object.fromEntries(COUNTERS.map((counter) => [counter, 0]));
    const files = {};
    for (const file of packageSourceFiles(root, dirname(sourceManifest))) {
      const text = readFileSync(join(root, file), 'utf8');
      if (!isCountedFile(file, text)) continue;
      const counts = countUnsafeCasts(text, file);
      if (COUNTERS.every((counter) => counts[counter] === 0)) continue;
      files[file] = counts;
      for (const counter of COUNTERS) totals[counter] += counts[counter];
    }
    report[name] = { totals, files };
  }
  return report;
}

/** The baseline shape: the totals of each package, keys sorted. */
export function toBaseline(report) {
  return Object.fromEntries(
    Object.keys(report)
      .sort()
      .map((name) => [name, report[name].totals]),
  );
}

/**
 * Compares the current totals with the baseline.
 * `increases` fail the check; `decreases` only invite an `--update`.
 */
export function compareWithBaseline(baseline, current) {
  const increases = [];
  const decreases = [];
  for (const [name, totals] of Object.entries(current)) {
    const allowed = baseline[name];
    for (const counter of COUNTERS) {
      const before = allowed?.[counter] ?? 0;
      const now = totals[counter] ?? 0;
      if (now > before) increases.push({ name, counter, before, now });
      if (now < before) decreases.push({ name, counter, before, now });
    }
  }
  return { increases, decreases };
}

function topFiles(report, name, counter, limit = 10) {
  return Object.entries(report[name].files)
    .filter(([, counts]) => counts[counter] > 0)
    .sort(([, left], [, right]) => right[counter] - left[counter])
    .slice(0, limit)
    .map(([file, counts]) => `${counts[counter]}\t${file}`);
}

async function main() {
  const args = process.argv.slice(2);
  const { releasePackages } = await import('./release.mjs');
  const report = collectUnsafeCasts(repoRoot, releasePackages);
  const current = toBaseline(report);

  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  if (args.includes('--update')) {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`Wrote ${relative(repoRoot, BASELINE_PATH)}.`);
    return 0;
  }
  if (!existsSync(BASELINE_PATH)) {
    console.error(
      `No baseline at ${relative(repoRoot, BASELINE_PATH)}: run node tools/check-unsafe-casts.mjs --update.`,
    );
    return 1;
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  const { increases, decreases } = compareWithBaseline(baseline, current);

  for (const { name, counter, before, now } of decreases) {
    console.log(`↓ ${name} ${counter}: ${before} → ${now}`);
  }
  if (decreases.length > 0) {
    console.log(
      'Lower the ceiling: node tools/check-unsafe-casts.mjs --update',
    );
  }
  if (increases.length === 0) {
    const total = Object.values(current).reduce(
      (sum, totals) =>
        sum + COUNTERS.reduce((count, counter) => count + totals[counter], 0),
      0,
    );
    console.log(
      `ok   unsafe casts within the baseline (${total} across ${Object.keys(current).length} packages)`,
    );
    return 0;
  }
  for (const { name, counter, before, now } of increases) {
    console.error(`✗ ${name} ${counter}: ${before} → ${now}`);
    for (const line of topFiles(report, name, counter)) {
      console.error(`    ${line}`);
    }
  }
  console.error(
    'Type the value instead of escaping the type system. If the cast is the right call, justify it in review and run node tools/check-unsafe-casts.mjs --update.',
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main());
}
