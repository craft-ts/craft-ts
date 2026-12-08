import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

const sourceRoot = dirname(fileURLToPath(import.meta.url));

type ExportedName = { readonly name: string; readonly declaredIn: string };

/** Every name an entry exports, with the file that declares it. */
const exportsOf = (
  checker: ts.TypeChecker,
  program: ts.Program,
  entry: string,
): ExportedName[] => {
  const file = program.getSourceFile(entry);
  const moduleSymbol = file && checker.getSymbolAtLocation(file);
  if (!moduleSymbol) throw new Error(`Cannot read the exports of ${entry}.`);
  return checker.getExportsOfModule(moduleSymbol).map((symbol) => {
    const target =
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    const declaration = target.declarations?.[0];
    return {
      name: symbol.getName(),
      declaredIn: declaration ? declaration.getSourceFile().fileName : '',
    };
  });
};

describe('@craft-ts/core root entry surface', () => {
  const rootEntry = join(sourceRoot, 'index.ts');
  const testingEntry = join(sourceRoot, 'testing.ts');
  let rootExports: ExportedName[];
  let testingModules: Set<string>;

  beforeAll(() => {
    const program = ts.createProgram([rootEntry, testingEntry], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    });
    const checker = program.getTypeChecker();
    rootExports = exportsOf(checker, program, rootEntry);
    testingModules = new Set(
      exportsOf(checker, program, testingEntry).map(
        ({ declaredIn }) => declaredIn,
      ),
    );
  }, 120_000);

  it('exports the application API', () => {
    expect(rootExports.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['craftService', 'state', 'CraftInjector']),
    );
  });

  // `ɵ` names are the runtime hooks of the other packages: they live on
  // `@craft-ts/core/internal`, never on the entry applications import.
  it('re-exports no ɵ name', () => {
    expect(
      rootExports.filter(({ name }) => name.startsWith('ɵ')).map((e) => e.name),
    ).toEqual([]);
  });

  // The test harness lives on `@craft-ts/core/testing`: an application bundle
  // that imports the root entry must not reach it.
  it('re-exports nothing from a test module', () => {
    expect(testingModules.size).toBeGreaterThan(0);
    expect(
      rootExports
        .filter(({ declaredIn }) => testingModules.has(declaredIn))
        .map(({ name, declaredIn }) => `${name} (${declaredIn})`),
    ).toEqual([]);
  });
});
