import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  Node,
  Project,
  QuoteKind,
  SyntaxKind,
  type CallExpression,
  type ObjectLiteralExpression,
  type SourceFile,
} from 'ts-morph';

export type ProvidersMigrationDiagnostic = {
  code: 'PROVIDERS_MANUAL';
  filePath: string;
  message: string;
  manual: true;
};

export type MigrateProvidersOptions = {
  rootDir?: string;
  tsConfigFilePath?: string;
  files?: readonly string[];
  write?: boolean;
  check?: boolean;
  json?: boolean;
  failOnManual?: boolean;
  log?: (message: string) => void;
};

export type MigrateProvidersResult = {
  changedFiles: string[];
  diagnostics: ProvidersMigrationDiagnostic[];
  remainingLegacyProviders: number;
  exitCode: number;
};

const CORE_MODULE = '@craft-ts/core';
const COMPONENT_MODULE = '@craft-ts/component';
const PRIMITIVES = new Set([
  'state',
  'query',
  'mutation',
  'asyncProcess',
  'craftMethod',
]);

/**
 * Providers are attached with `.pipe(withProviders(() => [...]))`: a primitive
 * (`state`, `query`, `mutation`, `asyncProcess`, `craftMethod`) and the
 * application config used to take a `providers` key. Calls are recognised
 * through their import, so aliases and namespaces are followed and unrelated
 * homonyms are left alone. What cannot be rewritten safely is reported.
 */
export async function runProvidersMigration(
  options: MigrateProvidersOptions = {},
): Promise<MigrateProvidersResult> {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const tsConfigFilePath = options.tsConfigFilePath
    ? resolve(options.tsConfigFilePath)
    : join(rootDir, 'tsconfig.json');
  const project = new Project({
    ...(existsSync(tsConfigFilePath) ? { tsConfigFilePath } : {}),
    manipulationSettings: { quoteKind: QuoteKind.Single },
    skipAddingFilesFromTsConfig: false,
  });
  project.addSourceFilesAtPaths([
    join(rootDir, '**/*.ts'),
    `!${join(rootDir, '**/node_modules/**')}`,
    `!${join(rootDir, '**/dist/**')}`,
    `!${join(rootDir, '**/*.d.ts')}`,
  ]);
  const selected = options.files?.length
    ? new Set(options.files.map((file) => resolve(rootDir, file)))
    : undefined;
  const sourceFiles = project.getSourceFiles().filter((file) => {
    const path = resolve(file.getFilePath());
    return path.startsWith(`${rootDir}/`) && (!selected || selected.has(path));
  });

  const touched = new Set<SourceFile>();
  const diagnostics: ProvidersMigrationDiagnostic[] = [];
  let pending = 0;
  for (const sourceFile of sourceFiles) {
    const file = migrateFile(sourceFile);
    if (file.rewrites > 0) touched.add(sourceFile);
    pending += file.rewrites;
    diagnostics.push(...file.diagnostics);
  }
  if (options.write) await Promise.all([...touched].map((file) => file.save()));

  const remainingLegacyProviders =
    (options.write ? 0 : pending) + diagnostics.length;
  const result: MigrateProvidersResult = {
    changedFiles: [...touched].map((file) => file.getFilePath()),
    diagnostics,
    remainingLegacyProviders,
    exitCode:
      (options.check && remainingLegacyProviders > 0) ||
      (options.failOnManual && diagnostics.length > 0)
        ? 1
        : 0,
  };
  const log = options.log ?? console.log;
  if (options.json) log(JSON.stringify(result, null, 2));
  else {
    log(
      `Providers migration complete: ${result.changedFiles.length} changed file(s), ${diagnostics.length} manual diagnostic(s).`,
    );
  }
  return result;
}

function migrateFile(sourceFile: SourceFile): {
  rewrites: number;
  diagnostics: ProvidersMigrationDiagnostic[];
} {
  const diagnostics: ProvidersMigrationDiagnostic[] = [];
  const manual = (node: Node, message: string): void => {
    diagnostics.push({
      code: 'PROVIDERS_MANUAL',
      filePath: sourceFile.getFilePath(),
      message: `${message} (line ${node.getStartLineNumber()}).`,
      manual: true,
    });
  };

  const calls = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .map((call) => ({ call, target: coreTargetOf(call.getExpression()) }))
    .filter(
      (entry): entry is { call: CallExpression; target: string } =>
        entry.target !== undefined,
    )
    .sort((a, b) => b.call.getStart() - a.call.getStart());

  const rewrites: (() => void)[] = [];
  for (const { call, target } of calls) {
    const plan =
      target === 'craftAppConfig'
        ? planAppConfig(call, manual)
        : planPrimitive(call, target, manual);
    if (plan) rewrites.push(plan);
  }
  if (rewrites.length === 0) return { rewrites: 0, diagnostics };

  if (!ensureWithProvidersImport(sourceFile, manual)) {
    return { rewrites: 0, diagnostics };
  }
  rewrites.forEach((rewrite) => rewrite());
  return { rewrites: rewrites.length, diagnostics };
}

/** The `@craft-ts/core` export a callee names, through its import. */
function coreTargetOf(callee: Node): string | undefined {
  const known = (name: string): boolean =>
    PRIMITIVES.has(name) || name === 'craftAppConfig';
  if (Node.isIdentifier(callee)) {
    const declaration = callee
      .getSymbol()
      ?.getDeclarations()
      .find(Node.isImportSpecifier);
    return declaration &&
      declaration.getImportDeclaration().getModuleSpecifierValue() ===
        CORE_MODULE &&
      known(declaration.getName())
      ? declaration.getName()
      : undefined;
  }
  if (Node.isPropertyAccessExpression(callee)) {
    const namespace = callee.getExpression();
    const declaration = Node.isIdentifier(namespace)
      ? namespace.getSymbol()?.getDeclarations().find(Node.isNamespaceImport)
      : undefined;
    return declaration &&
      declaration
        .getFirstAncestorByKind(SyntaxKind.ImportDeclaration)
        ?.getModuleSpecifierValue() === CORE_MODULE &&
      known(callee.getName())
      ? callee.getName()
      : undefined;
  }
  return undefined;
}

const PIPE = (providers: string): string =>
  `.pipe(withProviders(() => ${providers}))`;

/** `primitive(name, { …, providers }, …)` → `primitive(name, { … }, …).pipe(…)`. */
function planPrimitive(
  call: CallExpression,
  target: string,
  manual: (node: Node, message: string) => void,
): (() => void) | undefined {
  const args = call.getArguments();
  if (target === 'craftMethod') return planCraftMethod(call, manual);
  const config = args.find((argument): argument is ObjectLiteralExpression =>
    Node.isObjectLiteralExpression(argument),
  );
  const property = config?.getProperty('providers');
  if (!config || !property) return undefined;
  if (!Node.isPropertyAssignment(property)) {
    manual(
      property,
      `${target}(...) takes its providers through .pipe(withProviders(() => [...])): move this key by hand`,
    );
    return undefined;
  }
  const providers = property.getInitializer()?.getText();
  if (!providers) return undefined;
  return () => {
    property.remove();
    call.replaceWithText(`${call.getText()}${PIPE(providers)}`);
  };
}

/** `craftMethod({ name: 'x', providers }, fn)` → `craftMethod('x', fn).pipe(…)`. */
function planCraftMethod(
  call: CallExpression,
  manual: (node: Node, message: string) => void,
): (() => void) | undefined {
  const [first] = call.getArguments();
  if (!first || !Node.isObjectLiteralExpression(first)) return undefined;
  const name = first.getProperty('name');
  const providers = first.getProperty('providers');
  const others = first
    .getProperties()
    .filter((property) => property !== name && property !== providers);
  if (
    !name ||
    !Node.isPropertyAssignment(name) ||
    (providers && !Node.isPropertyAssignment(providers)) ||
    others.length > 0
  ) {
    manual(
      first,
      'craftMethod(name, ...) takes a name; move its providers to .pipe(withProviders(() => [...])) by hand',
    );
    return undefined;
  }
  const list =
    providers && Node.isPropertyAssignment(providers)
      ? providers.getInitializer()?.getText()
      : undefined;
  const nameText = name.getInitializer()?.getText();
  if (!nameText) return undefined;
  return () => {
    first.replaceWithText(nameText);
    if (list) call.replaceWithText(`${call.getText()}${PIPE(list)}`);
  };
}

/** `craftAppConfig({ appStart, providers })` → `craftAppConfig({ appStart }).pipe(…)`. */
function planAppConfig(
  call: CallExpression,
  manual: (node: Node, message: string) => void,
): (() => void) | undefined {
  const [config] = call.getArguments();
  if (!config || !Node.isObjectLiteralExpression(config)) {
    return undefined;
  }
  if (
    config.getProperties().some((property) => Node.isSpreadAssignment(property))
  ) {
    manual(
      config,
      'craftAppConfig({ ...definition, providers }) spreads its definition: declare the shared part with craftAppConfig(...).pipe(withProviders(...)) and pipe the rest from it',
    );
    return undefined;
  }
  const property = config.getProperty('providers');
  if (!property) return undefined;
  if (!Node.isPropertyAssignment(property)) {
    manual(
      property,
      'move the providers key to .pipe(withProviders(...)) by hand',
    );
    return undefined;
  }
  const providers = property.getInitializer()?.getText();
  if (!providers) return undefined;
  return () => {
    property.remove();
    if (config.getProperties().length === 0) call.removeArgument(0);
    call.replaceWithText(`${call.getText()}${PIPE(providers)}`);
  };
}

/** `withProviders` from `@craft-ts/core`, added when the file has none. */
function ensureWithProvidersImport(
  sourceFile: SourceFile,
  manual: (node: Node, message: string) => void,
): boolean {
  const imports = sourceFile.getImportDeclarations();
  const existing = imports
    .flatMap((declaration) => declaration.getNamedImports())
    .find(
      (specifier) =>
        (specifier.getAliasNode()?.getText() ?? specifier.getName()) ===
        'withProviders',
    );
  if (existing) {
    const module = existing.getImportDeclaration().getModuleSpecifierValue();
    // The component package exports the same operator, usable on primitives.
    const sameOperator =
      (module === CORE_MODULE || module === COMPONENT_MODULE) &&
      existing.getName() === 'withProviders' &&
      !existing.getAliasNode();
    if (!sameOperator) {
      manual(
        existing,
        "'withProviders' is already imported from another module: import the @craft-ts/core one under another name, then pipe",
      );
    }
    return sameOperator;
  }
  const core = imports.find(
    (declaration) =>
      declaration.getModuleSpecifierValue() === CORE_MODULE &&
      !declaration.isTypeOnly() &&
      !declaration.getNamespaceImport(),
  );
  if (core) core.addNamedImport('withProviders');
  else {
    sourceFile.insertImportDeclaration(0, {
      moduleSpecifier: CORE_MODULE,
      namedImports: ['withProviders'],
    });
  }
  return true;
}
