import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseSource, walk } from './oxc.mjs';

/**
 * The packages a TypeScript entry point reaches through its relative imports,
 * read from the sources rather than from a bundle so a failing check names the
 * file that holds the offending import.
 *
 * Used by the specs that guarantee an entry point stays free of a package —
 * `@craft-ts/style` and `@craft-ts/style-testing` without the CraftTS renderer.
 */

const resolveRelative = (from, specifier) =>
  [
    `${specifier}.ts`,
    specifier.replace(/\.js$/, '.ts'),
    specifier,
    join(specifier, 'index.ts'),
  ]
    .map((candidate) => resolve(dirname(from), candidate))
    .find((candidate) => candidate.endsWith('.ts') && existsSync(candidate));

/**
 * Whether an import or export declaration survives compilation, i.e. loads its
 * module. `node` is an ESTree `ImportDeclaration`, `ExportNamedDeclaration` or
 * `ExportAllDeclaration`.
 */
export function loadsAtRunTime(node) {
  if (node.type === 'ImportDeclaration') {
    if (node.importKind === 'type') return false;
    // Only named bindings can all be type-only: a default or namespace import
    // is a value, and `import {} from 'x'` is kept for its side effects.
    return !(
      node.specifiers.length > 0 &&
      node.specifiers.every(
        (specifier) =>
          specifier.type === 'ImportSpecifier' &&
          specifier.importKind === 'type',
      )
    );
  }
  if (node.exportKind === 'type') return false;
  return !(
    node.type === 'ExportNamedDeclaration' &&
    node.specifiers.length > 0 &&
    node.specifiers.every((specifier) => specifier.exportKind === 'type')
  );
}

const isStringLiteral = (node) =>
  node?.type === 'Literal' && typeof node.value === 'string';

/** Every module specifier of one source text, flagged run time or type only. */
export function specifiersOfSource(fileName, text) {
  const { program } = parseSource(fileName, text);
  const found = [];
  for (const statement of program.body) {
    if (
      (statement.type === 'ImportDeclaration' ||
        statement.type === 'ExportNamedDeclaration' ||
        statement.type === 'ExportAllDeclaration') &&
      isStringLiteral(statement.source)
    ) {
      found.push({
        text: statement.source.value,
        runtime: loadsAtRunTime(statement),
      });
    }
  }
  walk(program, (node) => {
    // `import('pkg')`.
    if (node.type === 'ImportExpression' && isStringLiteral(node.source)) {
      found.push({ text: node.source.value, runtime: true });
    }
    // `import('pkg').Type` in a type position.
    if (node.type === 'TSImportType' && isStringLiteral(node.source)) {
      found.push({ text: node.source.value, runtime: false });
    }
  });
  return found;
}

/**
 * Bare specifiers reachable from `entry`, each mapped to the first file that
 * imports it. `typesToo` also follows and reports type-only imports: those
 * still have to resolve in the consumer's typecheck.
 */
export function packagesOfEntry(entry, { typesToo = false } = {}) {
  const packages = new Map();
  const seen = new Set();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of specifiersOfSource(
      file,
      readFileSync(file, 'utf8'),
    )) {
      if (!specifier.runtime && !typesToo) continue;
      if (!specifier.text.startsWith('.')) {
        if (!packages.has(specifier.text)) packages.set(specifier.text, file);
        continue;
      }
      const target = resolveRelative(file, specifier.text);
      if (target) pending.push(target);
    }
  }
  return packages;
}

/**
 * Every workspace source file `entry` loads at run time through its relative
 * imports, `entry` included. Bare specifiers stop the walk: a check on one
 * package reads that package's own modules.
 */
export function modulesOfEntry(entry) {
  const seen = new Set();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of specifiersOfSource(
      file,
      readFileSync(file, 'utf8'),
    )) {
      if (!specifier.runtime || !specifier.text.startsWith('.')) continue;
      const target = resolveRelative(file, specifier.text);
      if (target) pending.push(target);
    }
  }
  return seen;
}

/** `@craft-ts/core` and `@craft-ts/component`, and their subpaths. */
export const CRAFT_RENDERER_PACKAGE = /^@craft-ts\/(core|component)(\/|$)/;
