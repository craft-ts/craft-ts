import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  packageEntryPoints,
  workspaceRoot,
  type PackageEntryPoint,
} from './package-entry-points';

/**
 * The API index (`reference/index.md`) is a lookup table: a reader searches a
 * name there and imports it. Two drifts make it lie, and this test closes
 * both:
 *
 * - a name in a « Symbol » column that no published package exports (a typo,
 *   a renamed export, `craftRouterLink` for `CraftRouterLink`);
 * - a public export of a main package that the index never mentions. Those
 *   are frozen in `reference/undocumented-exports.json`: a new export must be
 *   documented or added there on purpose, and a newly documented one leaves
 *   it. `UPDATE_REFERENCE_BASELINE=1` rewrites the file.
 *
 * "Exported" means what the TypeScript checker sees through the entry points
 * of the `exports` field of every published manifest, subpaths included
 * (`@craft-ts/core/server`), `export *` chains resolved.
 */

const referencePath = 'apps/docs/reference/index.md';
const baselinePath = 'apps/docs/reference/undocumented-exports.json';

/** The packages whose whole public surface the index is expected to cover. */
const COVERED_PACKAGES = [
  '@craft-ts/core',
  '@craft-ts/component',
  '@craft-ts/ai',
  '@craft-ts/style',
  '@craft-ts/i18n',
  '@craft-ts/stream',
  '@craft-ts/effect',
];

/**
 * Heads that stand for a value the application declares, not for an export:
 * `X.OmitInputs` is the member of any service `craftService` returns.
 */
const PLACEHOLDER_HEADS = new Set(['X']);

/** `ɵ` marks an export public for the framework's own packages only. */
const isInternalName = (name: string) => name.startsWith('ɵ');

type ReferenceSymbol = {
  readonly line: number;
  /** `pendingNode` for `pendingNode({ ssr })`. */
  readonly name: string;
  /** `setLang` for `BrowserDocument.setLang`. */
  readonly member?: string;
  /** A package named in parentheses in the row: `(`@craft-ts/core`)`. */
  readonly packages: readonly string[];
};

const IDENTIFIER = /^[A-Za-z_$ɵ][\w$]*$/;
const CODE_SPAN = /`([^`]+)`/g;
const PACKAGE_MENTION = /\(`(@craft-ts\/[\w/-]+)`\)/g;

const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

/**
 * Every code span of a « Symbol » column. A member access (`.pipe(...)`,
 * `.withParent`) is a method of a value, not an export, and a command
 * (`npx craft-ts check`) is not a symbol; anything else must be a name.
 */
const referenceSymbols = (markdown: string): ReferenceSymbol[] => {
  const symbols: ReferenceSymbol[] = [];
  let inSymbolTable = false;

  markdown.split('\n').forEach((text, index) => {
    if (!text.trim().startsWith('|')) {
      inSymbolTable = false;
      return;
    }
    const cells = tableCells(text);
    const first = cells[0] ?? '';
    if (/^Symbol\b/.test(first)) {
      inSymbolTable = true;
      return;
    }
    if (!inSymbolTable || /^[-: ]+$/.test(first)) return;

    const packages = [...text.matchAll(PACKAGE_MENTION)].map(
      ([, specifier]) => specifier ?? '',
    );
    const symbolCell = first.replace(PACKAGE_MENTION, '');
    for (const [, span = ''] of symbolCell.matchAll(CODE_SPAN)) {
      if (span.startsWith('.') || /^npx\s/.test(span)) continue;
      const path = span.replace(/\(.*\)$/s, '');
      const [name = '', member, ...rest] = path.split('.');
      if (
        !IDENTIFIER.test(name) ||
        (member !== undefined && !IDENTIFIER.test(member)) ||
        rest.length > 0
      ) {
        throw new Error(
          `${referencePath}:${index + 1}: cannot read \`${span}\` as a symbol`,
        );
      }
      symbols.push({ line: index + 1, name, member, packages });
    }
  });

  return symbols;
};

const compilerOptions = (): ts.CompilerOptions => {
  const configPath = join(workspaceRoot, 'tsconfig.base.json');
  const { config } = ts.readConfigFile(configPath, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    dirname(configPath),
  );
  return { ...options, noEmit: true, skipLibCheck: true };
};

type EntryExports = {
  readonly entry: PackageEntryPoint;
  readonly symbols: ReadonlyMap<string, ts.Symbol>;
};

const publishedExports = (): {
  readonly checker: ts.TypeChecker;
  readonly entries: readonly EntryExports[];
} => {
  const entries = packageEntryPoints().filter(({ published }) => published);
  const program = ts.createProgram(
    entries.map(({ source }) => source),
    compilerOptions(),
  );
  const checker = program.getTypeChecker();

  return {
    checker,
    entries: entries.map((entry) => {
      const sourceFile = program.getSourceFile(entry.source);
      const moduleSymbol =
        sourceFile && checker.getSymbolAtLocation(sourceFile);
      if (!moduleSymbol) {
        throw new Error(`${entry.specifier}: ${entry.source} is not a module`);
      }
      return {
        entry,
        symbols: new Map(
          checker
            .getExportsOfModule(moduleSymbol)
            .map((symbol) => [symbol.getName(), symbol]),
        ),
      };
    }),
  };
};

const { checker, entries } = publishedExports();

const resolveAlias = (symbol: ts.Symbol) =>
  symbol.flags & ts.SymbolFlags.Alias
    ? checker.getAliasedSymbol(symbol)
    : symbol;

/**
 * A static member or namespace export, a property of the value, or — for a
 * type such as `I18nRuntime` — a property of the type.
 */
const hasMember = (exported: ts.Symbol, member: string) => {
  const symbol = resolveAlias(exported);
  if (symbol.exports?.has(ts.escapeLeadingUnderscores(member))) return true;
  if (
    symbol.flags & ts.SymbolFlags.Value &&
    checker.getTypeOfSymbol(symbol).getProperty(member) !== undefined
  ) {
    return true;
  }
  return (
    (symbol.flags & ts.SymbolFlags.Type) !== 0 &&
    checker.getDeclaredTypeOfSymbol(symbol).getProperty(member) !== undefined
  );
};

/** A mention names the import specifier: `@craft-ts/core` is not `/server`. */
const inPackage = (specifier: string, mentions: readonly string[]) =>
  mentions.length === 0 || mentions.includes(specifier);

const allExportNames = [
  ...new Set(entries.flatMap(({ symbols }) => [...symbols.keys()])),
];

const referenceProblem = (symbol: ReferenceSymbol): string | null => {
  if (PLACEHOLDER_HEADS.has(symbol.name)) return null;
  const at = `${referencePath}:${symbol.line}: \`${symbol.name}\``;
  const candidates = entries.filter(({ entry }) =>
    inPackage(entry.specifier, symbol.packages),
  );
  if (symbol.packages.length > 0 && candidates.length === 0) {
    return `${at}: no published entry point for ${symbol.packages.join(', ')}`;
  }
  const owners = candidates.filter(({ symbols }) => symbols.has(symbol.name));
  if (owners.length === 0) {
    const sameName = allExportNames.find(
      (name) => name.toLowerCase() === symbol.name.toLowerCase(),
    );
    const where =
      symbol.packages.length > 0
        ? symbol.packages.join(', ')
        : 'any published package';
    return `${at} is not exported by ${where}${sameName ? ` (did you mean \`${sameName}\`?)` : ''}`;
  }
  const { member } = symbol;
  if (
    member !== undefined &&
    !owners.some(({ symbols }) => {
      const exported = symbols.get(symbol.name);
      return exported !== undefined && hasMember(exported, member);
    })
  ) {
    return `${at} has no member \`${member}\``;
  }
  return null;
};

const documentedNames = (symbols: readonly ReferenceSymbol[]) =>
  new Set(symbols.map(({ name }) => name));

/**
 * Covered-package exports absent from the index, by import specifier. A
 * subpath re-exporting a name of its package root (`@craft-ts/component/testing`
 * re-exports `@craft-ts/component`) lists it under the root only.
 */
const undocumentedExports = (
  documented: ReadonlySet<string>,
): Record<string, string[]> => {
  const covered = entries
    .filter(({ entry }) => COVERED_PACKAGES.includes(entry.packageName))
    .sort((left, right) =>
      left.entry.specifier.localeCompare(right.entry.specifier),
    );
  const rootNames = (packageName: string) =>
    covered.find(({ entry }) => entry.specifier === packageName)?.symbols;

  return Object.fromEntries(
    covered
      .map(({ entry, symbols }): [string, string[]] => {
        const root =
          entry.specifier === entry.packageName
            ? undefined
            : rootNames(entry.packageName);
        return [
          entry.specifier,
          [...symbols.keys()]
            .filter(
              (name) =>
                !documented.has(name) &&
                !isInternalName(name) &&
                !root?.has(name),
            )
            .sort(),
        ];
      })
      .filter(([, names]) => names.length > 0),
  );
};

describe('API reference', () => {
  const symbols = referenceSymbols(
    readFileSync(join(workspaceRoot, referencePath), 'utf8'),
  );

  it('reads the « Symbol » columns', () => {
    expect(symbols.length).toBeGreaterThan(100);
    expect(symbols).toContainEqual(
      expect.objectContaining({ name: 'pendingNode', member: undefined }),
    );
    expect(symbols).toContainEqual(
      expect.objectContaining({
        name: 'createServerFunctionClient',
        packages: ['@craft-ts/core'],
      }),
    );
  });

  it('says what is wrong with an entry', () => {
    const entry = (name: string, member?: string, packages: string[] = []) =>
      referenceProblem({ line: 1, name, member, packages });

    expect(entry('craftRouterLink')).toContain(
      'did you mean `CraftRouterLink`',
    );
    expect(entry('BrowserDocument', 'setLanguage')).toContain(
      'has no member `setLanguage`',
    );
    expect(entry('serverFunction', undefined, ['@craft-ts/core'])).toContain(
      'is not exported by @craft-ts/core',
    );
    expect(entry('I18nRuntime', 'setLocale')).toBeNull();
    expect(entry('serverFunction', undefined, ['@craft-ts/core/server'])).toBe(
      null,
    );
  });

  it('lists only symbols a published package exports', () => {
    expect(
      symbols.map(referenceProblem).filter((problem) => problem !== null),
    ).toEqual([]);
  });

  it('leaves out only the exports frozen in the baseline', async () => {
    const undocumented = undocumentedExports(documentedNames(symbols));
    const baselineFile = join(workspaceRoot, baselinePath);

    if (process.env['UPDATE_REFERENCE_BASELINE'] === '1') {
      const prettier = await import('prettier');
      writeFileSync(
        baselineFile,
        await prettier.format(JSON.stringify(undocumented), {
          ...(await prettier.resolveConfig(baselineFile)),
          filepath: baselineFile,
        }),
      );
    }

    const baseline = JSON.parse(readFileSync(baselineFile, 'utf8')) as Record<
      string,
      string[]
    >;
    // On failure: document the new export in reference/index.md, or rerun
    // with UPDATE_REFERENCE_BASELINE=1 to accept the change.
    expect(undocumented).toEqual(baseline);
  });
});
