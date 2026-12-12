import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  Node,
  Project,
  QuoteKind,
  SymbolFlags,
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
  /** Other module specifiers that export what `@craft-ts/core` exports. */
  coreModules?: readonly string[];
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
    const file = migrateFile(
      sourceFile,
      new Set([CORE_MODULE, ...(options.coreModules ?? [])]),
    );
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

function migrateFile(
  sourceFile: SourceFile,
  coreModules: ReadonlySet<string>,
): {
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
    .map((call) => ({
      call,
      target: targetOf(call.getExpression(), coreModules),
    }))
    .filter(
      (entry): entry is { call: CallExpression; target: string } =>
        entry.target !== undefined,
    )
    .sort((a, b) => b.call.getStart() - a.call.getStart());

  const planned: Plan[] = [];
  const handled = new Set<Node>();
  for (const { call, target } of calls) {
    if (target === 'craftRoutes') {
      planned.push(...planRouteElements(call, coreModules, manual, handled));
      continue;
    }
    if (target === 'loadCraftComponent' || target === 'craftRoute') continue;
    const apply =
      target === 'craftAppConfig'
        ? planAppConfig(call, manual)
        : planPrimitive(call, target, manual);
    if (apply) planned.push({ apply, site: call, uses: 'withProviders' });
  }
  for (const { call, target } of calls) {
    if (
      target === 'loadCraftComponent' &&
      call.getArguments().length > 1 &&
      !handled.has(call)
    ) {
      manual(
        call,
        'loadCraftComponent(loader) takes no providers: move them to craftRoute(path, def).withProviders(() => [...])',
      );
    }
  }

  // The generated code names `withProviders` and `craftRoute`: a site where
  // another binding of that name is in scope would call the wrong one.
  const rewrites = planned.filter((plan) => {
    if (plan.uses && isShadowed(plan.site, plan.uses, coreModules)) {
      manual(
        plan.site,
        `'${plan.uses}' is another binding here, so the migrated code would call the wrong one: rename it, or migrate this site by hand`,
      );
      return false;
    }
    return true;
  });
  if (rewrites.length === 0) return { rewrites: 0, diagnostics };

  if (
    rewrites.some((plan) => plan.uses === 'withProviders') &&
    !ensureWithProvidersImport(sourceFile, manual)
  ) {
    return { rewrites: 0, diagnostics };
  }
  if (
    rewrites.some((plan) => plan.uses === 'craftRoute') &&
    !ensureCoreImport(sourceFile, 'craftRoute', coreModules, manual)
  ) {
    return { rewrites: 0, diagnostics };
  }
  rewrites.forEach((plan) => plan.apply());
  return { rewrites: rewrites.length, diagnostics };
}

type Plan = {
  readonly apply: () => void;
  /** Where the rewritten code lands. */
  readonly site: Node;
  /** The identifier the rewritten code calls, when it adds one. */
  readonly uses?: 'withProviders' | 'craftRoute';
};

/** `true` when `name` at `site` is not the operator of Craft's packages. */
function isShadowed(
  site: Node,
  name: string,
  coreModules: ReadonlySet<string>,
): boolean {
  const symbol = site
    .getSymbolsInScope(SymbolFlags.Value)
    .find((candidate) => candidate.getName() === name);
  if (!symbol) return false;
  return symbol.getDeclarations().some((declaration) => {
    if (!Node.isImportSpecifier(declaration)) return true;
    const module = declaration.getImportDeclaration().getModuleSpecifierValue();
    return !(
      declaration.getName() === name &&
      (coreModules.has(module) || module === COMPONENT_MODULE)
    );
  });
}

/** The export a callee names, through its import: `[module kind, export]`. */
function targetOf(
  callee: Node,
  coreModules: ReadonlySet<string>,
): string | undefined {
  const known = (module: string, name: string): boolean =>
    coreModules.has(module) && name !== 'loadCraftComponent'
      ? PRIMITIVES.has(name) ||
        name === 'craftAppConfig' ||
        name === 'craftRoutes' ||
        name === 'craftRoute'
      : (module === COMPONENT_MODULE || coreModules.has(module)) &&
        name === 'loadCraftComponent';
  if (Node.isIdentifier(callee)) {
    const declaration = callee
      .getSymbol()
      ?.getDeclarations()
      .find(Node.isImportSpecifier);
    const module = declaration
      ?.getImportDeclaration()
      .getModuleSpecifierValue();
    return declaration && module && known(module, declaration.getName())
      ? declaration.getName()
      : undefined;
  }
  if (Node.isPropertyAccessExpression(callee)) {
    const namespace = callee.getExpression();
    const declaration = Node.isIdentifier(namespace)
      ? namespace.getSymbol()?.getDeclarations().find(Node.isNamespaceImport)
      : undefined;
    const module = declaration
      ?.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)
      ?.getModuleSpecifierValue();
    return module && known(module, callee.getName())
      ? callee.getName()
      : undefined;
  }
  return undefined;
}

type RouteSource = {
  readonly callback: string;
  readonly remove: () => void;
};

/** The route elements of a `craftRoutes(name, [...])` call, children included. */
function planRouteElements(
  call: CallExpression,
  coreModules: ReadonlySet<string>,
  manual: (node: Node, message: string) => void,
  handled: Set<Node>,
): Plan[] {
  const argument = call.getArguments()[1];
  const list = argument && routeListOf(argument);
  if (!list) {
    if (argument) {
      manual(
        argument,
        'the routes of this collection are not an array written in this file: migrate their providers to craftRoute(path, def).withProviders(() => [...]) by hand',
      );
    }
    return [];
  }
  const plans: Plan[] = [];
  const visit = (elements: readonly Node[]): void => {
    for (const element of elements) {
      const chained =
        Node.isCallExpression(element) &&
        Node.isPropertyAccessExpression(element.getExpression()) &&
        (
          element.getExpression() as import('ts-morph').PropertyAccessExpression
        ).getName() === 'withProviders'
          ? (
              element.getExpression() as import('ts-morph').PropertyAccessExpression
            ).getExpression()
          : undefined;
      const builder = chained ?? element;
      const object = Node.isObjectLiteralExpression(element)
        ? element
        : Node.isCallExpression(builder) &&
            targetOf(builder.getExpression(), coreModules) === 'craftRoute'
          ? builder.getArguments()[1]
          : undefined;
      if (!object || !Node.isObjectLiteralExpression(object)) continue;
      const children = object.getProperty('children');
      if (
        children &&
        Node.isPropertyAssignment(children) &&
        Node.isArrayLiteralExpression(children.getInitializer())
      ) {
        visit(
          (
            children.getInitializer() as import('ts-morph').ArrayLiteralExpression
          ).getElements(),
        );
      }
      const sources = routeSources(object, coreModules, handled);
      if (sources.length === 0) continue;
      if (sources.length > 1) {
        manual(
          object,
          'a route declares its providers in several places: merge them into one .withProviders(() => [...]) by hand',
        );
        continue;
      }
      const [source] = sources;
      if (chained) {
        manual(
          element,
          'this route already calls .withProviders(...): merge its providers by hand',
        );
        continue;
      }
      if (Node.isObjectLiteralExpression(element)) {
        // Everything a builder needs is read before anything is edited: a route
        // whose path or handlers cannot be read is reported, never half-migrated.
        const path = element.getProperty('path');
        const pathText = propertyValueText(path);
        if (!path || pathText === undefined) {
          manual(
            element,
            'this route has no readable `path` property: move its providers to craftRoute(path, def).withProviders(() => [...]) by hand',
          );
          continue;
        }
        const handlers = element.getProperty('handleExceptions');
        const handlersText = propertyValueText(handlers);
        if (handlers && handlersText === undefined) {
          manual(
            handlers,
            'the handleExceptions of this route cannot be moved: pass them as the third argument of craftRoute by hand',
          );
          continue;
        }
        plans.push({
          site: element,
          uses: 'craftRoute',
          apply: () => {
            source.remove();
            path.remove();
            handlers?.remove();
            const rest =
              element.getProperties().length === 0 ? '{}' : element.getText();
            element.replaceWithText(
              `craftRoute(${pathText}, ${rest}${handlersText ? `, ${handlersText}` : ''}).withProviders(${source.callback})`,
            );
          },
        });
      } else {
        plans.push({
          site: element,
          apply: () => {
            source.remove();
            element.replaceWithText(
              `${element.getText()}.withProviders(${source.callback})`,
            );
          },
        });
      }
    }
  };
  visit(list.getElements());
  return plans;
}

/** The value of `key: value` or the name of a shorthand `key`. */
function propertyValueText(property: Node | undefined): string | undefined {
  if (!property) return undefined;
  if (Node.isPropertyAssignment(property)) {
    return property.getInitializer()?.getText();
  }
  if (Node.isShorthandPropertyAssignment(property)) return property.getName();
  return undefined;
}

/** The array literal of a routes argument, followed through a same-file constant. */
function routeListOf(
  argument: Node,
  seen = new Set<Node>(),
): import('ts-morph').ArrayLiteralExpression | undefined {
  let value = argument;
  while (
    Node.isParenthesizedExpression(value) ||
    Node.isAsExpression(value) ||
    Node.isSatisfiesExpression(value)
  ) {
    value = value.getExpression();
  }
  if (Node.isArrayLiteralExpression(value)) return value;
  if (!Node.isIdentifier(value) || seen.has(value)) return undefined;
  seen.add(value);
  const declaration = value
    .getSymbol()
    ?.getDeclarations()
    .find(Node.isVariableDeclaration);
  const initializer = declaration?.getInitializer();
  return declaration &&
    initializer &&
    declaration.getSourceFile() === argument.getSourceFile()
    ? routeListOf(initializer, seen)
    : undefined;
}

function isPropertyAccessReceiver(node: Node, name: string): boolean {
  const parent = node.getParent();
  return (
    Node.isPropertyAccessExpression(parent) &&
    parent.getExpression() === node &&
    parent.getName() === name
  );
}

/** Where a route object declares providers: key, raw `providersFn`, or loader. */
function routeSources(
  object: ObjectLiteralExpression,
  coreModules: ReadonlySet<string>,
  handled: Set<Node>,
): RouteSource[] {
  const sources: RouteSource[] = [];
  const providers = object.getProperty('providers');
  const providersText = propertyValueText(providers);
  if (providers && providersText) {
    sources.push({
      callback: `() => ${providersText}`,
      remove: () => (providers as { remove(): void }).remove(),
    });
  }
  const providersFn = object.getProperty('providersFn');
  const providersFnText = propertyValueText(providersFn);
  if (providersFn && providersFnText) {
    sources.push({
      callback: providersFnText,
      remove: () => (providersFn as { remove(): void }).remove(),
    });
  }
  for (const property of object.getProperties()) {
    if (!Node.isSpreadAssignment(property)) continue;
    const spread = property.getExpression();
    if (
      !Node.isCallExpression(spread) ||
      targetOf(spread.getExpression(), coreModules) !== 'loadCraftComponent' ||
      spread.getArguments().length < 2
    ) {
      continue;
    }
    const additional = spread.getArguments()[1];
    handled.add(spread);
    sources.push({
      callback: `() => ${additional.getText()}`,
      remove: () => spread.removeArgument(1),
    });
  }
  return sources;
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

/** A named import from the first core module the file already imports. */
function ensureCoreImport(
  sourceFile: SourceFile,
  name: string,
  coreModules: ReadonlySet<string>,
  manual: (node: Node, message: string) => void,
): boolean {
  const imports = sourceFile.getImportDeclarations();
  const existing = imports
    .flatMap((declaration) => declaration.getNamedImports())
    .find(
      (specifier) =>
        (specifier.getAliasNode()?.getText() ?? specifier.getName()) === name,
    );
  if (existing) {
    const same =
      coreModules.has(
        existing.getImportDeclaration().getModuleSpecifierValue(),
      ) &&
      existing.getName() === name &&
      !existing.getAliasNode();
    if (!same) {
      manual(
        existing,
        `'${name}' is already imported from another module: the migrated routes need the one of @craft-ts/core`,
      );
    }
    return same;
  }
  const core = imports.find(
    (declaration) =>
      coreModules.has(declaration.getModuleSpecifierValue()) &&
      !declaration.isTypeOnly() &&
      !declaration.getNamespaceImport(),
  );
  if (core) core.addNamedImport(name);
  else {
    sourceFile.insertImportDeclaration(0, {
      moduleSpecifier: CORE_MODULE,
      namedImports: [name],
    });
  }
  return true;
}
