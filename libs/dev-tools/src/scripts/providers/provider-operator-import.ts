import { Node, SymbolFlags, SyntaxKind, type SourceFile } from 'ts-morph';

export const CORE_MODULE = '@craft-ts/core';
export const COMPONENT_MODULE = '@craft-ts/component';
export const PROVIDER_OPERATOR = 'withProviders';

const scopeFlags = SymbolFlags.Value | SymbolFlags.Alias;

/** Existing value bindings visible at the rewrite site, canonical first. */
export function providerOperatorExpressionsInScope(
  site: Node,
  coreModules: ReadonlySet<string> = new Set([CORE_MODULE]),
): string[] {
  const candidates: { expression: string; rank: number }[] = [];
  for (const symbol of site.getSymbolsInScope(scopeFlags)) {
    for (const declaration of symbol.getDeclarations()) {
      const name = symbol.getName();
      if (Node.isImportSpecifier(declaration)) {
        const imported = declaration.getImportDeclaration();
        if (
          declaration.getName() !== PROVIDER_OPERATOR ||
          declaration.isTypeOnly() ||
          imported.isTypeOnly()
        ) {
          continue;
        }
        const rank = moduleRank(
          imported.getModuleSpecifierValue(),
          coreModules,
        );
        if (rank !== undefined) {
          candidates.push({
            expression: name,
            rank: rank + (name === PROVIDER_OPERATOR ? 0 : 1),
          });
        }
      } else if (Node.isNamespaceImport(declaration)) {
        const imported = declaration.getFirstAncestorByKindOrThrow(
          SyntaxKind.ImportDeclaration,
        );
        if (imported.isTypeOnly()) continue;
        const rank = moduleRank(
          imported.getModuleSpecifierValue(),
          coreModules,
        );
        if (rank !== undefined) {
          candidates.push({
            expression: `${name}.${PROVIDER_OPERATOR}`,
            rank: rank + 2,
          });
        }
      }
    }
  }
  return candidates
    .sort((a, b) => a.rank - b.rank)
    .map(({ expression }) => expression);
}

function moduleRank(
  module: string,
  coreModules: ReadonlySet<string>,
): number | undefined {
  if (module === CORE_MODULE) return 0;
  if (coreModules.has(module)) return 3;
  if (module === COMPONENT_MODULE) return 6;
  return undefined;
}

/** An unrelated or type-only binding can block a new unaliased import. */
export function hasProviderOperatorNameInScope(site: Node): boolean {
  return site
    .getSymbolsInScope(scopeFlags)
    .some((symbol) => symbol.getName() === PROVIDER_OPERATOR);
}

/** Add the canonical import, optionally keeping an existing local name. */
export function addCoreProviderOperatorImport(
  sourceFile: SourceFile,
  local: string = PROVIDER_OPERATOR,
  typeOnly = false,
): void {
  const core = sourceFile
    .getImportDeclarations()
    .find(
      (declaration) =>
        declaration.getModuleSpecifierValue() === CORE_MODULE &&
        declaration.getImportClause() &&
        !declaration.isTypeOnly() &&
        !declaration.getNamespaceImport(),
    );
  const specifier = {
    name: PROVIDER_OPERATOR,
    ...(local === PROVIDER_OPERATOR ? {} : { alias: local }),
  };
  if (core) {
    core.addNamedImport({ ...specifier, isTypeOnly: typeOnly });
  } else {
    sourceFile.insertImportDeclaration(0, {
      moduleSpecifier: CORE_MODULE,
      isTypeOnly: typeOnly,
      namedImports: [specifier],
    });
  }
}
