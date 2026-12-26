import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, rm, rmdir, writeFile } from 'node:fs/promises';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';
import { promisify } from 'node:util';
import {
  ArrayLiteralExpression,
  CallExpression,
  Node,
  Project,
  QuoteKind,
  SourceFile,
  SyntaxKind,
  ts,
  TypeAliasDeclaration,
} from 'ts-morph';
import { findLocalBinary, findTypeChecker } from '../local-binary.js';
import { parseOxlintReport, type OxlintMessage } from '../oxlint-report.js';
import { findAngularDecoratedClass } from './angular-class-detection.js';
import {
  addNamedImport,
  appendStatements,
  appendUnionMembers,
  insertArrayElement,
  quoted,
  sourceStyle,
} from './source-splice.js';

const execFileAsync = promisify(execFile);

const nodeRouteFileSystem: RouteFileSystem = {
  exists: existsSync,
  listFiles: listFilesOnDisk,
  read: (filePath) =>
    existsSync(filePath) ? readFileSync(filePath, 'utf8') : undefined,
  write: async (filePath, content) => {
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, content, 'utf8');
  },
  remove: async (filePath) => {
    await rm(filePath, { force: true });
    // The folder of a new feature goes with its only file.
    await rmdir(dirname(filePath)).catch(() => undefined);
  },
};

/** What every mounted page gets from the router, whatever the app provides. */
const ROUTER_NAMES = "'CraftRouter' | 'CraftActivatedRoute'";

export type RouteCommandDiagnostic = {
  code:
    | 'AMBIGUOUS_PARENT'
    | 'COMPONENT_NOT_FOUND'
    | 'DUPLICATE_ROUTE'
    | 'INVALID_ARGUMENT'
    | 'LOCAL_DEPENDENCY'
    | 'NO_MATCHING_ROUTES'
    | 'PARENT_NOT_FOUND'
    | 'TARGET_EXISTS'
    | 'VALIDATION_FAILED';
  message: string;
  filePath?: string;
  routePath?: string;
};

export type RouteCommandPlan = {
  action: 'add' | 'split';
  summary: string;
  files: string[];
};

export type RouteCommandResult = {
  changedFiles: string[];
  diagnostics: RouteCommandDiagnostic[];
  exitCode: number;
  plan?: RouteCommandPlan;
};

export type RouteFileSystem = {
  exists(filePath: string): boolean;
  listFiles(rootDir: string): string[];
  read(filePath: string): string | undefined;
  write(filePath: string, content: string): Promise<void> | void;
  /** Takes back a file a failed command had created. */
  remove?(filePath: string): Promise<void> | void;
};

export type RouteAddOptions = {
  rootDir?: string;
  project?: string;
  path: string;
  parent?: string;
  component?: string;
  createComponent?: string;
  featureFile?: string;
  redirectTo?: string;
  dryRun?: boolean;
  yes?: boolean;
  json?: boolean;
  validate?: boolean;
  fileSystem?: RouteFileSystem;
  log?: (message: string) => void;
  confirm?: (plan: RouteCommandPlan) => Promise<boolean>;
};

export type RouteSplitOptions = {
  rootDir?: string;
  project?: string;
  parent: string;
  prefix: string;
  target: string;
  dryRun?: boolean;
  yes?: boolean;
  json?: boolean;
  validate?: boolean;
  fileSystem?: RouteFileSystem;
  log?: (message: string) => void;
  confirm?: (plan: RouteCommandPlan) => Promise<boolean>;
};

export type RouteCollection = {
  collectionName: string;
  routesName: string;
  sourceFile: SourceFile;
  call: CallExpression;
  routes: ArrayLiteralExpression;
};

type ComponentTarget = {
  filePath: string;
  className: string;
};

export async function runRouteAdd(
  options: RouteAddOptions,
): Promise<RouteCommandResult> {
  const diagnostics: RouteCommandDiagnostic[] = [];
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const fileSystem = options.fileSystem ?? nodeRouteFileSystem;
  const routePath = normalizeRoutePath(options.path);
  if (!routePath || routePath === '/') {
    return failed(
      'INVALID_ARGUMENT',
      'Route path must contain at least one segment.',
    );
  }
  const actionCount = [
    options.component,
    options.createComponent,
    options.redirectTo,
  ].filter(Boolean).length;
  if (actionCount !== 1) {
    return failed(
      'INVALID_ARGUMENT',
      'Choose exactly one of --component, --create-component, or --redirect-to.',
    );
  }
  if (options.createComponent && !options.dryRun) {
    return failed(
      'COMPONENT_NOT_FOUND',
      'Creating a route component is supported by the Nx route generator, which scaffolds a Craft component. Use an existing Craft component with --component <file>#<export> for the standalone CLI.',
    );
  }

  const { project, tsConfigFilePath, sourceRoot } = createRouteProject(
    rootDir,
    options.project,
    fileSystem,
  );
  const initialTexts = snapshotProject(project);
  const collections = discoverRouteCollections(project, sourceRoot);
  const parent = resolveParentCollection(
    collections,
    options.parent,
    routePath,
    rootDir,
  );
  if ('diagnostic' in parent) return resultFromDiagnostics([parent.diagnostic]);

  const segments = routePath.slice(1).split('/');
  const featureDecision = decideFeatureTarget(
    project,
    collections,
    parent.collection,
    options,
    segments,
    rootDir,
  );
  const targetFilePath = featureDecision.targetFilePath;
  const touched = new Set<string>([targetFilePath]);
  const pathList = findRoutePathList(collections);
  const listFilePath = pathList?.collection.sourceFile.getFilePath();
  if (listFilePath) touched.add(listFilePath);
  const declaredBefore = readDeclaredRoutePaths(project, sourceRoot, pathList);
  if (featureDecision.parentMount)
    touched.add(parent.collection.sourceFile.getFilePath());

  let componentTarget: ComponentTarget | undefined;
  if (options.component) {
    componentTarget = parseComponentTarget(options.component, rootDir);
    if (!componentTarget || !fileSystem.exists(componentTarget.filePath)) {
      return failed(
        'COMPONENT_NOT_FOUND',
        `Component target does not exist: ${options.component}`,
      );
    }
    const componentSource =
      project.getSourceFile(componentTarget.filePath) ??
      addSourceFileFromWorkspace(project, componentTarget.filePath, fileSystem);
    const decorated =
      componentSource && findAngularDecoratedClass(componentSource);
    if (decorated?.className === componentTarget.className) {
      return failed(
        'COMPONENT_NOT_FOUND',
        `The route CLI requires a Craft component with an inferred dependency contract; ${componentTarget.className} is an Angular-decorated class. Convert it to craftComponent first.`,
      );
    }
    touched.add(componentTarget.filePath);
  }

  const plan: RouteCommandPlan = {
    action: 'add',
    summary: options.redirectTo
      ? `Add redirect ${routePath} -> ${options.redirectTo}`
      : `Add component route ${routePath}`,
    files: [...touched],
  };
  printPlan(plan, options.log ?? console.log, options.json === true);
  if (!(await shouldContinue(options, plan))) {
    return { changedFiles: [], diagnostics, exitCode: 0, plan };
  }
  if (options.dryRun) {
    return { changedFiles: [], diagnostics, exitCode: 0, plan };
  }

  const oxlintBaseline =
    options.validate === false
      ? new Set<string>()
      : await captureRouteOxlintBaseline(rootDir, sourceRoot, plan.files);

  const targetCollection = ensureFeatureCollection(
    project,
    featureDecision,
    parent.collection,
  );
  if (hasRoutePath(targetCollection.routes, featureDecision.localRoutePath)) {
    if (
      routeMatchesRequest(
        targetCollection.routes,
        featureDecision.localRoutePath,
        options,
        componentTarget,
        targetCollection.sourceFile.getFilePath(),
      )
    ) {
      return { changedFiles: [], diagnostics: [], exitCode: 0, plan };
    }
    return resultFromDiagnostics(
      [
        {
          code: 'DUPLICATE_ROUTE',
          message: `Route ${featureDecision.localRoutePath || '<root>'} already exists in ${targetCollection.routesName}.`,
          filePath: targetCollection.sourceFile.getFilePath(),
          routePath,
        },
      ],
      plan,
    );
  }

  // From here on the files are edited, and nodes read before an edit are
  // forgotten: only the file and the names of a collection stay usable.
  const targetFile = targetCollection.sourceFile;
  const style = sourceStyle(targetFile);
  if (options.redirectTo) {
    insertRoute(
      targetFile,
      targetCollection.routes,
      `{ path: ${quoted(featureDecision.localRoutePath, style)}, redirectTo: ${quoted(
        options.redirectTo,
        style,
      )}, pathMatch: ${quoted('full', style)} }`,
    );
  } else if (componentTarget) {
    const moduleSpecifier = relativeModuleSpecifier(
      targetFile.getFilePath(),
      componentTarget.filePath,
    );
    insertRoute(
      targetFile,
      targetCollection.routes,
      [
        `craftRoute(${quoted(featureDecision.localRoutePath, style)}, {`,
        `${style.indent}...loadCraftComponent(({ withRetry }: CraftRouteLazyLoadHelpers) => withRetry(import(${quoted(
          moduleSpecifier,
          style,
        )})).then((m) => m.${componentTarget.className})),`,
        '})',
      ].join('\n'),
    );
    ensureImport(targetFile, 'craftRoute');
    ensureImport(targetFile, 'loadCraftComponent', '@craft-ts/component');
    ensureTypeImport(targetFile, 'CraftRouteLazyLoadHelpers');
  }

  ensureCollectionBookkeeping(targetCollection);
  if (featureDecision.parentMount) {
    ensureParentMount(
      parent.collection,
      featureDecision.parentMount,
      targetCollection,
    );
    ensureCollectionBookkeeping(parent.collection);
  }
  listNewRoutePaths(project, sourceRoot, pathList, declaredBefore);

  const changedFiles = [...touched].filter((filePath) =>
    sourceChanged(project, initialTexts, filePath),
  );
  return saveAndValidate({
    project,
    changedFiles,
    fileSystem,
    plan,
    validate:
      options.validate === false
        ? undefined
        : () =>
            validateRouteChangedFiles(
              rootDir,
              sourceRoot,
              tsConfigFilePath,
              changedFiles,
              oxlintBaseline,
            ),
  });
}

export async function runRouteSplit(
  options: RouteSplitOptions,
): Promise<RouteCommandResult> {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const fileSystem = options.fileSystem ?? nodeRouteFileSystem;
  const { project, tsConfigFilePath, sourceRoot } = createRouteProject(
    rootDir,
    options.project,
    fileSystem,
  );
  const initialTexts = snapshotProject(project);
  const collections = discoverRouteCollections(project, sourceRoot);
  const parent = resolveParentCollection(
    collections,
    options.parent,
    `/${options.prefix}`,
    rootDir,
  );
  if ('diagnostic' in parent) return resultFromDiagnostics([parent.diagnostic]);

  const prefix = normalizeRoutePath(options.prefix).slice(1);
  const targetFilePath = resolveFromRoot(options.target, rootDir);
  if (fileSystem.exists(targetFilePath)) {
    return failed(
      'TARGET_EXISTS',
      `Split target already exists: ${targetFilePath}`,
    );
  }
  const matches = parent.collection.routes.getElements().filter((element) => {
    const path = readRoutePath(element);
    return path === prefix || path?.startsWith(`${prefix}/`);
  });
  if (matches.length === 0) {
    return failed(
      'NO_MATCHING_ROUTES',
      `No statically analyzable route starts with ${prefix} in ${parent.collection.routesName}.`,
    );
  }
  const localDependencies = findLocalDependencies(
    parent.collection.sourceFile,
    matches,
  );
  if (localDependencies.length > 0) {
    return resultFromDiagnostics(
      localDependencies.map((name) => ({
        code: 'LOCAL_DEPENDENCY',
        message: `Cannot move routes using local declaration ${name}; extract or import it first.`,
        filePath: parent.collection.sourceFile.getFilePath(),
      })),
    );
  }

  const collectionName = collectionNameFromFile(targetFilePath);
  const helperRenames = deriveMovedHelperRenames(
    parent.collection,
    matches,
    prefix,
    collectionName,
  );
  const helperConsumers = findHelperConsumers(
    project,
    parent.collection.sourceFile,
    helperRenames,
  );

  const pathList = findRoutePathList(collections);
  const declaredBefore = readDeclaredRoutePaths(project, sourceRoot, pathList);

  const plan: RouteCommandPlan = {
    action: 'split',
    summary: `Move ${matches.length} route(s) under ${prefix} to ${targetFilePath}`,
    files: [
      ...new Set([
        parent.collection.sourceFile.getFilePath(),
        targetFilePath,
        ...helperConsumers.map((sourceFile) => sourceFile.getFilePath()),
        ...(pathList ? [pathList.collection.sourceFile.getFilePath()] : []),
      ]),
    ],
  };
  printPlan(plan, options.log ?? console.log, options.json === true);
  if (!(await shouldContinue(options, plan))) {
    return { changedFiles: [], diagnostics: [], exitCode: 0, plan };
  }
  if (options.dryRun) {
    return { changedFiles: [], diagnostics: [], exitCode: 0, plan };
  }

  const oxlintBaseline =
    options.validate === false
      ? new Set<string>()
      : await captureRouteOxlintBaseline(rootDir, sourceRoot, plan.files);

  const routesName = `${uncapitalize(toPascalCase(collectionName))}Routes`;
  const movedText = matches.map((element) =>
    rewriteMovedRouteText(element.getText(), prefix),
  );
  const imports = parent.collection.sourceFile
    .getImportDeclarations()
    .map((declaration) => declaration.getText())
    .join('\n');
  const context = readCascadeContext(parent.collection);
  const target = project.createSourceFile(
    targetFilePath,
    `${imports}\n\nexport const { ${routesName} } = craftRoutes(${quote(collectionName)}, [\n${movedText
      .map((text) => `  ${text}`)
      .join(',\n')}\n]).withParent<ParentRoutes<${quote(prefix)}>>();\n\n` +
      `assertExhaustiveRouteExceptions(${routesName});\n\n` +
      `type _Check${toPascalCase(collectionName)}DI = ValidateCascadeRoutesFile<${
        context.names
      }, ${context.values}, typeof ${routesName}>;\n` +
      `type _CanRun${toPascalCase(collectionName)} = CanRun<_Check${toPascalCase(
        collectionName,
      )}DI>;\n`,
    { overwrite: false },
  );
  rewriteRelativeSpecifiers(target, parent.collection.sourceFile.getFilePath());
  ensureImport(target, 'craftRoutes');
  ensureImport(target, 'assertExhaustiveRouteExceptions');
  ensureTypeImport(target, 'ParentRoutes');
  ensureTypeImport(target, 'ValidateCascadeRoutesFile');
  ensureTypeImport(target, 'CanRun');
  rewireMovedHelpers(project, parent.collection, target, helperRenames);
  if (matches.some((element) => element.getText().includes('loadChildren'))) {
    ensureChildMountCheck(target, routesName);
  }

  const insertionIndex = Math.min(
    ...matches.map((element) =>
      parent.collection.routes.getElements().indexOf(element),
    ),
  );
  const yieldHeader = readRequireYieldHeader(parent.collection.sourceFile);
  const movedNames = new Set(matches.flatMap(readIdentifiers));
  const matchedIndexes = matches
    .map((element) => parent.collection.routes.getElements().indexOf(element))
    .sort((a, b) => b - a);
  for (const index of matchedIndexes)
    parent.collection.routes.removeElement(index);
  const moduleSpecifier = relativeModuleSpecifier(
    parent.collection.sourceFile.getFilePath(),
    targetFilePath,
  );
  parent.collection.routes.insertElement(
    insertionIndex,
    `{ path: ${quote(prefix)}, loadChildren: ({ withRetry }) => withRetry(import(${quote(
      moduleSpecifier,
    )})).then((m) => m.${routesName}) }`,
  );
  removeUnusedImports(parent.collection.sourceFile, movedNames);
  ensureCollectionBookkeeping(parent.collection);
  ensureChildMountCheck(
    parent.collection.sourceFile,
    parent.collection.routesName,
  );
  listNewRoutePaths(project, sourceRoot, pathList, declaredBefore);
  target.organizeImports();
  target.formatText();
  if (yieldHeader && hasSilentGenerator(target)) {
    target.insertText(0, `${yieldHeader}\n`);
  }
  parent.collection.sourceFile.formatText();

  const changedFiles = [...new Set(plan.files)].filter((filePath) =>
    sourceChanged(project, initialTexts, filePath),
  );
  return saveAndValidate({
    project,
    changedFiles,
    fileSystem,
    plan,
    validate:
      options.validate === false
        ? undefined
        : () =>
            validateRouteChangedFiles(
              rootDir,
              sourceRoot,
              tsConfigFilePath,
              changedFiles,
              oxlintBaseline,
            ),
  });
}

/** A command that fails leaves the files as it found them. */
async function saveAndValidate({
  project,
  changedFiles,
  fileSystem,
  plan,
  validate,
}: {
  project: Project;
  changedFiles: string[];
  fileSystem: RouteFileSystem;
  plan: RouteCommandPlan;
  validate: (() => Promise<RouteCommandDiagnostic[]>) | undefined;
}): Promise<RouteCommandResult> {
  const previous = new Map(
    changedFiles.map((filePath) => [filePath, fileSystem.read(filePath)]),
  );
  const restore = async () => {
    for (const [filePath, content] of previous) {
      if (content === undefined) await fileSystem.remove?.(filePath);
      else await fileSystem.write(filePath, content);
    }
  };
  let diagnostics: RouteCommandDiagnostic[];
  try {
    await saveFiles(project, changedFiles, fileSystem);
    diagnostics = validate ? await validate() : [];
  } catch (error) {
    await restore();
    throw error;
  }
  if (diagnostics.length === 0) {
    return { changedFiles, diagnostics, exitCode: 0, plan };
  }
  await restore();
  return {
    changedFiles: [],
    diagnostics: diagnostics.map((diagnostic) => ({
      ...diagnostic,
      message: `${diagnostic.message}\nNo file was changed.`,
    })),
    exitCode: 1,
    plan,
  };
}

export function discoverRouteCollections(
  project: Project,
  rootDir = process.cwd(),
): RouteCollection[] {
  const result: RouteCollection[] = [];
  for (const sourceFile of project.getSourceFiles()) {
    if (
      !isInside(sourceFile.getFilePath(), rootDir) ||
      sourceFile.isDeclarationFile() ||
      /\.(?:spec|test)\.ts$/.test(sourceFile.getFilePath())
    )
      continue;
    for (const call of sourceFile.getDescendantsOfKind(
      SyntaxKind.CallExpression,
    )) {
      if (call.getExpression().getText() !== 'craftRoutes') continue;
      const routes = call.getArguments()[1];
      const nameArg = call.getArguments()[0];
      if (
        !Node.isArrayLiteralExpression(routes) ||
        !Node.isStringLiteral(nameArg)
      )
        continue;
      const declaration = call.getFirstAncestorByKind(
        SyntaxKind.VariableDeclaration,
      );
      if (declaration?.getVariableStatement()?.getParent() !== sourceFile)
        continue;
      const binding = declaration?.getNameNode();
      if (!binding || !Node.isObjectBindingPattern(binding)) continue;
      const expected = `${uncapitalize(toPascalCase(nameArg.getLiteralValue()))}Routes`;
      const routeBinding =
        binding
          .getElements()
          .find(
            (element) =>
              (element.getPropertyNameNode()?.getText() ??
                element.getName()) === expected,
          ) ??
        binding
          .getElements()
          .filter((element) =>
            (
              element.getPropertyNameNode()?.getText() ?? element.getName()
            ).endsWith('Routes'),
          )[0];
      if (!routeBinding) continue;
      result.push({
        collectionName: nameArg.getLiteralValue(),
        routesName: routeBinding.getName(),
        sourceFile,
        call,
        routes,
      });
    }
  }
  return result;
}

export function listRouteCollections(
  rootDir = process.cwd(),
  projectOption?: string,
  fileSystem: RouteFileSystem = nodeRouteFileSystem,
): Array<{ filePath: string; collectionName: string; routesName: string }> {
  const absoluteRoot = resolve(rootDir);
  const { project, sourceRoot } = createRouteProject(
    absoluteRoot,
    projectOption,
    fileSystem,
  );
  return discoverRouteCollections(project, sourceRoot).map((collection) => ({
    filePath: collection.sourceFile.getFilePath(),
    collectionName: collection.collectionName,
    routesName: collection.routesName,
  }));
}

export function listAngularProjects(rootDir = process.cwd()): string[] {
  const absoluteRoot = resolve(rootDir);
  return findTsConfigApps(absoluteRoot, nodeRouteFileSystem).map((filePath) =>
    relative(absoluteRoot, dirname(filePath)).replace(/\\/g, '/'),
  );
}

function createRouteProject(
  rootDir: string,
  projectOption: string | undefined,
  fileSystem: RouteFileSystem,
) {
  const tsConfigFilePath = resolveTsConfig(rootDir, projectOption, fileSystem);
  const sourceRoot =
    basename(tsConfigFilePath) === 'tsconfig.app.json'
      ? dirname(tsConfigFilePath)
      : rootDir;
  const project =
    fileSystem === nodeRouteFileSystem && fileSystem.exists(tsConfigFilePath)
      ? new Project({ tsConfigFilePath })
      : new Project({
          compilerOptions: {
            module: ts.ModuleKind.Preserve,
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            target: ts.ScriptTarget.ES2022,
          },
        });
  if (fileSystem === nodeRouteFileSystem) {
    project.addSourceFilesAtPaths([
      join(sourceRoot, '**/*.ts'),
      `!${join(sourceRoot, '**/node_modules/**')}`,
      `!${join(sourceRoot, '**/dist/**')}`,
      `!${join(sourceRoot, '**/.angular/**')}`,
    ]);
  } else {
    for (const filePath of fileSystem
      .listFiles(sourceRoot)
      .filter((filePath) => filePath.endsWith('.ts'))) {
      const text = fileSystem.read(filePath);
      if (text !== undefined) {
        project.createSourceFile(filePath, text, { overwrite: true });
      }
    }
  }
  project.manipulationSettings.set({ quoteKind: QuoteKind.Single });
  return { project, tsConfigFilePath, sourceRoot };
}

function resolveTsConfig(
  rootDir: string,
  projectOption: string | undefined,
  fileSystem: RouteFileSystem,
): string {
  if (projectOption) {
    const direct = resolve(rootDir, projectOption);
    if (fileSystem.exists(direct) && direct.endsWith('.json')) return direct;
    for (const candidate of [
      join(direct, 'tsconfig.app.json'),
      join(rootDir, 'apps', projectOption, 'tsconfig.app.json'),
      join(rootDir, 'projects', projectOption, 'tsconfig.app.json'),
    ]) {
      if (fileSystem.exists(candidate)) return candidate;
    }
  }
  const detected = findTsConfigApps(rootDir, fileSystem);
  if (detected.length === 1) return detected[0];
  for (const candidate of [
    join(rootDir, 'tsconfig.app.json'),
    join(rootDir, 'tsconfig.json'),
  ]) {
    if (fileSystem.exists(candidate)) return candidate;
  }
  return join(rootDir, 'tsconfig.json');
}

function findTsConfigApps(
  rootDir: string,
  fileSystem: RouteFileSystem,
): string[] {
  return fileSystem
    .listFiles(rootDir)
    .filter((filePath) => basename(filePath) === 'tsconfig.app.json')
    .sort();
}

function resolveParentCollection(
  collections: RouteCollection[],
  parentOption: string | undefined,
  routePath: string,
  rootDir: string,
): { collection: RouteCollection } | { diagnostic: RouteCommandDiagnostic } {
  if (parentOption) {
    const [filePart, collectionPart] = parentOption.split('#');
    const filePath = resolveFromRoot(filePart, rootDir);
    const matches = collections.filter(
      (collection) =>
        resolve(collection.sourceFile.getFilePath()) === resolve(filePath) &&
        (!collectionPart ||
          collection.routesName === collectionPart ||
          collection.collectionName === collectionPart),
    );
    if (matches.length === 1) return { collection: matches[0] };
    return {
      diagnostic: {
        code: 'PARENT_NOT_FOUND',
        message: `Cannot resolve parent collection ${parentOption}.`,
        filePath,
      },
    };
  }

  const first = routePath.slice(1).split('/')[0];
  const featureMatches = collections.filter((collection) =>
    [
      collection.collectionName,
      basename(collection.sourceFile.getFilePath(), '.routes.ts'),
    ]
      .map((value) => value.toLowerCase())
      .includes(first.toLowerCase()),
  );
  if (featureMatches.length === 1) return { collection: featureMatches[0] };
  const roots = collections.filter((collection) =>
    /(?:^|[/\\])app\.routes\.ts$/.test(collection.sourceFile.getFilePath()),
  );
  if (roots.length === 1) return { collection: roots[0] };
  if (collections.length === 1) return { collection: collections[0] };
  return {
    diagnostic: {
      code: 'AMBIGUOUS_PARENT',
      message: `Found ${collections.length} craftRoutes collections; pass --parent <file#collection>.`,
    },
  };
}

function decideFeatureTarget(
  project: Project,
  collections: RouteCollection[],
  parent: RouteCollection,
  options: RouteAddOptions,
  segments: string[],
  rootDir: string,
) {
  if (options.featureFile) {
    return {
      targetFilePath: resolveFromRoot(options.featureFile, rootDir),
      localRoutePath: segments.slice(1).join('/'),
      parentMount: segments[0],
      collectionName: collectionNameFromFile(options.featureFile),
    };
  }
  if (options.redirectTo) {
    const parentIsFeature =
      parent.collectionName.toLowerCase() === segments[0].toLowerCase();
    return {
      targetFilePath: parent.sourceFile.getFilePath(),
      localRoutePath: parentIsFeature
        ? segments.slice(1).join('/')
        : segments.join('/'),
      collectionName: parent.collectionName,
    };
  }
  if (options.parent) {
    return {
      targetFilePath: parent.sourceFile.getFilePath(),
      localRoutePath: segments.join('/'),
      collectionName: parent.collectionName,
    };
  }
  if (parent.collectionName.toLowerCase() === segments[0].toLowerCase()) {
    return {
      targetFilePath: parent.sourceFile.getFilePath(),
      localRoutePath: segments.slice(1).join('/'),
      collectionName: parent.collectionName,
    };
  }
  const existingFeature = collections.find(
    (collection) =>
      collection !== parent &&
      collection.collectionName.toLowerCase() === segments[0].toLowerCase(),
  );
  if (existingFeature) {
    return {
      targetFilePath: existingFeature.sourceFile.getFilePath(),
      localRoutePath: segments.slice(1).join('/'),
      collectionName: existingFeature.collectionName,
    };
  }
  const targetFilePath = join(
    dirname(parent.sourceFile.getFilePath()),
    segments[0],
    `${segments[0]}.routes.ts`,
  );
  return {
    targetFilePath,
    localRoutePath: segments.slice(1).join('/'),
    parentMount: segments[0],
    collectionName: segments[0],
  };
}

function ensureFeatureCollection(
  project: Project,
  decision: ReturnType<typeof decideFeatureTarget>,
  parent: RouteCollection,
): RouteCollection {
  const existing = discoverRouteCollections(
    project,
    dirname(decision.targetFilePath),
  ).find(
    (collection) =>
      resolve(collection.sourceFile.getFilePath()) ===
      resolve(decision.targetFilePath),
  );
  if (existing) return existing;
  const routesName = `${uncapitalize(toPascalCase(decision.collectionName))}Routes`;
  const context = readCascadeContext(parent);
  const parentSuffix = decision.parentMount
    ? `.withParent<ParentRoutes<${quote(decision.parentMount)}>>()`
    : '';
  const sourceFile = project.createSourceFile(
    decision.targetFilePath,
    `import { assertExhaustiveRouteExceptions, craftRoutes, type CanRun, type ParentRoutes, type ValidateCascadeRoutesFile } from '@craft-ts/core';\n` +
      `\n` +
      `export const { ${routesName} } = craftRoutes(${quote(
        decision.collectionName,
      )}, [])${parentSuffix};\n\n` +
      `assertExhaustiveRouteExceptions(${routesName});\n\n` +
      `type _Check${toPascalCase(
        decision.collectionName,
      )}DI = ValidateCascadeRoutesFile<${context.names}, ${context.values}, typeof ${routesName}>;\n` +
      `type _CanRun${toPascalCase(decision.collectionName)} = CanRun<_Check${toPascalCase(
        decision.collectionName,
      )}DI>;\n`,
    { overwrite: false },
  );
  const created = discoverRouteCollections(
    project,
    dirname(decision.targetFilePath),
  ).find((collection) => collection.sourceFile === sourceFile);
  if (!created)
    throw new Error(`Could not create route collection ${routesName}.`);
  return created;
}

function ensureParentMount(
  parent: RouteCollection,
  mountPath: string,
  child: RouteCollection,
): void {
  const routes = currentRoutes(parent);
  const alreadyMounted = routes
    .getElements()
    .some(
      (element) =>
        readRoutePath(element) === mountPath &&
        element.getText().includes('loadChildren'),
    );
  if (!alreadyMounted) {
    const moduleSpecifier = relativeModuleSpecifier(
      parent.sourceFile.getFilePath(),
      child.sourceFile.getFilePath(),
    );
    const style = sourceStyle(parent.sourceFile);
    insertRoute(
      parent.sourceFile,
      routes,
      `{ path: ${quoted(mountPath, style)}, loadChildren: ({ withRetry }) => withRetry(import(${quoted(
        moduleSpecifier,
        style,
      )})).then((m) => m.${child.routesName}) }`,
    );
  }
  ensureChildMountCheck(parent.sourceFile, parent.routesName);
}

/** A route after a catch-all is never reached: the new one goes before it. */
function insertRoute(
  sourceFile: SourceFile,
  routes: ArrayLiteralExpression,
  route: string,
): void {
  insertArrayElement(
    sourceFile,
    routes,
    route,
    routes.getElements().find((element) => readRoutePath(element) === '**'),
  );
}

/** The array of a collection, read again after the edits of its file. */
function currentRoutes(collection: RouteCollection): ArrayLiteralExpression {
  const current = discoverRouteCollections(
    collection.sourceFile.getProject(),
    dirname(collection.sourceFile.getFilePath()),
  ).find(
    (candidate) =>
      candidate.sourceFile === collection.sourceFile &&
      candidate.routesName === collection.routesName,
  );
  if (!current)
    throw new Error(`Lost route collection ${collection.routesName}.`);
  return current.routes;
}

function ensureChildMountCheck(
  sourceFile: SourceFile,
  routesName: string,
): void {
  ensureImport(sourceFile, 'assertChildRouteMounts');
  if (!hasCall(sourceFile, 'assertChildRouteMounts', routesName)) {
    appendStatements(sourceFile, [`assertChildRouteMounts(${routesName});`]);
  }
}

/**
 * The file header silencing `require-yield`: a route exception handler has to be
 * a generator, even a synchronous one with nothing to yield.
 */
function readRequireYieldHeader(sourceFile: SourceFile): string | undefined {
  return sourceFile
    .getStatements()[0]
    ?.getLeadingCommentRanges()
    .map((range) => range.getText())
    .find((comment) =>
      /^\/\*\s*(?:oxlint|eslint)-disable\s(?:(?!--)[^])*\brequire-yield\b/.test(
        comment,
      ),
    );
}

/** Whether `require-yield` reports a generator: a body, and nothing yielded. */
function hasSilentGenerator(sourceFile: SourceFile): boolean {
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.FunctionExpression)
    .filter((fn) => fn.isGenerator())
    .some((fn) => {
      const body = fn.getBody().asKindOrThrow(SyntaxKind.Block);
      return (
        body.getStatements().length > 0 &&
        // A yield of a nested function does not count for this one.
        !body
          .getDescendantsOfKind(SyntaxKind.YieldExpression)
          .some(
            (expression) =>
              expression.getFirstAncestor(
                (node) =>
                  Node.isFunctionLikeDeclaration(node) ||
                  Node.isFunctionExpression(node),
              ) === fn,
          )
      );
    });
}

function ensureCollectionBookkeeping(collection: RouteCollection): void {
  ensureImport(collection.sourceFile, 'assertExhaustiveRouteExceptions');
  if (
    !hasCall(
      collection.sourceFile,
      'assertExhaustiveRouteExceptions',
      collection.routesName,
    )
  ) {
    appendStatements(collection.sourceFile, [
      `assertExhaustiveRouteExceptions(${collection.routesName});`,
    ]);
  }
  if (!hasCascadeCheck(collection)) {
    ensureTypeImport(collection.sourceFile, 'ValidateCascadeRoutesFile');
    ensureTypeImport(collection.sourceFile, 'CanRun');
    const suffix = toPascalCase(collection.collectionName);
    appendStatements(collection.sourceFile, [
      `type _Check${suffix}DI = ValidateCascadeRoutesFile<${ROUTER_NAMES}, never, typeof ${collection.routesName}>;`,
      `type _CanRun${suffix} = CanRun<_Check${suffix}DI>;`,
    ]);
  }
}

function hasCascadeCheck(collection: RouteCollection): boolean {
  return collection.sourceFile.getTypeAliases().some((alias) => {
    const type = alias.getTypeNode();
    return (
      Node.isTypeReference(type) &&
      type.getTypeName().getText() === 'ValidateCascadeRoutesFile' &&
      type.getTypeArguments()[2]?.getText() ===
        `typeof ${collection.routesName}`
    );
  });
}

function readCascadeContext(collection: RouteCollection): {
  names: string;
  values: string;
} {
  for (const alias of collection.sourceFile.getTypeAliases()) {
    const type = alias.getTypeNode();
    if (!Node.isTypeReference(type)) continue;
    if (type.getTypeName().getText() !== 'ValidateCascadeRoutesFile') continue;
    const args = type.getTypeArguments();
    if (args[2]?.getText() !== `typeof ${collection.routesName}`) continue;
    return {
      names: args[0]?.getText() ?? ROUTER_NAMES,
      values: args[1]?.getText() ?? 'never',
    };
  }
  return { names: ROUTER_NAMES, values: 'never' };
}

type RoutePathList = {
  collection: RouteCollection;
};

/**
 * The hand-written list of registered paths: the `<Name>RoutePath` union beside
 * the root collection. A registry inferred from `META_PATHS` has none.
 */
function findRoutePathList(
  collections: RouteCollection[],
): RoutePathList | undefined {
  for (const collection of collections) {
    const { sourceFile } = collection;
    const registry = sourceFile
      .getDescendantsOfKind(SyntaxKind.InterfaceDeclaration)
      .find((item) => item.getName() === 'CraftRouterRoutesRegistry');
    if (!registry || registry.getText().includes('META_PATHS')) continue;
    const alias = sourceFile.getTypeAlias(
      `${toPascalCase(collection.collectionName)}RoutePath`,
    );
    if (alias && readPathUnion(alias)) return { collection };
  }
  return undefined;
}

/** The members of a union of string literals, `undefined` for any other type. */
function readPathUnion(alias: TypeAliasDeclaration): string[] | undefined {
  const type = alias.getTypeNode();
  if (!type) return undefined;
  const members = Node.isUnionTypeNode(type) ? type.getTypeNodes() : [type];
  const paths: string[] = [];
  for (const member of members) {
    const literal = Node.isLiteralTypeNode(member) && member.getLiteral();
    if (!literal || !Node.isStringLiteral(literal)) return undefined;
    paths.push(literal.getLiteralValue());
  }
  return paths;
}

/** Full paths of the root collection and of every collection it lazy loads. */
function readDeclaredRoutePaths(
  project: Project,
  sourceRoot: string,
  pathList: RoutePathList | undefined,
): string[] {
  if (!pathList) return [];
  const collections = discoverRouteCollections(project, sourceRoot);
  const root = collections.find(
    (collection) =>
      collection.sourceFile === pathList.collection.sourceFile &&
      collection.collectionName === pathList.collection.collectionName,
  );
  const paths: string[] = [];
  const visit = (
    collection: RouteCollection,
    prefix: string,
    seen: Set<RouteCollection>,
  ): void => {
    for (const element of collection.routes.getElements()) {
      const local = readRoutePath(element);
      if (local === undefined) continue;
      const path = prefix && local ? `${prefix}/${local}` : prefix || local;
      paths.push(path);
      const child = findLoadedCollection(collections, collection, element);
      if (child && !seen.has(child)) {
        visit(child, path, new Set([...seen, child]));
      }
    }
  };
  if (root) visit(root, '', new Set([root]));
  return [...new Set(paths)];
}

function findLoadedCollection(
  collections: RouteCollection[],
  parent: RouteCollection,
  element: Node,
): RouteCollection | undefined {
  const loader = getRouteDefinition(element)?.getProperty('loadChildren');
  if (!loader) return undefined;
  const specifier = /\bimport\(\s*['"](\.[^'"]*)['"]/.exec(
    loader.getText(),
  )?.[1];
  const exportName = /=>\s*\w+\.(\w+)\s*\)/.exec(loader.getText())?.[1];
  if (!specifier) return undefined;
  const base = resolve(dirname(parent.sourceFile.getFilePath()), specifier);
  const files = [base, `${base}.ts`, join(base, 'index.ts')];
  const loaded = collections.filter((collection) =>
    files.includes(resolve(collection.sourceFile.getFilePath())),
  );
  return (
    loaded.find((collection) => collection.routesName === exportName) ??
    loaded[0]
  );
}

/** Adds to the list the paths this command introduced, and no other one. */
function listNewRoutePaths(
  project: Project,
  sourceRoot: string,
  pathList: RoutePathList | undefined,
  declaredBefore: string[],
): void {
  if (!pathList) return;
  // The alias held by `pathList` may have been forgotten by an edit of its file.
  const { sourceFile, collectionName } = pathList.collection;
  const alias = sourceFile.getTypeAliasOrThrow(
    `${toPascalCase(collectionName)}RoutePath`,
  );
  const listed = readPathUnion(alias) ?? [];
  const added = readDeclaredRoutePaths(project, sourceRoot, pathList).filter(
    (path) => !declaredBefore.includes(path) && !listed.includes(path),
  );
  if (added.length === 0) return;
  appendUnionMembers(sourceFile, alias, added);
}

function parseComponentTarget(
  value: string,
  rootDir: string,
): ComponentTarget | undefined {
  const separator = value.lastIndexOf('#');
  if (separator <= 0 || separator === value.length - 1) return undefined;
  return {
    filePath: resolveFromRoot(value.slice(0, separator), rootDir),
    className: value.slice(separator + 1),
  };
}

function hasRoutePath(routes: ArrayLiteralExpression, path: string): boolean {
  return routes
    .getElements()
    .some((element) => readRoutePath(element) === path);
}

function routeMatchesRequest(
  routes: ArrayLiteralExpression,
  path: string,
  options: RouteAddOptions,
  component: ComponentTarget | undefined,
  routesFilePath: string,
): boolean {
  const element = routes
    .getElements()
    .find((candidate) => readRoutePath(candidate) === path);
  if (!element) return false;
  const text = element.getText();
  if (options.redirectTo) {
    return (
      text.includes(`redirectTo: ${quote(options.redirectTo)}`) ||
      text.includes(`redirectTo: "${options.redirectTo}"`)
    );
  }
  if (!component) return false;
  const moduleSpecifier = relativeModuleSpecifier(
    routesFilePath,
    component.filePath,
  );
  return text.includes('loadCraftComponent') && text.includes(moduleSpecifier);
}

function readRoutePath(node: Node): string | undefined {
  if (
    Node.isCallExpression(node) &&
    node.getExpression().getText() === 'craftRoute'
  ) {
    const arg = node.getArguments()[0];
    return Node.isStringLiteral(arg) ? arg.getLiteralValue() : undefined;
  }
  if (!Node.isObjectLiteralExpression(node)) return undefined;
  const property = node.getProperty('path');
  if (!Node.isPropertyAssignment(property)) return undefined;
  const initializer = property.getInitializer();
  return Node.isStringLiteral(initializer)
    ? initializer.getLiteralValue()
    : undefined;
}

function rewriteMovedRouteText(text: string, prefix: string): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text
    .replace(new RegExp(`(craftRoute\\(\\s*['"])${escaped}(?:/)?`), '$1')
    .replace(new RegExp(`(path\\s*:\\s*['"])${escaped}(?:/)?`), '$1');
}

function deriveMovedHelperRenames(
  parent: RouteCollection,
  nodes: Node[],
  prefix: string,
  childCollectionName: string,
): Map<string, string> {
  const parentName = toPascalCase(parent.collectionName);
  const childName = toPascalCase(childCollectionName);
  const candidates = new Map<string, string>();
  for (const node of nodes) {
    const originalPath = readRoutePath(node);
    if (originalPath === undefined) continue;
    const childPath =
      originalPath === prefix ? '' : originalPath.slice(prefix.length + 1);
    for (const segment of originalPath.split('/')) {
      if (!segment.startsWith(':')) continue;
      const param = segment.slice(1).replace(/\?$/, '');
      candidates.set(
        `${parentName}${toPascalCase(param)}Params`,
        `${childName}${toPascalCase(param)}Params`,
      );
    }
    const definition = getRouteDefinition(node);
    if (!definition) continue;
    const parentBase = routeBaseServiceName(originalPath);
    const childBase = routeBaseServiceName(childPath);
    for (const [property, suffix] of [
      ['data', 'Data'],
      ['withLoaderViewTransitionImage', 'ViewTransition'],
    ] as const) {
      if (!definition.getProperty(property)) continue;
      candidates.set(
        `inject${parentName}${parentBase}${suffix}`,
        `inject${childName}${childBase}${suffix}`,
      );
    }
    if (
      definition.getProperty('canActivate') ||
      definition.getProperty('canMatch')
    ) {
      candidates.set(
        `inject${parentName}${parentBase}GuardedData`,
        `inject${childName}${childBase}GuardedData`,
      );
    }
  }

  const declaration = parent.call.getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  const binding = declaration?.getNameNode();
  if (!binding || !Node.isObjectBindingPattern(binding)) return new Map();
  const exportedBindings = new Set(
    binding
      .getElements()
      .map(
        (element) =>
          element.getPropertyNameNode()?.getText() ?? element.getName(),
      ),
  );
  return new Map(
    [...candidates].filter(([oldName]) => exportedBindings.has(oldName)),
  );
}

function getRouteDefinition(node: Node) {
  if (Node.isObjectLiteralExpression(node)) return node;
  if (
    Node.isCallExpression(node) &&
    node.getExpression().getText() === 'craftRoute'
  ) {
    const definition = node.getArguments()[1];
    return Node.isObjectLiteralExpression(definition) ? definition : undefined;
  }
  return undefined;
}

function routeBaseServiceName(path: string): string {
  if (!path) return 'Root';
  return path
    .split('/')
    .map((segment) => {
      if (segment === '**') return 'Wildcard';
      return toPascalCase(segment.replace(/^:/, '').replace(/\?$/, ''));
    })
    .join('');
}

function findHelperConsumers(
  project: Project,
  parentFile: SourceFile,
  renames: Map<string, string>,
): SourceFile[] {
  if (renames.size === 0) return [];
  return project.getSourceFiles().filter((sourceFile) =>
    sourceFile.getImportDeclarations().some((declaration) => {
      if (declaration.getModuleSpecifierSourceFile() !== parentFile)
        return false;
      return declaration
        .getNamedImports()
        .some((namedImport) => renames.has(namedImport.getName()));
    }),
  );
}

function rewireMovedHelpers(
  project: Project,
  parent: RouteCollection,
  target: SourceFile,
  renames: Map<string, string>,
): void {
  if (renames.size === 0) return;
  const parentDeclaration = parent.call.getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  const parentBinding = parentDeclaration?.getNameNode();
  const targetDeclaration = target
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .find((call) => call.getExpression().getText() === 'craftRoutes')
    ?.getFirstAncestorByKind(SyntaxKind.VariableDeclaration);
  const targetBinding = targetDeclaration?.getNameNode();
  if (
    !parentBinding ||
    !Node.isObjectBindingPattern(parentBinding) ||
    !targetBinding ||
    !Node.isObjectBindingPattern(targetBinding)
  ) {
    return;
  }

  const oldNames = new Set(renames.keys());
  const parentElements = parentBinding
    .getElements()
    .filter(
      (element) =>
        !oldNames.has(
          element.getPropertyNameNode()?.getText() ?? element.getName(),
        ),
    )
    .map((element) => element.getText());
  parentBinding.replaceWithText(`{ ${parentElements.join(', ')} }`);

  const targetElements = targetBinding
    .getElements()
    .map((element) => element.getText());
  for (const newName of renames.values()) {
    if (!targetElements.includes(newName)) targetElements.push(newName);
  }
  targetBinding.replaceWithText(`{ ${targetElements.join(', ')} }`);

  for (const sourceFile of project.getSourceFiles()) {
    for (const declaration of [...sourceFile.getImportDeclarations()]) {
      if (declaration.getModuleSpecifierSourceFile() !== parent.sourceFile)
        continue;
      for (const namedImport of [...declaration.getNamedImports()]) {
        const newName = renames.get(namedImport.getName());
        if (!newName) continue;
        const localName =
          namedImport.getAliasNode()?.getText() ?? namedImport.getName();
        let targetImport = sourceFile
          .getImportDeclarations()
          .find(
            (candidate) => candidate.getModuleSpecifierSourceFile() === target,
          );
        if (!targetImport) {
          targetImport = sourceFile.addImportDeclaration({
            moduleSpecifier: relativeModuleSpecifier(
              sourceFile.getFilePath(),
              target.getFilePath(),
            ),
          });
        }
        targetImport.addNamedImport({
          name: newName,
          alias: localName === newName ? undefined : localName,
        });
        namedImport.remove();
      }
      if (
        declaration.getNamedImports().length === 0 &&
        !declaration.getDefaultImport() &&
        !declaration.getNamespaceImport()
      ) {
        declaration.remove();
      }
    }
  }
}

function readIdentifiers(node: Node): string[] {
  return node
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .map((identifier) => identifier.getText());
}

/** Drops the named imports among `candidates` that the file no longer reads. */
function removeUnusedImports(
  sourceFile: SourceFile,
  candidates: ReadonlySet<string>,
): void {
  const used = new Set(
    sourceFile
      .getStatements()
      .filter((statement) => !Node.isImportDeclaration(statement))
      .flatMap(readIdentifiers),
  );
  for (const declaration of sourceFile.getImportDeclarations()) {
    const unused = declaration.getNamedImports().filter((specifier) => {
      const name = (
        specifier.getAliasNode() ?? specifier.getNameNode()
      ).getText();
      return candidates.has(name) && !used.has(name);
    });
    if (unused.length === 0) continue;
    const emptied =
      unused.length === declaration.getNamedImports().length &&
      !declaration.getDefaultImport() &&
      !declaration.getNamespaceImport();
    if (emptied) declaration.remove();
    else for (const specifier of unused) specifier.remove();
  }
}

function findLocalDependencies(
  sourceFile: SourceFile,
  nodes: Node[],
): string[] {
  const imported = new Set(
    sourceFile.getImportDeclarations().flatMap((declaration) => {
      const defaultImport = declaration.getDefaultImport();
      const namespaceImport = declaration.getNamespaceImport();
      return [
        ...declaration
          .getNamedImports()
          .map((item) => item.getAliasNode()?.getText() ?? item.getName()),
        ...(defaultImport ? [defaultImport.getText()] : []),
        ...(namespaceImport ? [namespaceImport.getText()] : []),
      ];
    }),
  );
  const locals = new Set([
    ...sourceFile
      .getVariableStatements()
      .flatMap((statement) => statement.getDeclarations())
      .map((declaration) => declaration.getName()),
    ...sourceFile
      .getFunctions()
      .map((declaration) => declaration.getName())
      .filter(Boolean),
    ...sourceFile.getEnums().map((declaration) => declaration.getName()),
    ...sourceFile.getTypeAliases().map((declaration) => declaration.getName()),
    ...sourceFile.getInterfaces().map((declaration) => declaration.getName()),
    ...sourceFile
      .getClasses()
      .map((declaration) => declaration.getName())
      .filter(Boolean),
  ] as string[]);
  const ignored = new Set([
    'craftRoute',
    'import',
    'm',
    'withRetry',
    'true',
    'false',
    'undefined',
  ]);
  const used = new Set(
    nodes.flatMap((node) =>
      node
        .getDescendantsOfKind(SyntaxKind.Identifier)
        .map((identifier) => identifier.getText()),
    ),
  );
  return [...used].filter(
    (name) => locals.has(name) && !imported.has(name) && !ignored.has(name),
  );
}

function rewriteRelativeSpecifiers(
  target: SourceFile,
  previousFilePath: string,
): void {
  for (const declaration of target.getImportDeclarations()) {
    const specifier = declaration.getModuleSpecifierValue();
    if (!specifier.startsWith('.')) continue;
    const absolute = resolve(dirname(previousFilePath), specifier);
    declaration.setModuleSpecifier(
      relativeModuleSpecifier(target.getFilePath(), absolute),
    );
  }
  for (const literal of target.getDescendantsOfKind(SyntaxKind.StringLiteral)) {
    const parent = literal.getParent();
    if (!literal.getLiteralValue().startsWith('.')) continue;
    if (
      Node.isCallExpression(parent) &&
      (parent.getExpression().getText() === 'import' ||
        parent.getExpression().getText() === 'require')
    ) {
      const absolute = resolve(
        dirname(previousFilePath),
        literal.getLiteralValue(),
      );
      literal.setLiteralValue(
        relativeModuleSpecifier(target.getFilePath(), absolute),
      );
    } else if (literal.getFirstAncestorByKind(SyntaxKind.ImportType)) {
      const absolute = resolve(
        dirname(previousFilePath),
        literal.getLiteralValue(),
      );
      literal.setLiteralValue(
        relativeModuleSpecifier(target.getFilePath(), absolute),
      );
    }
  }
}

function ensureImport(
  sourceFile: SourceFile,
  name: string,
  moduleSpecifier = '@craft-ts/core',
): void {
  const declarations = sourceFile
    .getImportDeclarations()
    .filter(
      (item) =>
        item.getModuleSpecifierValue() === moduleSpecifier &&
        !item.isTypeOnly(),
    );
  if (
    declarations.some((declaration) =>
      declaration.getNamedImports().some((item) => item.getName() === name),
    )
  ) {
    return;
  }
  addNamedImport(sourceFile, { name, isTypeOnly: false, moduleSpecifier });
}

function ensureTypeImport(
  sourceFile: SourceFile,
  name: string,
  moduleSpecifier = '@craft-ts/core',
): void {
  if (
    sourceFile
      .getImportDeclarations()
      .some(
        (item) =>
          item.getModuleSpecifierValue() === moduleSpecifier &&
          item.getNamedImports().some((named) => named.getName() === name),
      )
  ) {
    return;
  }
  addNamedImport(sourceFile, { name, isTypeOnly: true, moduleSpecifier });
}

function hasCall(
  sourceFile: SourceFile,
  functionName: string,
  argument: string,
): boolean {
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .some(
      (call) =>
        call.getExpression().getText() === functionName &&
        call.getArguments()[0]?.getText() === argument,
    );
}

async function saveFiles(
  project: Project,
  filePaths: string[],
  fileSystem: RouteFileSystem,
): Promise<void> {
  await Promise.all(
    [...new Set(filePaths)].map(async (filePath) => {
      const sourceFile = project.getSourceFile(filePath);
      if (sourceFile) {
        await fileSystem.write(filePath, sourceFile.getFullText());
      }
    }),
  );
}

function addSourceFileFromWorkspace(
  project: Project,
  filePath: string,
  fileSystem: RouteFileSystem,
): SourceFile | undefined {
  const existing = project.getSourceFile(filePath);
  if (existing) return existing;
  const text = fileSystem.read(filePath);
  return text === undefined
    ? undefined
    : project.createSourceFile(filePath, text, { overwrite: true });
}

function snapshotProject(project: Project): Map<string, string> {
  return new Map(
    project
      .getSourceFiles()
      .map((sourceFile) => [
        sourceFile.getFilePath(),
        sourceFile.getFullText(),
      ]),
  );
}

function sourceChanged(
  project: Project,
  initialTexts: Map<string, string>,
  filePath: string,
): boolean {
  const sourceFile = project.getSourceFile(filePath);
  return Boolean(
    sourceFile && initialTexts.get(filePath) !== sourceFile.getFullText(),
  );
}

export async function validateRouteChangedFiles(
  rootDir: string,
  sourceRoot: string,
  tsConfigFilePath: string,
  files: string[],
  oxlintBaseline: Set<string>,
  options: { skipTypeCheck?: boolean } = {},
): Promise<RouteCommandDiagnostic[]> {
  const diagnostics: RouteCommandDiagnostic[] = [];
  const oxlint = findLocalBinary(rootDir, 'oxlint');
  if (oxlint && files.length > 0) {
    const lint = await runOxlintJson(oxlint, ['--fix', ...files], sourceRoot);
    if (lint.failure) {
      diagnostics.push({
        code: 'VALIDATION_FAILED',
        message: `Oxlint failed after writing changes: ${lint.failure}`,
      });
    } else if (lint.failed) {
      const newMessages = lint.messages
        .filter(
          (message) =>
            !oxlintBaseline.has(oxlintFingerprint(sourceRoot, message)),
        )
        .map(
          (message) =>
            `${message.filePath}:${message.line ?? 0}:${message.column ?? 0} ${message.message}${message.ruleId ? ` (${message.ruleId})` : ''}`,
        );
      if (newMessages.length > 0) {
        diagnostics.push({
          code: 'VALIDATION_FAILED',
          message: `Oxlint failed after writing changes: ${newMessages.join('\n')}`,
        });
      }
    }
  }
  if (options.skipTypeCheck) return diagnostics;
  const ngc = findLocalBinary(rootDir, 'ngc');
  const tsc = findTypeChecker(rootDir);
  const typeChecker =
    basename(tsConfigFilePath) === 'tsconfig.app.json' && ngc ? ngc : tsc;
  if (typeChecker && existsSync(tsConfigFilePath)) {
    try {
      await execFileAsync(
        typeChecker,
        ['--project', tsConfigFilePath, '--noEmit'],
        {
          cwd: sourceRoot,
          maxBuffer: 20 * 1024 * 1024,
        },
      );
    } catch (error) {
      const detail = commandError(error);
      diagnostics.push({
        code: 'VALIDATION_FAILED',
        message: detail.includes('TS2589')
          ? `TypeScript hit TS2589 after writing changes. Keep the DI check and split the collection with loadChildren; rerun with --feature-file or a more specific --parent. ${detail}`
          : `TypeScript diagnostics failed after writing changes: ${detail}`,
      });
    }
  }
  return diagnostics;
}

export async function captureRouteOxlintBaseline(
  rootDir: string,
  sourceRoot: string,
  files: string[],
): Promise<Set<string>> {
  const oxlint = findLocalBinary(rootDir, 'oxlint');
  const existingFiles = files.filter((file) => existsSync(file));
  if (!oxlint || existingFiles.length === 0) return new Set();
  const lint = await runOxlintJson(oxlint, existingFiles, sourceRoot);
  if (lint.failure) return new Set();
  return new Set(
    lint.messages.map((message) => oxlintFingerprint(sourceRoot, message)),
  );
}

async function runOxlintJson(
  oxlint: string,
  args: string[],
  cwd: string,
): Promise<{
  failed: boolean;
  failure?: string;
  messages: OxlintMessage[];
}> {
  try {
    const { stdout } = await execFileAsync(
      oxlint,
      ['--format', 'json', '--no-error-on-unmatched-pattern', ...args],
      { cwd, maxBuffer: 20 * 1024 * 1024 },
    );
    return { failed: false, messages: parseOxlintReport(stdout) ?? [] };
  } catch (error) {
    const messages = parseOxlintReport(commandStdout(error));
    return messages
      ? { failed: true, messages }
      : { failed: true, failure: commandError(error), messages: [] };
  }
}

/** Oxlint names a file from the directory it runs in. */
function oxlintFingerprint(cwd: string, message: OxlintMessage): string {
  return `${resolve(cwd, message.filePath)}\0${message.ruleId ?? ''}\0${message.message}`;
}

function listFilesOnDisk(rootDir: string): string[] {
  if (!existsSync(rootDir)) return [];
  const result: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      // A hidden folder is not part of the app: `.references` vendors whole
      // projects, each with its own tsconfig.app.json.
      if (
        entry.isDirectory() &&
        (entry.name.startsWith('.') ||
          ['node_modules', 'dist'].includes(entry.name))
      ) {
        continue;
      }
      const filePath = join(directory, entry.name);
      if (entry.isDirectory()) visit(filePath);
      else if (entry.isFile()) result.push(filePath);
    }
  };
  visit(rootDir);
  return result;
}

function printPlan(
  plan: RouteCommandPlan,
  log: (message: string) => void,
  json: boolean,
) {
  if (json) return;
  log(
    `${plan.summary}\nFiles:\n${plan.files.map((file) => `  ${file}`).join('\n')}`,
  );
}

async function shouldContinue(
  options: {
    dryRun?: boolean;
    yes?: boolean;
    confirm?: (plan: RouteCommandPlan) => Promise<boolean>;
  },
  plan: RouteCommandPlan,
): Promise<boolean> {
  if (options.dryRun || options.yes) return true;
  return options.confirm ? options.confirm(plan) : false;
}

function failed(
  code: RouteCommandDiagnostic['code'],
  message: string,
  plan?: RouteCommandPlan,
): RouteCommandResult {
  return resultFromDiagnostics([{ code, message }], plan);
}

function resultFromDiagnostics(
  diagnostics: RouteCommandDiagnostic[],
  plan?: RouteCommandPlan,
): RouteCommandResult {
  return { changedFiles: [], diagnostics, exitCode: 1, plan };
}

function resolveFromRoot(filePath: string, rootDir: string): string {
  return isAbsolute(filePath) ? resolve(filePath) : resolve(rootDir, filePath);
}

function normalizeRoutePath(path: string): string {
  const clean = path
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/');
  return clean ? `/${clean}` : '/';
}

function relativeModuleSpecifier(fromFile: string, toFile: string): string {
  let value = relative(dirname(fromFile), toFile).replace(/\\/g, '/');
  const extension = extname(value);
  if (['.ts', '.tsx', '.js', '.jsx'].includes(extension)) {
    value = value.slice(0, -extension.length);
  }
  if (!value.startsWith('.')) value = `./${value}`;
  return value;
}

function collectionNameFromFile(filePath: string): string {
  return basename(filePath)
    .replace(/\.routes\.ts$/, '')
    .replace(/\.ts$/, '');
}

function isInside(filePath: string, rootDir: string): boolean {
  const path = relative(resolve(rootDir), resolve(filePath));
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
}

function quote(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function toPascalCase(value: string): string {
  return (
    value
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('') || 'Routes'
  );
}

function uncapitalize(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function commandError(error: unknown): string {
  if (typeof error === 'object' && error) {
    const value = error as {
      stdout?: unknown;
      stderr?: unknown;
      message?: unknown;
    };
    const output = [value.stdout, value.stderr]
      .filter((item) => typeof item === 'string' && item.trim())
      .join('\n')
      .trim();
    if (output) return output;
    if (value.message) return String(value.message).trim();
  }
  return error instanceof Error ? error.message : String(error);
}

function commandStdout(error: unknown): string {
  if (typeof error === 'object' && error && 'stdout' in error) {
    return String((error as { stdout?: unknown }).stdout ?? '');
  }
  return '';
}
