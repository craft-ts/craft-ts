import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  Node,
  Project,
  QuoteKind,
  SourceFile,
  SyntaxKind,
  type ArrowFunction,
  type CallExpression,
  type FunctionExpression,
  type ImportSpecifier,
  type Statement,
} from 'ts-morph';

import {
  addCoreProviderOperatorImport,
  hasProviderOperatorNameInScope,
  providerOperatorExpressionsInScope,
  PROVIDER_OPERATOR,
} from '../providers/provider-operator-import.js';
import type { ComponentMigrationDiagnostic } from './migration-diagnostic.js';

type FunctionLikeArgument = ArrowFunction | FunctionExpression;

export type MigrateComponentsOptions = {
  rootDir?: string;
  tsConfigFilePath?: string;
  files?: readonly string[];
  write?: boolean;
  check?: boolean;
  json?: boolean;
  failOnManual?: boolean;
  oxlint?: boolean;
  log?: (message: string) => void;
};

export type MigrateComponentsResult = {
  changedFiles: string[];
  diagnostics: ComponentMigrationDiagnostic[];
  remainingLegacyComponents: number;
  remainingLegacyDirectives: number;
  remainingLegacyProviders: number;
  exitCode: number;
};

export async function runComponentsMigration(
  options: MigrateComponentsOptions = {},
): Promise<MigrateComponentsResult> {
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
    `!${join(rootDir, '**/.angular/**')}`,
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
  const diagnostics: ComponentMigrationDiagnostic[] = [];
  let legacyProviderRewrites = 0;
  let manualProviderDiagnostics = 0;
  const legacyComponentsBeforeMigration = sourceFiles.reduce(
    (count, sourceFile) => count + countLegacyComponentCalls(sourceFile),
    0,
  );

  // Read before any rewrite, so that the lines are those of the file as it is.
  const angularDecorators = sourceFiles.flatMap(angularDecoratorDiagnostics);
  diagnostics.push(...angularDecorators);

  for (const sourceFile of sourceFiles) {
    const componentImport = sourceFile
      .getImportDeclarations()
      .flatMap((declaration) => declaration.getNamedImports())
      .find((specifier) => specifier.getName() === 'component');
    const componentNameNode = componentImport?.getNameNode();
    const componentAliasNode = componentImport?.getAliasNode();
    if (componentImport && componentAliasNode) {
      if (componentAliasNode.getText() !== 'craftComponent') {
        componentAliasNode.rename('craftComponent');
      }
      componentImport.setName('craftComponent').removeAlias();
      touched.add(sourceFile);
    } else if (componentNameNode && Node.isIdentifier(componentNameNode)) {
      if (componentNameNode.getText() !== 'craftComponent') {
        componentNameNode.rename('craftComponent');
        touched.add(sourceFile);
      }
    }

    const componentCalls = sourceFile
      .getDescendantsOfKind(SyntaxKind.CallExpression)
      .filter((call) => call.getExpression().getText() === 'craftComponent');
    for (const call of componentCalls.sort(
      (a, b) => b.getStart() - a.getStart(),
    )) {
      const name = declaredNameFor(call);
      if (!name) {
        diagnostics.push({
          code: 'NAME_NOT_DEDUCIBLE',
          filePath: sourceFile.getFilePath(),
          message: 'Could not infer the name for craftComponent(...).',
          manual: true,
        });
        continue;
      }
      if (!isStringLiteral(call.getArguments()[0])) {
        call.insertArgument(0, `'${name}'`);
        touched.add(sourceFile);
      }
      const meta = dropConfigurationArgument(call, sourceFile);
      if (meta === 'manual') {
        diagnostics.push({
          code: 'COMPONENT_CONFIG_MANUAL',
          filePath: sourceFile.getFilePath(),
          message: `The configuration object of '${name}' cannot be removed automatically: craftComponent(name, template) takes no configuration, pipe withProviders(...) instead.`,
          manual: true,
        });
        continue;
      }
      if (meta === 'dropped') touched.add(sourceFile);
      const folded = foldLogicIntoTemplate(call);
      if (folded === 'manual') {
        diagnostics.push({
          code: 'TEMPLATE_MERGE_MANUAL',
          filePath: sourceFile.getFilePath(),
          message: `The logic factory of '${name}' cannot be folded into its template automatically.`,
          manual: true,
        });
      } else if (folded === 'merged') {
        touched.add(sourceFile);
      }
    }

    const providers = migrateProviderOperators(sourceFile);
    if (providers.changed) touched.add(sourceFile);
    legacyProviderRewrites += providers.rewrites;
    manualProviderDiagnostics += providers.diagnostics.length;
    diagnostics.push(...providers.diagnostics);

    const directiveCalls = sourceFile
      .getDescendantsOfKind(SyntaxKind.CallExpression)
      .filter((call) => call.getExpression().getText() === 'craftDirective');
    for (const call of directiveCalls.sort(
      (a, b) => b.getStart() - a.getStart(),
    )) {
      const name = declaredNameFor(call);
      if (!name) {
        diagnostics.push({
          code: 'NAME_NOT_DEDUCIBLE',
          filePath: sourceFile.getFilePath(),
          message: 'Could not infer the name for craftDirective(...).',
          manual: true,
        });
        continue;
      }
      if (!isStringLiteral(call.getArguments()[0])) {
        call.insertArgument(0, `'${name}'`);
        call.insertArgument(1, '{}');
        touched.add(sourceFile);
      }
    }
  }

  if (options.write) await Promise.all([...touched].map((file) => file.save()));

  const remainingLegacyComponentsAfterMigration = sourceFiles.reduce(
    (count, sourceFile) => {
      const hasLegacyImport = sourceFile
        .getImportDeclarations()
        .flatMap((declaration) => declaration.getNamedImports())
        .some((specifier) => specifier.getName() === 'component');
      return hasLegacyImport
        ? count + countCalls(sourceFile, 'component')
        : count;
    },
    0,
  );
  // A `craftComponent` call that still carries a logic factory is legacy too.
  const unfoldedComponents = sourceFiles.reduce(
    (count, sourceFile) => count + countUnfoldedComponentCalls(sourceFile),
    0,
  );
  const remainingLegacyComponents =
    (options.write
      ? remainingLegacyComponentsAfterMigration
      : legacyComponentsBeforeMigration) + unfoldedComponents;
  const remainingLegacyProviders =
    (options.write ? 0 : legacyProviderRewrites) + manualProviderDiagnostics;
  const remainingLegacyDirectives = sourceFiles.reduce(
    (count, sourceFile) =>
      count + countCalls(sourceFile, 'craftDirective', true),
    0,
  );
  const result: MigrateComponentsResult = {
    changedFiles: [...touched].map((file) => file.getFilePath()),
    diagnostics,
    remainingLegacyComponents,
    remainingLegacyDirectives,
    remainingLegacyProviders,
    exitCode:
      (options.check &&
        (remainingLegacyComponents > 0 ||
          remainingLegacyDirectives > 0 ||
          remainingLegacyProviders > 0)) ||
      (options.failOnManual && diagnostics.length > 0)
        ? 1
        : 0,
  };
  const log = options.log ?? console.log;
  if (options.json) log(JSON.stringify(result, null, 2));
  else {
    for (const { filePath, line, message } of angularDecorators) {
      log(`${filePath}:${line} ${message}`);
    }
    log(
      `Components migration complete: ${result.changedFiles.length} changed file(s), ${diagnostics.length} manual diagnostic(s).`,
    );
  }
  return result;
}

const ANGULAR_REWRITES: Readonly<Record<string, string>> = {
  Component: 'rewrite it with craftComponent(...)',
  Directive: 'rewrite it with craftDirective(...)',
  Pipe: 'replace it with a function the template calls',
};

/** `craft-migrate` does not convert Angular classes: say where each one is. */
function angularDecoratorDiagnostics(
  sourceFile: SourceFile,
): ComponentMigrationDiagnostic[] {
  // Local name, or `namespace.Name`, to the Angular decorator it stands for.
  const angularNames = new Map<string, string>();
  for (const declaration of sourceFile.getImportDeclarations()) {
    if (declaration.getModuleSpecifierValue() !== '@angular/core') continue;
    const namespace = declaration.getNamespaceImport()?.getText();
    if (namespace) {
      for (const name of Object.keys(ANGULAR_REWRITES)) {
        angularNames.set(`${namespace}.${name}`, name);
      }
    }
    for (const specifier of declaration.getNamedImports()) {
      const name = specifier.getName();
      if (!(name in ANGULAR_REWRITES)) continue;
      angularNames.set(specifier.getAliasNode()?.getText() ?? name, name);
    }
  }
  if (angularNames.size === 0) return [];

  return sourceFile
    .getDescendantsOfKind(SyntaxKind.ClassDeclaration)
    .flatMap((declaration) =>
      declaration.getDecorators().flatMap((decorator) => {
        const kind = angularNames.get(
          decorator.getCallExpression()?.getExpression().getText() ?? '',
        );
        if (!kind) return [];
        return [
          {
            code: 'ANGULAR_DECORATOR_MANUAL' as const,
            filePath: sourceFile.getFilePath(),
            line: decorator.getStartLineNumber(),
            message: `Angular @${kind} on '${declaration.getName() ?? 'anonymous class'}' is not converted by craft-migrate: ${ANGULAR_REWRITES[kind]}.`,
            manual: true as const,
          },
        ];
      }),
    );
}

/**
 * The logic factory is gone: one generator declares the component's service and
 * returns its template. `(props) => logic` + `(context) => template` becomes
 * `function* (props) { …logic; return template; }`.
 */
function foldLogicIntoTemplate(
  call: CallExpression,
): 'merged' | 'unchanged' | 'manual' {
  const args = call.getArguments();
  if (args.length < 3) return 'unchanged';
  const logic = asFunction(args[1]);
  const template = asFunction(args[2]);
  if (!logic || !template) return 'manual';

  const exposed = exposedNames(logic);
  const consumed = consumedNames(template);
  if (!exposed || !consumed) return 'manual';
  if (consumed.some((name) => !exposed.names.includes(name))) return 'manual';

  const templateText = args[2].getText();
  // Nothing to keep from the logic: the template is already the whole component.
  if (exposed.names.length === 0 && exposed.statements.length === 0) {
    call.removeArgument(2);
    call.getArguments()[1]?.replaceWithText(templateText);
    return 'merged';
  }

  const indent = call.getIndentationText();
  const body = [
    ...exposed.statements.map((statement) => statement.getText()),
    templateReturnText(template),
  ]
    .join('\n')
    .split('\n')
    .map((line) => (line.trim() ? `${indent}  ${line.trim()}` : line))
    .join('\n');
  const parameters = logic
    .getParameters()
    .map((parameter) => parameter.getText())
    .join(', ');
  const merged = `function* (${parameters}) {\n${body}\n${indent}}`;

  call.removeArgument(2);
  call.getArguments()[1]?.replaceWithText(merged);
  return 'merged';
}

/**
 * `craftComponent(name, template)` takes no configuration. An old `{}` goes,
 * and `{ providers }` becomes `.pipe(withProviders(() => providers))`.
 */
function dropConfigurationArgument(
  call: CallExpression,
  sourceFile: SourceFile,
): 'dropped' | 'unchanged' | 'manual' {
  const meta = call.getArguments()[1];
  if (!meta || !Node.isObjectLiteralExpression(meta)) return 'unchanged';
  const properties = meta.getProperties();
  if (properties.length === 0) {
    call.removeArgument(1);
    return 'dropped';
  }
  const only = properties.length === 1 ? properties[0] : undefined;
  if (
    !only ||
    !Node.isPropertyAssignment(only) ||
    only.getName() !== 'providers'
  ) {
    return 'manual';
  }
  const providers = only.getInitializer();
  if (!providers || containsAwaitOrYield(providers)) return 'manual';
  let operator = providerOperatorExpressionsInScope(call)[0];
  if (!operator) {
    if (hasProviderOperatorNameInScope(call)) return 'manual';
    addCoreProviderOperatorImport(sourceFile);
    operator = PROVIDER_OPERATOR;
  }
  const providersText = providers.getText();
  call.removeArgument(1);
  call.replaceWithText(
    `${call.getText()}.pipe(${operator}(() => ${providersText}))`,
  );
  return 'dropped';
}

type ProviderOperatorName = 'withProviders' | 'withComponentProviders';
type ProviderMigration = {
  changed: boolean;
  rewrites: number;
  diagnostics: ComponentMigrationDiagnostic[];
};

/**
 * `withProviders` takes a callback, like a route's `.withProviders(...)`, and
 * `withComponentProviders` is that same operator. Bindings are resolved through
 * their import, so aliases and namespaces are followed and unrelated homonyms
 * are left alone. What cannot be told apart is reported, never patched.
 */
function migrateProviderOperators(sourceFile: SourceFile): ProviderMigration {
  const migration: ProviderMigration = {
    changed: false,
    rewrites: 0,
    diagnostics: [],
  };
  const manual = (node: Node, message: string): void => {
    migration.diagnostics.push({
      code: 'PROVIDER_OPERATOR_MANUAL',
      filePath: sourceFile.getFilePath(),
      message: `${message} (line ${node.getStartLineNumber()}).`,
      manual: true,
    });
  };

  const calls = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .sort((a, b) => b.getStart() - a.getStart());
  for (const call of calls) {
    if (providerOperatorOf(call.getExpression()) !== 'withProviders') continue;
    const argument = call.getArguments()[0];
    if (!argument) continue;
    const form = providerArgumentForm(argument);
    if (form === 'callback') continue;
    if (form === 'manual') {
      manual(
        call,
        'withProviders(...) takes a callback: wrap this provider list in `() => [...]` by hand',
      );
      continue;
    }
    argument.replaceWithText(`() => ${argument.getText()}`);
    migration.changed = true;
    migration.rewrites += 1;
  }

  for (const specifier of providerImports(
    sourceFile,
    'withComponentProviders',
  )) {
    migrateLegacySpecifier(sourceFile, specifier, migration, manual);
  }
  for (const declaration of sourceFile.getExportDeclarations()) {
    if (
      !declaration.getModuleSpecifierValue()?.startsWith('@craft-ts/component')
    ) {
      continue;
    }
    for (const exported of declaration.getNamedExports()) {
      if (exported.getName() === 'withComponentProviders') {
        manual(
          exported,
          'withComponentProviders is re-exported: re-export withProviders and update its consumers',
        );
      }
    }
  }
  for (const access of sourceFile
    .getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
    .filter(
      (node) =>
        providerOperatorOf(node) === 'withComponentProviders' &&
        Node.isIdentifier(node.getExpression()),
    )) {
    access.getNameNode().replaceWithText('withProviders');
    migration.changed = true;
    migration.rewrites += 1;
  }
  return migration;
}

/** `withComponentProviders` is the same operator: `withProviders`. */
function migrateLegacySpecifier(
  sourceFile: SourceFile,
  specifier: ImportSpecifier,
  migration: ProviderMigration,
  manual: (node: Node, message: string) => void,
): void {
  const alias = specifier.getAliasNode();
  const binding = alias ?? specifier.getNameNode();
  if (!Node.isIdentifier(binding)) return;
  const references = binding
    .findReferencesAsNodes()
    .filter(
      (reference) =>
        reference.getSourceFile() === sourceFile &&
        reference !== binding &&
        !specifier.containsRange(reference.getPos(), reference.getEnd()),
    );
  if (
    !alias &&
    references.some((reference) =>
      Node.isExportSpecifier(reference.getParent()),
    )
  ) {
    manual(
      specifier,
      'withComponentProviders is re-exported: re-export withProviders and update its consumers',
    );
    return;
  }
  const typeOnly =
    specifier.isTypeOnly() || specifier.getImportDeclaration().isTypeOnly();
  const onlyCalls =
    !alias &&
    !typeOnly &&
    references.every((reference) => {
      const parent = reference.getParent();
      return (
        Node.isCallExpression(parent) && parent.getExpression() === reference
      );
    });
  let local = binding.getText();
  let reusable: string | undefined;
  if (onlyCalls) {
    // All call sites must see the same binding. In particular, reusing an aliased
    // or namespace import must not capture a parameter with the same name.
    const visibleAtEachCall = references.map((reference) =>
      providerOperatorExpressionsInScope(reference),
    );
    reusable = (
      visibleAtEachCall[0] ?? providerOperatorExpressionsInScope(specifier)
    ).find((expression) =>
      visibleAtEachCall.every((visible) => visible.includes(expression)),
    );
    if (
      !reusable &&
      ![specifier, ...references].some(hasProviderOperatorNameInScope)
    ) {
      local = PROVIDER_OPERATOR;
    }
  }
  const replacement = reusable ?? local;
  for (const reference of references) {
    if (replacement !== reference.getText())
      reference.replaceWithText(replacement);
  }
  const declaration = specifier.getImportDeclaration();
  specifier.remove();
  // `import {} from '...'` would be left behind with its last specifier.
  if (
    declaration.getNamedImports().length === 0 &&
    !declaration.getDefaultImport() &&
    !declaration.getNamespaceImport()
  ) {
    declaration.remove();
  }
  if (!reusable) addCoreProviderOperatorImport(sourceFile, local, typeOnly);
  migration.changed = true;
  migration.rewrites += 1;
}

/** The named imports of one provider operator, whatever their local alias. */
function providerImports(
  sourceFile: SourceFile,
  name: ProviderOperatorName,
): ImportSpecifier[] {
  return sourceFile
    .getImportDeclarations()
    .filter((declaration) =>
      declaration.getModuleSpecifierValue().startsWith('@craft-ts/component'),
    )
    .flatMap((declaration) => declaration.getNamedImports())
    .filter((specifier) => specifier.getName() === name);
}

/** Which provider operator an expression names, resolved through its import. */
function providerOperatorOf(
  expression: Node,
): ProviderOperatorName | undefined {
  const operatorNames: readonly string[] = [
    'withProviders',
    'withComponentProviders',
  ];
  const isOperator = (name: string): name is ProviderOperatorName =>
    operatorNames.includes(name);
  const fromComponent = (declaration: Node | undefined): boolean => {
    const importDeclaration = declaration?.getFirstAncestorByKind(
      SyntaxKind.ImportDeclaration,
    );
    return (
      importDeclaration
        ?.getModuleSpecifierValue()
        .startsWith('@craft-ts/component') === true
    );
  };
  if (Node.isIdentifier(expression)) {
    const declaration = expression
      .getSymbol()
      ?.getDeclarations()
      .find(Node.isImportSpecifier);
    return declaration &&
      fromComponent(declaration) &&
      isOperator(declaration.getName())
      ? (declaration.getName() as ProviderOperatorName)
      : undefined;
  }
  if (Node.isPropertyAccessExpression(expression)) {
    const namespace = expression.getExpression();
    const declaration = Node.isIdentifier(namespace)
      ? namespace.getSymbol()?.getDeclarations().find(Node.isNamespaceImport)
      : undefined;
    const name = expression.getName();
    return declaration && fromComponent(declaration) && isOperator(name)
      ? name
      : undefined;
  }
  return undefined;
}

/** A callback is the current form; a list is legacy; anything else is unclear. */
function providerArgumentForm(argument: Node): 'callback' | 'list' | 'manual' {
  let value = argument;
  while (Node.isParenthesizedExpression(value)) value = value.getExpression();
  if (Node.isArrowFunction(value) || Node.isFunctionExpression(value)) {
    return 'callback';
  }
  if (Node.isSpreadElement(value) || containsAwaitOrYield(value))
    return 'manual';
  if (Node.isArrayLiteralExpression(value)) return 'list';
  const type = value.getType();
  if (type.getCallSignatures().length > 0) return 'callback';
  if (type.isArray() || type.isReadonlyArray() || type.isTuple()) return 'list';
  return 'manual';
}

function containsAwaitOrYield(value: Node): boolean {
  return (
    value.getKind() === SyntaxKind.AwaitExpression ||
    value.getDescendantsOfKind(SyntaxKind.AwaitExpression).length > 0 ||
    value.getKind() === SyntaxKind.YieldExpression ||
    value.getDescendantsOfKind(SyntaxKind.YieldExpression).length > 0
  );
}

function asFunction(node: Node | undefined): FunctionLikeArgument | undefined {
  if (!node) return undefined;
  return Node.isArrowFunction(node) || Node.isFunctionExpression(node)
    ? node
    : undefined;
}

/** The members the logic exposed, and the statements that build them. */
function exposedNames(
  logic: FunctionLikeArgument,
): { names: string[]; statements: Statement[] } | undefined {
  const body = logic.getBody();
  if (Node.isBlock(body)) {
    const statements = body.getStatements();
    const last = statements[statements.length - 1];
    if (!last || !Node.isReturnStatement(last)) return undefined;
    const names = shorthandNames(last.getExpression());
    return names ? { names, statements: statements.slice(0, -1) } : undefined;
  }
  const names = shorthandNames(body);
  return names ? { names, statements: [] } : undefined;
}

function shorthandNames(expression: Node | undefined): string[] | undefined {
  const object = expression?.asKind(SyntaxKind.ParenthesizedExpression)
    ? expression
        .asKindOrThrow(SyntaxKind.ParenthesizedExpression)
        .getExpression()
    : expression;
  if (!object || !Node.isObjectLiteralExpression(object)) return undefined;
  const names: string[] = [];
  for (const property of object.getProperties()) {
    if (!Node.isShorthandPropertyAssignment(property)) return undefined;
    names.push(property.getName());
  }
  return names;
}

/** The names the template took from the logic context, or `undefined` when it renames them. */
function consumedNames(template: FunctionLikeArgument): string[] | undefined {
  const parameter = template.getParameters()[0];
  if (!parameter) return [];
  const nameNode = parameter.getNameNode();
  if (!Node.isObjectBindingPattern(nameNode)) return undefined;
  const names: string[] = [];
  for (const element of nameNode.getElements()) {
    if (element.getPropertyNameNode() || element.getInitializer()) {
      return undefined;
    }
    if (element.getDotDotDotToken()) return undefined;
    names.push(element.getName());
  }
  return names;
}

function templateReturnText(template: FunctionLikeArgument): string {
  const body = template.getBody();
  if (Node.isBlock(body)) {
    return body
      .getStatements()
      .map((statement) => statement.getText())
      .join('\n');
  }
  return `return ${body.getText()};`;
}

function declaredNameFor(call: CallExpression): string | undefined {
  let current: Node | undefined = call;
  while (current) {
    if (Node.isVariableDeclaration(current) && current.getNameNode()) {
      return current.getName();
    }
    if (
      Node.isPropertyDeclaration(current) ||
      Node.isPropertyAssignment(current)
    ) {
      return current.getName();
    }
    current = current.getParent();
  }
  return undefined;
}

function isStringLiteral(node: Node | undefined): boolean {
  return Boolean(
    node &&
      (Node.isStringLiteral(node) ||
        (Node.isNoSubstitutionTemplateLiteral(node) && node.getLiteralText())),
  );
}

function countCalls(
  sourceFile: SourceFile,
  name: string,
  migrated = false,
): number {
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((call) => {
      const expression = call.getExpression().getText();
      return migrated
        ? expression === name && !isStringLiteral(call.getArguments()[0])
        : expression === name;
    }).length;
}

function countUnfoldedComponentCalls(sourceFile: SourceFile): number {
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter(
      (call) =>
        call.getExpression().getText() === 'craftComponent' &&
        call.getArguments().length >= 3,
    ).length;
}

function countLegacyComponentCalls(sourceFile: SourceFile): number {
  const localNames = new Set(
    sourceFile
      .getImportDeclarations()
      .flatMap((declaration) => declaration.getNamedImports())
      .filter((specifier) => specifier.getName() === 'component')
      .map((specifier) => specifier.getAliasNode()?.getText() ?? 'component'),
  );
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((call) => localNames.has(call.getExpression().getText())).length;
}
