import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const sourceRoot = dirname(fileURLToPath(import.meta.url));

const resolveRelative = (from: string, specifier: string) =>
  [`${specifier}.ts`, specifier, join(specifier, 'index.ts')]
    .map((candidate) => resolve(dirname(from), candidate))
    .find((candidate) => candidate.endsWith('.ts') && existsSync(candidate));

/** Whether a declaration survives compilation, i.e. loads its module. */
const loadsAtRunTime = (node: ts.ImportDeclaration | ts.ExportDeclaration) => {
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
};

/** What an entry loads at run time, through its relative imports. */
const runtimeClosureOf = (entry: string) => {
  const packages = new Set<string>();
  const seen = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      false,
    );
    const specifiers: string[] = [];
    for (const statement of source.statements) {
      if (
        (ts.isImportDeclaration(statement) ||
          ts.isExportDeclaration(statement)) &&
        statement.moduleSpecifier &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        loadsAtRunTime(statement)
      ) {
        specifiers.push(statement.moduleSpecifier.text);
      }
    }
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        specifiers.push(node.arguments[0].text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    for (const specifier of specifiers) {
      if (!specifier.startsWith('.')) {
        packages.add(specifier);
        continue;
      }
      const target = resolveRelative(file, specifier);
      if (target) pending.push(target);
    }
  }
  return { packages, files: seen };
};

const runtimePackagesOf = (entry: string) => runtimeClosureOf(entry).packages;

/** The dev tools modules: named `dev-tools*`, or published by `./devtools`. */
const devtoolsModules = () => {
  const entry = join(sourceRoot, 'devtools.ts');
  const published = ts
    .createSourceFile(
      entry,
      readFileSync(entry, 'utf8'),
      ts.ScriptTarget.Latest,
      false,
    )
    .statements.flatMap((statement) =>
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
        ? [resolveRelative(entry, statement.moduleSpecifier.text)]
        : [],
    );
  return (file: string) =>
    file === entry ||
    published.includes(file) ||
    /[\\/]dev-tools[\w-]*\.ts$/.test(file);
};

const effectModules = (packages: Set<string>) =>
  [...packages].filter(
    (name) => name === 'effect' || name.startsWith('effect/'),
  );

describe('@craft-ts/core entry points', () => {
  // `effect` is an optional peer of @craft-ts/core: an application without
  // server functions must be able to import the root entry without it.
  it('the root entry never loads effect at run time', () => {
    expect(
      effectModules(runtimePackagesOf(join(sourceRoot, 'index.ts'))),
    ).toEqual([]);
  });

  it('the server entry is where effect is loaded', () => {
    expect(
      effectModules(runtimePackagesOf(join(sourceRoot, 'server.ts'))),
    ).not.toEqual([]);
  });

  // The dev tools show and replace live state in clear: that is their job, and
  // the consent is the application importing `@craft-ts/core/devtools`. A root
  // entry that loaded them would turn it into a leak.
  it('the root entry never loads a dev tools module at run time', () => {
    const isDevtools = devtoolsModules();
    const root = runtimeClosureOf(join(sourceRoot, 'index.ts'));
    const loadedByDevtools = [
      ...runtimeClosureOf(join(sourceRoot, 'devtools.ts')).files,
    ].filter(isDevtools);

    // The walk and the filter do find them where they are loaded.
    expect(loadedByDevtools).toEqual(
      expect.arrayContaining(
        ['dev-tools.ts', 'dev-tools-function-registry.ts'].map((name) =>
          join(sourceRoot, 'lib', name),
        ),
      ),
    );
    expect([...root.files].filter(isDevtools)).toEqual([]);
    expect(
      [...root.packages].filter((name) => name.startsWith('@craft-ts/core')),
    ).toEqual([]);
  });
});
