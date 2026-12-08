import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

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

/** Whether a declaration survives compilation, i.e. loads its module. */
export function loadsAtRunTime(node) {
  if (ts.isExportDeclaration(node)) {
    if (node.isTypeOnly) return false;
    const clause = node.exportClause;
    return !(
      clause &&
      ts.isNamedExports(clause) &&
      clause.elements.length > 0 &&
      clause.elements.every((element) => element.isTypeOnly)
    );
  }
  const clause = node.importClause;
  if (!clause) return true;
  if (clause.isTypeOnly) return false;
  const bindings = clause.namedBindings;
  return !(
    !clause.name &&
    bindings &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

/** Every module specifier of one source text, flagged run time or type only. */
export function specifiersOfSource(fileName, text) {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    false,
  );
  const found = [];
  for (const statement of source.statements) {
    if (
      (ts.isImportDeclaration(statement) ||
        ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      found.push({
        text: statement.moduleSpecifier.text,
        runtime: loadsAtRunTime(statement),
      });
    }
  }
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      found.push({ text: node.arguments[0].text, runtime: true });
    }
    // `import('pkg').Type` in a type position.
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      found.push({ text: node.argument.literal.text, runtime: false });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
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
