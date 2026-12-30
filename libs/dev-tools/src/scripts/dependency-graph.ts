import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  CallExpression,
  FunctionDeclaration,
  MethodDeclaration,
  Node,
  ObjectLiteralExpression,
  Project,
  PropertyAccessExpression,
  PropertyAssignment,
  SourceFile,
  Symbol as TsMorphSymbol,
  SymbolFlags,
  SyntaxKind,
  Type,
  VariableDeclaration,
  type FileReadObserver,
} from './graph-ast.js';
import {
  architectureCatalogToTypeScript,
  buildArchitectureCatalog,
} from './architecture-graph.js';

import providerOperators from '../oxlint-rules/component-provider-operators.cjs';
import { isComponentDeclarationCallee } from './component-declarations.js';
import { descendantsOfKind } from './descendants-of-kind.js';
import { collectDataFlowGraph } from './data-flow-graph.js';
import { collectClientStorageGraph } from './client-storage-graph.js';
import {
  attachNodeMetrics,
  cyclomaticDecisionPoints,
  graphHotspots,
  type DependencyGraphNodeMetrics,
  type NodeSourceSpan,
} from './graph-metrics.js';
import {
  formatGraphReportMarkdown,
  graphReport,
  type GraphReportOptions,
} from './graph-report.js';
import { applyCoverage, type IstanbulCoverageMap } from './graph-coverage.js';
import {
  attachNodeDocs,
  declarationDocOf,
  rationaleComments,
  type DependencyGraphNodeDoc,
  type NodeDocSource,
} from './graph-docs.js';

export {
  createMarkdownDocsCollector,
  type DependencyGraphNodeDoc,
} from './graph-docs.js';

/**
 * The graph's built-in vocabulary.  Values are deliberately detail records
 * rather than node classes: consumers can augment this interface with module
 * augmentation without making the graph core import their runtime.
 */
export interface DependencyGraphNodeRegistry {
  route: Record<string, unknown>;
  'route-hook': Record<string, unknown>;
  'route-check': Record<string, unknown>;
  'app-config': Record<string, unknown>;
  component: Record<string, unknown>;
  service: Record<string, unknown>;
  property: Record<string, unknown>;
  primitive: Record<string, unknown>;
  source: Record<string, unknown>;
  'http-endpoint': Record<string, unknown>;
  unique: Record<string, unknown>;
  'template-element': Record<string, unknown>;
  /**
   * One hyperscript call, whatever it renders.
   *
   * Distinct from `template-element`, which is the *interactive* subset and
   * whose identity a11y rules and the attestation tooling already depend on.
   * Widening that kind to every `div` would change what those consumers see;
   * a second kind alongside it changes nothing for them, and gives the
   * contrast solver the element-by-element hierarchy it needs — a text node's
   * colour and the background it sits on are almost never on the same element.
   */
  'styled-element': Record<string, unknown>;
  'server-function-family': Record<string, unknown>;
  'server-function-contract': Record<string, unknown>;
  'server-function-client': Record<string, unknown>;
  'server-function-server': Record<string, unknown>;
  'server-function-misnamed': Record<string, unknown>;
  'server-function-middleware': Record<string, unknown>;
  'server-function-middleware-misnamed': Record<string, unknown>;
  'client-function-middleware': Record<string, unknown>;
  'client-function-middleware-misnamed': Record<string, unknown>;
  'fn-wrapper': Record<string, unknown>;
  handshake: Record<string, unknown>;
  /** A `data-*` axis, added by the opt-in `collectSchemaAxisBindings`. */
  'state-axis': Record<string, unknown>;
  /** Says that collector ran, so an empty answer cannot read as a clean one. */
  'schema-axis-scan': Record<string, unknown>;
  /** A Markdown page, added by the opt-in `createMarkdownDocsCollector`. */
  'doc-page': Record<string, unknown>;
}

export type DependencyGraphNodeKind = keyof DependencyGraphNodeRegistry;

export type DependencyGraphNodeFor<
  K extends DependencyGraphNodeKind = DependencyGraphNodeKind,
> = {
  id: string;
  kind: K;
  label: string;
  filePath?: string;
  line?: number;
  endLine?: number;
  sourceHash?: string;
  metrics?: DependencyGraphNodeMetrics;
  doc?: DependencyGraphNodeDoc;
  details?: DependencyGraphNodeRegistry[K];
};

/**
 * The built-in relation vocabulary.  Relation details are open for the same
 * reason as node details: an adapter can add a typed relation without
 * changing this module.
 */
export interface DependencyGraphEdgeRegistry {
  loads: Record<string, unknown>;
  renders: Record<string, unknown>;
  contains: Record<string, unknown>;
  checks: Record<string, unknown>;
  'depends-on': Record<string, unknown>;
  provides: Record<string, unknown>;
  'uses-property': Record<string, unknown>;
  calls: Record<string, unknown>;
  reads: Record<string, unknown>;
  writes: Record<string, unknown>;
  subscribes: Record<string, unknown>;
  triggers: Record<string, unknown>;
  /**
   * Element → the sheet class it carries.
   *
   * Declared here rather than in `style-graph.ts` because the AST producer is
   * what discovers it, and a module augmentation written in the style module
   * is not visible to this one.
   */
  'styled-by': Record<string, unknown>;
  /** Page → the single node it names in inline code. */
  documents: Record<string, unknown>;
}

export type DependencyGraphEdgeKind = keyof DependencyGraphEdgeRegistry;

export type DependencyGraphEdgeFor<
  K extends DependencyGraphEdgeKind = DependencyGraphEdgeKind,
> = {
  from: string;
  to: string;
  kind: K;
  evidence: 'ast' | 'type';
  details?: DependencyGraphEdgeRegistry[K];
  proof?: DependencyGraphProof;
};

export type DependencyGraphProof = {
  filePath: string;
  line?: number;
  symbol?: string;
  pattern?: string;
};

export type DependencyGraphDiagnostic = {
  code: string;
  message: string;
  proof?: DependencyGraphProof;
};

export type RouteCheckMechanism =
  | 'ValidateCascadeRoutesFile'
  | 'RouteCheckedDI'
  | 'RouteExceptionComponentCheckedDI'
  | 'CanRun'
  | 'assertExhaustiveRouteExceptions';

export type DependencyGraphNode = {
  id: string;
  kind: DependencyGraphNodeKind;
  label: string;
  filePath?: string;
  line?: number;
  /** Last line of the declaration this node stands for. Metadata, never hashed. */
  endLine?: number;
  /**
   * Hash of the node's own source range.
   *
   * Its own range, not the file's: a slice that does not contain a node must
   * not see its fingerprint move when that node is edited. That is the whole
   * property `code-slice.ts` sells, and it cannot be recovered downstream from
   * a line number alone.
   */
  sourceHash?: string;
  /**
   * Complexity, size and coupling, computed after every collector has run.
   * Metadata, never hashed: `graphHash` only reads ids and relations.
   */
  metrics?: DependencyGraphNodeMetrics;
  /** JSDoc summary and tags, and the `WHY:` / `NOTE:` / `HACK:` comments of the node. */
  doc?: DependencyGraphNodeDoc;
  details?: Record<string, unknown>;
};

export type DependencyGraphHttpEndpoint = {
  exceptions?: readonly string[];
  unresolved?: string;
  method: string;
  url: string;
  line: number;
};

export type DependencyGraphTemporalOperation = {
  operation: string;
  delay?: string;
  line: number;
};

export type DependencyGraphEdge = {
  from: string;
  to: string;
  kind: DependencyGraphEdgeKind;
  evidence: 'ast' | 'type';
  details?: Record<string, unknown>;
  proof?: DependencyGraphProof;
};

export type DependencyGraph = {
  version: 1;
  rootDir: string;
  tsConfigFilePath: string;
  nodes: DependencyGraphNode[];
  edges: DependencyGraphEdge[];
  diagnostics?: DependencyGraphDiagnostic[];
};

export type AnalyzeDependencyGraphOptions = {
  rootDir?: string;
  tsConfigFilePath?: string;
  include?: readonly string[];
  /** Exact files or directory trees, relative to rootDir. Each must match a source file. */
  sourcePaths?: readonly string[];
  /** Additional collectors are opt-in; importing their types has no effect. */
  collectors?: readonly DependencyGraphCollector[];
  /** Repository-declared middleware capabilities used by security rules. */
  middlewareCapabilities?: Readonly<Record<string, readonly string[]>>;
};

export type DependencyGraphCollectorContext = {
  readonly project: Project;
  readonly rootDir: string;
  readonly sourceFiles: readonly SourceFile[];
  readonly graph: Readonly<DependencyGraph>;
};

export type DependencyGraphContribution = {
  readonly nodes?: readonly DependencyGraphNode[];
  readonly edges?: readonly DependencyGraphEdge[];
  readonly diagnostics?: readonly DependencyGraphDiagnostic[];
};

export type DependencyGraphCollector = {
  readonly name: string;
  readonly collect: (
    context: DependencyGraphCollectorContext,
  ) => DependencyGraphContribution;
};

export type WriteDependencyGraphOptions = AnalyzeDependencyGraphOptions & {
  outputPath: string;
  format?: 'json' | 'mermaid' | 'html' | 'both' | 'all' | 'report';
  /** Options of the `report` format, also written by `all`. */
  report?: GraphReportOptions;
  /** A parsed `coverage-final.json`, applied to every written format. */
  coverage?: IstanbulCoverageMap;
};

const PRIMITIVES = new Set([
  'state',
  'query',
  'mutation',
  'asyncProcess',
  'queryParams',
  'insertSelect',
  'craftStateMachine',
  'craftComputed',
  'craftEffect',
  'craftMethod',
]);
// A host owns the primitives declared inside it: they hang off the host in the
// graph instead of flattening into the component or service around it.
const HOST_PRIMITIVES = new Set([
  'state',
  'query',
  'mutation',
  'asyncProcess',
  'queryParams',
  'insertSelect',
  'craftStateMachine',
]);
/**
 * The persisting insertions. `insertPersisted` (state, mutation, asyncProcess)
 * always carries an identity; `insertQueryCache` (query) persists only when the
 * call does (`insertQueryCache(craftUnique({ storeName, key }), options)`), and
 * is an in-memory cache otherwise. See `persistedIdentityOf`.
 */
const QUERY_CACHE_INSERTIONS = new Set(['insertQueryCache', 'insertPersisted']);
const INSERTION_PIPES = new Set([
  'insertAsyncProcessPipe',
  'insertMutationPipe',
  'insertQueryParamsPipe',
  'insertQueryPipe',
  'insertStatePipe',
]);

const SOURCE_CREATORS = new Set(['source$', 'signalSource']);

/**
 * The creator of a source call: `source$(...)`, `signalSource(...)`, or the
 * curried `sourceGroup$<T>()('name', [...members])`.
 */
function sourceCreatorOf(call: CallExpression): string | undefined {
  const expression = call.getExpression();
  const text = expression.getText();
  if (SOURCE_CREATORS.has(text)) return text;
  if (
    Node.isCallExpression(expression) &&
    expression.getArguments().length === 0 &&
    expression.getExpression().getText() === 'sourceGroup$'
  )
    return 'sourceGroup$';
  return undefined;
}

/** The statically listed members of a `sourceGroup$` call. */
function sourceGroupMembers(call: CallExpression): Set<string> | undefined {
  const list = call.getArguments()[1];
  if (!list || !Node.isArrayLiteralExpression(list)) return undefined;
  const members = new Set<string>();
  for (const element of list.getElements()) {
    if (!Node.isStringLiteral(element)) return undefined;
    members.add(element.getLiteralValue());
  }
  return members;
}
const CRAFT_HTTP_CLIENT_ROOTS = new Set([
  'CraftHttpClient',
  'CraftBinaryHttpClient',
  'craftHttpClient',
]);
const CRAFT_HTTP_CLIENT_METHODS = new Set([
  'get',
  'delete',
  'post',
  'put',
  'patch',
  'request',
  'putBinary',
  'postBinary',
  'patchBinary',
]);
const CRAFT_TEMPORAL_FUNCTIONS = new Set([
  'craftSleep',
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]);
const CRAFT_TEMPORAL_RUNTIME_METHODS = new Set(['sleep', 'schedule', 'cancel']);
const NON_DEPENDENCY_PROPERTY_NAMES = new Set([
  'map',
  'filter',
  'find',
  'findIndex',
  'slice',
  'join',
  'includes',
  'indexOf',
  'push',
  'pop',
  'shift',
  'unshift',
]);
const REACTIVE_READER_NAMES = new Set([
  'state',
  'resource',
  'value',
  'isLoading',
  'hasValue',
  'hasException',
  'exceptions',
  'settledValue',
  'status',
  'currentPageStatus',
  'currentTerm',
]);
const REACTIVE_METHOD_NAMES = new Set([
  'mutate',
  'set',
  'update',
  'patch',
  'increment',
  'decrement',
  'emit',
  'reset',
  'clear',
  'reload',
]);
const REACTIVE_WRAPPER_NAMES = new Set(['settled', 'craftUse']);
const INSERTION_CONTEXT_NAMES = new Set([
  'state',
  'resource',
  'set',
  'update',
  'patch',
  'hasException',
  'hasValue',
  'exceptions',
  'value',
]);

type ReactiveBinding = {
  primitiveId: string;
  bindingKey?: string;
  service?: ServiceInfo;
};

type ServiceInfo = {
  node: DependencyGraphNode;
  helpers: Set<string>;
  call: CallExpression;
  outputPropertyNames: Set<string>;
  outputType?: import('./graph-ast.js').Type;
};

type ComponentInfo = {
  node: DependencyGraphNode;
  call: CallExpression;
  bindings: Map<string, ServiceInfo>;
};

type ServiceReference = {
  service: ServiceInfo;
  identifier: import('./graph-ast.js').Identifier;
};

type RouteInfo = {
  node: DependencyGraphNode;
  sourceFile: SourceFile;
  object: ObjectLiteralExpression;
  builderCall?: CallExpression;
  /**
   * `craftRoute(path, def, handlers)`: core merges `handlers` into the
   * definition as `handleExceptions`, so every pass that reads what a route
   * declares has to read this argument as well as `object`.
   */
  exceptionHandlers?: Node;
  routesName: string;
  collectionName: string;
};

type SourceInfo = {
  node: DependencyGraphNode;
  variableNames: Set<string>;
  call: CallExpression;
  /** The named emitters of a `sourceGroup$`. */
  members?: Set<string>;
};

type CraftHttpClientUsage = DependencyGraphHttpEndpoint & {
  /** The generator that computes the headers of a named client. */
  headers?: Node;
};
type CraftTemporalUsage = DependencyGraphTemporalOperation;

type AppConfigInfo = {
  node: DependencyGraphNode;
  sourceFile: SourceFile;
  call: CallExpression;
};

type GraphBuilder = {
  project: Project;
  rootDir: string;
  graph: DependencyGraph;
  nodes: Map<string, DependencyGraphNode>;
  edges: Map<string, DependencyGraphEdge>;
  services: ServiceInfo[];
  components: ComponentInfo[];
  sources: SourceInfo[];
  routeFiles: Map<string, RouteInfo[]>;
  appConfigs: AppConfigInfo[];
  serviceByHelperKey: Map<string, ServiceInfo>;
  servicesByHelperName: Map<string, ServiceInfo[]>;
  /** The names a provider can be called by, read once by `providerNames`. */
  providerNames?: ReadonlySet<string>;
  /** Every read of a service's accessor, for `linkServiceReferences`. */
  serviceReferences: ServiceReference[];
  componentByVariable: Map<string, ComponentInfo>;
  componentByVariableKey: Map<string, ComponentInfo>;
  componentsByVariableName: Map<string, ComponentInfo[]>;
  diagnostics: DependencyGraphDiagnostic[];
  middlewareCapabilities: Readonly<Record<string, readonly string[]>>;
  /** Source offsets of the nodes that have one. Kept out of the JSON. */
  spans: Map<string, NodeSourceSpan>;
  /** Declaration ranges and JSDoc of the same nodes. Kept out of the JSON. */
  docSources: Map<string, NodeDocSource>;
  serverFunctionLookup?: ServerFunctionLookup;
};

/** What `serverFunctionFamilyForCall` keeps from one call to the next. */
type ServerFunctionLookup = {
  readonly hasFamilies: boolean;
  readonly familyById: ReadonlyMap<string, DependencyGraphNode>;
  /** Per file, the `craftUnique` calls naming a family, in source order. */
  readonly uniqueFamilies: Map<
    SourceFile,
    { pos: number; end: number; family: DependencyGraphNode }[]
  >;
  /** Declarations followed to the end without reaching a server function. */
  readonly withoutFamily: Set<Node>;
};

export function prepareDependencyGraph(
  options: AnalyzeDependencyGraphOptions = {},
  observer?: FileReadObserver,
) {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const tsConfigFilePath = resolve(
    rootDir,
    options.tsConfigFilePath ?? detectTsConfig(rootDir),
  );
  return {
    rootDir,
    tsConfigFilePath,
    project: new Project({
      tsConfigFilePath,
      ...(observer ? { observer } : {}),
    }),
  };
}

export function dependencyGraphSourceFiles(
  {
    project,
    rootDir,
    tsConfigFilePath,
  }: ReturnType<typeof prepareDependencyGraph>,
  { include, sourcePaths }: AnalyzeDependencyGraphOptions,
): SourceFile[] {
  const sourceFiles = project
    .getSourceFiles()
    .filter(
      (sourceFile) =>
        !sourceFile.isDeclarationFile() &&
        (!include?.length ||
          include.some((pattern) =>
            sourceFile.getFilePath().includes(pattern),
          )),
    );

  if (sourcePaths?.length) {
    const selected = new Set<SourceFile>();
    for (const path of sourcePaths) {
      const scope = resolve(rootDir, path);
      const matches = sourceFiles.filter((file) => {
        const local = relative(scope, file.getFilePath());
        return (
          local !== '..' && !local.startsWith(`..${sep}`) && !isAbsolute(local)
        );
      });
      if (matches.length === 0) {
        throw new Error(
          `Source path ${JSON.stringify(path)} did not match any non-declaration source file in ${tsConfigFilePath}.`,
        );
      }
      for (const file of matches) selected.add(file);
    }
    return sourceFiles.filter((file) => selected.has(file));
  }

  return sourceFiles;
}

export function analyzeDependencyGraph(
  options: AnalyzeDependencyGraphOptions = {},
  /** Stays open: whoever prepared a project closes it. */
  prepared?: ReturnType<typeof prepareDependencyGraph>,
): DependencyGraph {
  if (prepared) return analyzePreparedGraph(options, prepared);
  const own = prepareDependencyGraph(options);
  try {
    return analyzePreparedGraph(options, own);
  } finally {
    own.project.close();
  }
}

function analyzePreparedGraph(
  options: AnalyzeDependencyGraphOptions,
  prepared: ReturnType<typeof prepareDependencyGraph>,
): DependencyGraph {
  const { rootDir, tsConfigFilePath, project } = prepared;
  const builder: GraphBuilder = {
    project,
    rootDir,
    graph: {
      version: 1,
      rootDir,
      tsConfigFilePath,
      nodes: [],
      edges: [],
      diagnostics: [],
    },
    nodes: new Map(),
    edges: new Map(),
    services: [],
    components: [],
    sources: [],
    routeFiles: new Map(),
    appConfigs: [],
    serviceByHelperKey: new Map(),
    servicesByHelperName: new Map(),
    serviceReferences: [],
    componentByVariable: new Map(),
    componentByVariableKey: new Map(),
    componentsByVariableName: new Map(),
    diagnostics: [],
    middlewareCapabilities: options.middlewareCapabilities ?? {},
    spans: new Map(),
    docSources: new Map(),
  };

  const sourceFiles = dependencyGraphSourceFiles(prepared, options);

  collectServices(builder, sourceFiles);
  collectFnWrappers(builder, sourceFiles);
  collectSources(builder, sourceFiles);
  collectComponents(builder, sourceFiles);
  collectRoutes(builder, sourceFiles);
  collectAppConfigs(builder, sourceFiles);
  // Server-function nodes must exist before service/component analysis so
  // loader calls can be linked directly to their family node.
  collectServerFunctions(builder, sourceFiles);
  collectServerFunctionMiddlewares(builder, sourceFiles);
  collectClientFunctionMiddlewares(builder, sourceFiles);
  collectHandshakes(builder, sourceFiles);
  // Exposed-method metadata must exist before component analysis so aliases
  // forwarded through a component template can resolve to the right property.
  analyzePrimitiveInsertionMetadata(builder);
  analyzeServiceBodies(builder);
  analyzeComponents(builder);
  collectInteractiveTemplateElements(builder);
  collectStyledElements(builder);
  analyzeRoutes(builder);
  linkServiceReferences(builder);
  analyzeInsertions(builder);
  collectCraftUniques(builder, sourceFiles);
  collectRouteChecks(builder);
  foldDataFlowGraph(builder, sourceFiles);

  mergeCollectorContribution(
    builder,
    'client-storage',
    collectClientStorageGraph(rootDir, sourceFiles),
  );

  builder.graph.nodes = [...builder.nodes.values()];
  builder.graph.edges = [...builder.edges.values()];
  for (const collector of options.collectors ?? []) {
    const contribution = collector.collect({
      project,
      rootDir,
      sourceFiles,
      graph: builder.graph,
    });
    mergeCollectorContribution(builder, collector.name, contribution);
    builder.graph.nodes = [...builder.nodes.values()];
    builder.graph.edges = [...builder.edges.values()];
  }

  builder.graph.nodes = [...builder.nodes.values()].sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  builder.graph.edges = [...builder.edges.values()].sort((left, right) =>
    `${left.from}:${left.kind}:${left.to}`.localeCompare(
      `${right.from}:${right.kind}:${right.to}`,
    ),
  );
  builder.diagnostics.push(
    ...attachNodeMetrics(builder.graph, builder.spans, (filePath) => {
      const sourceFile = project.getSourceFile(filePath);
      return sourceFile ? cyclomaticDecisionPoints(sourceFile) : [];
    }),
  );
  attachNodeDocs(builder.graph, builder.docSources, (filePath) => {
    const sourceFile = project.getSourceFile(filePath);
    return sourceFile ? rationaleComments(sourceFile) : [];
  });
  if (builder.diagnostics.length > 0) {
    builder.graph.diagnostics = [...builder.diagnostics];
  }
  return builder.graph;
}

export async function writeDependencyGraph(
  options: WriteDependencyGraphOptions,
  analysed = analyzeDependencyGraph(options),
): Promise<DependencyGraph> {
  const graph = options.coverage
    ? applyCoverage(analysed, options.coverage)
    : analysed;
  const format = options.format ?? 'both';
  const outputPath = resolve(
    options.rootDir ?? process.cwd(),
    options.outputPath,
  );
  await mkdir(dirname(outputPath), { recursive: true });

  if (format === 'json' || format === 'both' || format === 'all') {
    const jsonPath =
      format === 'json'
        ? withExtension(outputPath, '.json')
        : `${outputPath}.json`;
    await writeFile(jsonPath, `${JSON.stringify(graph, null, 2)}\n`, 'utf8');
    const catalogPath = `${outputPath.replace(/\.(json|html|mmd)$/i, '')}.architecture.ts`;
    await writeFile(
      catalogPath,
      architectureCatalogToTypeScript(buildArchitectureCatalog(graph)),
      'utf8',
    );
  }
  if (format === 'mermaid' || format === 'both' || format === 'all') {
    const mermaidPath =
      format === 'mermaid'
        ? withExtension(outputPath, '.mmd')
        : `${outputPath}.mmd`;
    await writeFile(
      mermaidPath,
      `${dependencyGraphToMermaid(graph)}\n`,
      'utf8',
    );
  }
  if (format === 'html' || format === 'all') {
    const htmlPath =
      format === 'html'
        ? withExtension(outputPath, '.html')
        : `${outputPath}.html`;
    await writeFile(htmlPath, dependencyGraphToHtml(graph), 'utf8');
  }
  if (format === 'report' || format === 'all') {
    const basePath = outputPath.replace(/\.(json|html|mmd|md)$/i, '');
    const report = graphReport(graph, options.report);
    await writeFile(
      `${basePath}.report.json`,
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8',
    );
    await writeFile(
      `${basePath}.report.md`,
      formatGraphReportMarkdown(report),
      'utf8',
    );
  }
  return graph;
}

/** A single format is written where asked, its extension added when missing. */
function withExtension(path: string, extension: string): string {
  return path.toLowerCase().endsWith(extension) ? path : `${path}${extension}`;
}

export function dependencyGraphToMermaid(graph: DependencyGraph): string {
  const lines = ['graph TD'];
  const ids = new Map<string, string>();
  const labelCounts = new Map<string, number>();
  for (const node of graph.nodes) {
    const key = `${node.kind}:${node.label}`;
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  }
  let nextId = 0;
  const getId = (nodeId: string): string => {
    const existing = ids.get(nodeId);
    if (existing) return existing;
    const id = `n${nextId++}`;
    ids.set(nodeId, id);
    return id;
  };
  for (const node of graph.nodes) {
    const id = getId(node.id);
    const duplicate = (labelCounts.get(`${node.kind}:${node.label}`) ?? 0) > 1;
    const location = node.filePath
      ? relative(graph.rootDir, node.filePath).split('\\').join('/')
      : undefined;
    const displayLabel =
      duplicate && location ? `${node.label} — ${location}` : node.label;
    const label = escapeMermaid(displayLabel);
    if (node.kind === 'route') {
      lines.push(`  ${id}{{"${label}"}}`);
    } else if (node.kind === 'app-config') {
      lines.push(`  ${id}[/"${label}"/]`);
    } else if (node.kind === 'route-check') {
      lines.push(`  ${id}[["${label}"]]`);
    } else if (node.kind === 'service') {
      lines.push(`  ${id}(["${label}"])`);
    } else {
      lines.push(`  ${id}["${label}"]`);
    }
  }
  for (const edge of graph.edges) {
    lines.push(
      `  ${getId(edge.from)} -->|${escapeMermaid(edge.kind)}| ${getId(edge.to)}`,
    );
  }
  return lines.join('\n');
}

/**
 * Creates a self-contained, static explorer. The graph is embedded in the file
 * so opening the HTML never needs the source tree, a server, or application
 * runtime instrumentation.
 */
export function dependencyGraphToHtml(graph: DependencyGraph): string {
  const serializedGraph = JSON.stringify(graph)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  // Template elements are left out, as in the report: an element's total
  // counts every element nested in it.
  const hotspotKinds = [
    ...new Set(graph.nodes.map((node) => node.kind)),
  ].filter((kind) => kind !== 'styled-element' && kind !== 'template-element');
  const serializedHotspots = JSON.stringify(
    graphHotspots(graph, { limit: 10, kinds: hotspotKinds }).map((hotspot) => ({
      id: hotspot.id,
      score: hotspot.score,
    })),
  )
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CraftTS — Dependency Explorer</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f5f7fb;
      --panel: #ffffff;
      --panel-soft: #f8fafc;
      --line: #dce3ee;
      --text: #172033;
      --muted: #68758a;
      --accent: #315efb;
      --accent-soft: #e8edff;
      --warning: #a15c00;
      --warning-soft: #fff4df;
      --shadow: 0 12px 35px rgba(25, 38, 65, .08);
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; min-height: 100%; font: 14px/1.45 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--text); background: var(--bg); }
    button, input { font: inherit; }
    button { color: inherit; }
    .app { min-height: 100vh; display: grid; grid-template-columns: 280px minmax(440px, 1fr) 360px; grid-template-rows: auto minmax(0, 1fr); }
    .topbar { grid-column: 1 / -1; display: flex; align-items: center; gap: 22px; padding: 14px 20px; background: var(--panel); border-bottom: 1px solid var(--line); }
    .brand { min-width: 250px; }
    .brand h1 { margin: 0; font-size: 17px; letter-spacing: -.02em; }
    .brand p { margin: 2px 0 0; color: var(--muted); font-size: 12px; }
    .search { flex: 1; max-width: 620px; position: relative; }
    .search input { width: 100%; padding: 10px 13px 10px 36px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-soft); outline: none; }
    .search input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .search span { position: absolute; left: 13px; top: 9px; color: var(--muted); }
    .stats { display: flex; gap: 15px; margin-left: auto; color: var(--muted); white-space: nowrap; font-size: 12px; }
    .stats strong { display: block; color: var(--text); font-size: 16px; line-height: 1.1; }
    .sidebar, .details { min-height: 0; overflow: auto; background: var(--panel); }
    .sidebar { border-right: 1px solid var(--line); padding: 18px 14px; }
    .details { border-left: 1px solid var(--line); padding: 20px; }
    .side-title { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 7px 10px; }
    .side-title h2 { margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); }
    .route-list { display: grid; gap: 5px; }
    .route-button { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: center; width: 100%; padding: 9px 10px; text-align: left; border: 1px solid transparent; border-radius: 8px; background: transparent; cursor: pointer; }
    .route-button:hover { background: var(--panel-soft); }
    .route-button.active { background: var(--accent-soft); border-color: #cbd5ff; color: #173bb8; }
    .route-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .route-meta { display: flex; gap: 5px; align-items: center; color: var(--muted); font-size: 11px; }
    .badge { display: inline-flex; align-items: center; min-height: 19px; padding: 1px 6px; border-radius: 999px; background: #edf1f7; color: var(--muted); font-size: 11px; white-space: nowrap; }
    .badge.shared { background: var(--warning-soft); color: var(--warning); }
    .workspace { min-width: 0; min-height: 0; overflow: auto; padding: 22px 26px 40px; }
    .workspace-head { display: flex; align-items: start; justify-content: space-between; gap: 18px; margin-bottom: 16px; }
    .workspace-head h2 { margin: 0; font-size: 20px; letter-spacing: -.025em; }
    .workspace-head p { margin: 4px 0 0; color: var(--muted); }
    .filter-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 16px; }
    .filter { border: 1px solid var(--line); background: var(--panel); border-radius: 999px; padding: 5px 10px; cursor: pointer; color: var(--muted); }
    .filter.active { color: var(--accent); border-color: #b9c5ff; background: var(--accent-soft); }
    .legend { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 16px 2px; color: var(--muted); font-size: 11px; }
    .legend-item { display: inline-flex; align-items: center; gap: 5px; }
    .legend-line { display: inline-block; width: 22px; height: 3px; border-radius: 99px; }
    .legend-line.template { background: #7c4dff; }
    .legend-line.setup { background: #72a9d2; }
    .legend-line.both { background: #ae70c7; }
    .legend-line.calls { background: #e67e22; }
    .legend-line.depends { background: #00a884; }
    .tree { display: grid; gap: 12px; }
    .graph-scroll { overflow-x: auto; overflow-y: hidden; margin: 0 -8px; padding: 8px; border: 1px solid var(--line); border-radius: 12px; background: #eef2f8; }
    .graph-canvas { position: relative; display: grid; grid-template-columns: repeat(5, minmax(220px, 255px)); gap: 52px; min-width: 1530px; min-height: 620px; padding: 26px 28px 42px; }
    .graph-edges { position: absolute; z-index: 5; inset: 0; overflow: visible; pointer-events: none; }
    .graph-edges path { fill: none; stroke: #aebbd0; stroke-width: 1.7; opacity: .82; }
    .graph-edges path.edge-depends-on { stroke: #00a884; stroke-width: 3.2; }
    .graph-edges path.edge-provides { stroke: #7c3aed; stroke-width: 2.4; stroke-dasharray: 4 3; }
    .graph-edges path.edge-primitive-member { stroke: #a7d8ca; stroke-width: 1.8; opacity: .78; }
    .graph-edges path.edge-contains { stroke: #d79a22; stroke-dasharray: 5 3; }
    .graph-edges path.edge-checks { stroke: #0f766e; stroke-dasharray: 2 3; }
    .graph-edges path.edge-uses-property { stroke: #7c4dff; }
    .graph-edges path.edge-uses-property.edge-template { stroke: #7c4dff; }
    .graph-edges path.edge-uses-property.edge-setup { stroke: #72a9d2; }
    .graph-edges path.edge-uses-property.edge-both { stroke: #ae70c7; }
    .graph-edges path.edge-reads, .graph-edges path.edge-writes, .graph-edges path.edge-subscribes, .graph-edges path.edge-triggers { stroke: #1292c9; stroke-dasharray: 3 3; }
    .graph-edges path.edge-calls { stroke: #e67e22; stroke-width: 2.2; }
    .graph-column { position: relative; display: grid; align-content: start; gap: 13px; min-width: 0; }
    .graph-column-title { position: sticky; top: 0; z-index: 3; padding: 6px 8px; border-bottom: 1px solid #cfd8e6; color: var(--muted); background: rgba(238, 242, 248, .94); font-size: 10px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
    .graph-card { position: relative; z-index: 6; display: grid; gap: 5px; min-width: 0; min-height: 68px; padding: 10px 12px; border: 1px solid var(--line); border-left: 4px solid #8a96a8; border-radius: 9px; background: var(--panel); box-shadow: 0 4px 12px rgba(25, 38, 65, .08); text-align: left; cursor: pointer; }
    .graph-card:hover, .graph-card.selected { border-color: #9eafff; box-shadow: 0 0 0 3px var(--accent-soft), 0 5px 14px rgba(25, 38, 65, .09); }
    .graph-card .node-kind { min-width: 0; }
    .graph-card .node-label { display: block; white-space: normal; overflow-wrap: anywhere; }
    .graph-card .node-file { display: block; margin: 0; white-space: normal; overflow-wrap: anywhere; }
    .graph-card.kind-route { border-left-color: #315efb; }
    .graph-card.kind-component { border-left-color: #7c4dff; }
    .graph-card.kind-service { border-left-color: #00a884; }
    .graph-card.kind-property { border-left-color: #e19a00; }
    .graph-card.kind-primitive { border-left-color: #e05d8f; }
    .graph-card.kind-source { border-left-color: #1292c9; }
    .graph-card.kind-http-endpoint { border-left-color: #0f766e; }
    .graph-card.kind-unique { border-left-color: #c026d3; }
    .graph-card.kind-route-hook { border-left-color: #7d8798; }
    .graph-card.kind-app-config { border-left-color: #0369a1; }
    .graph-card .card-topline { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .graph-card .card-topline .badge { margin-left: auto; }
    .graph-block { display: grid; gap: 8px; padding: 10px; border: 1px solid #cfd9e8; border-radius: 12px; background: rgba(255, 255, 255, .72); box-shadow: 0 4px 12px rgba(25, 38, 65, .045); }
    .graph-block > .graph-card { box-shadow: 0 3px 9px rgba(25, 38, 65, .08); }
    .component-parts { display: grid; gap: 8px; }
    .component-part { display: grid; gap: 6px; padding: 8px; border: 1px solid #dce4ef; border-radius: 9px; background: rgba(248, 250, 253, .92); }
    .component-part-title { color: var(--muted); font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    .component-anchor { position: relative; z-index: 6; display: flex; align-items: center; min-height: 28px; padding: 5px 8px; border: 1px dashed #b9c9dc; border-radius: 6px; background: #fff; color: #52647d; font-size: 11px; font-weight: 700; }
    .component-empty { color: #9aa7b8; font-size: 11px; font-style: italic; }
    .graph-internals { display: grid; gap: 6px; margin: 0 0 1px 15px; padding: 9px 8px 8px 11px; border-left: 2px solid #cbd6e5; border-radius: 0 8px 8px 0; background: #f5f8fc; }
    .internal-title { color: var(--muted); font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    .internal-node { display: grid; gap: 4px; }
    .internal-relation { color: var(--muted); font-size: 10px; }
    .internal-node .graph-card { min-height: 54px; padding: 8px 9px; box-shadow: none; }
    .internal-node .graph-card .node-file { font-size: 10px; }
    .tree-item { position: relative; }
    .tree-item.depth-1 { margin-left: 22px; }
    .tree-item.depth-2 { margin-left: 44px; }
    .tree-item.depth-3 { margin-left: 66px; }
    .tree-item.depth-4 { margin-left: 88px; }
    .tree-item.depth-5 { margin-left: 110px; }
    .tree-item:before { content: ""; position: absolute; left: -14px; top: 0; bottom: 0; border-left: 1px solid var(--line); }
    .tree-item.depth-0:before { display: none; }
    .tree-children { display: grid; gap: 7px; margin: 9px 0 0 42px; padding: 10px 12px 11px 14px; border: 1px solid #dfe6f1; border-left: 3px solid #c5d0e0; border-radius: 0 11px 11px 0; background: linear-gradient(90deg, #f8faff, #ffffff); }
    .tree-children > .tree-item { margin-left: 0; }
    .tree-children > .tree-item:before { left: -16px; top: -8px; bottom: -8px; border-color: #c5d0e0; }
    .relation-group { display: grid; gap: 6px; padding-top: 2px; }
    .relation-group + .relation-group { margin-top: 7px; padding-top: 10px; border-top: 1px dashed #d8e0ec; }
    .group-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--muted); font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
    .group-title span:last-child { min-width: 19px; padding: 1px 5px; border-radius: 999px; background: #e9eef6; text-align: center; font-size: 10px; letter-spacing: 0; }
    .node-row { display: flex; align-items: stretch; gap: 6px; min-width: 0; }
    .toggle { width: 28px; border: 0; background: transparent; color: var(--muted); cursor: pointer; }
    .toggle.empty { visibility: hidden; }
    .node { flex: 1; min-width: 0; display: flex; align-items: center; gap: 9px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel); box-shadow: 0 2px 8px rgba(25, 38, 65, .035); text-align: left; cursor: pointer; }
    .node:hover, .node.selected { border-color: #9eafff; box-shadow: 0 0 0 3px var(--accent-soft); }
    .node-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    .node-kind { flex: 0 0 auto; min-width: 76px; color: var(--muted); font-size: 10px; text-transform: uppercase; letter-spacing: .07em; }
    .node-file { min-width: 0; margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 11px; }
    .kind-route { border-left: 4px solid #315efb; }
    .kind-component { border-left: 4px solid #7c4dff; }
    .kind-service { border-left: 4px solid #00a884; }
    .kind-property { border-left: 4px solid #e19a00; }
    .kind-primitive { border-left: 4px solid #e05d8f; }
    .kind-source { border-left: 4px solid #1292c9; }
    .kind-unique { border-left: 4px solid #c026d3; }
    .kind-route-hook { border-left: 4px solid #7d8798; }
    .kind-app-config { border-left: 4px solid #0369a1; }
    .edge-label { display: inline-flex; width: fit-content; margin: 0 0 -2px 0; padding: 1px 7px; border: 1px solid #dbe3ef; border-radius: 999px; background: #f1f5fa; color: var(--muted); font-size: 10px; }
    .empty { padding: 28px 14px; text-align: center; color: var(--muted); }
    .detail-empty { color: var(--muted); padding-top: 50px; text-align: center; }
    .detail-head { padding-bottom: 16px; margin-bottom: 16px; border-bottom: 1px solid var(--line); }
    .detail-head h2 { margin: 6px 0 3px; font-size: 19px; overflow-wrap: anywhere; }
    .detail-head p { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
    .detail-section { margin: 18px 0; }
    .detail-section h3 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: .07em; color: var(--muted); }
    .callout { padding: 11px 12px; border: 1px solid #f0d29a; border-radius: 9px; background: var(--warning-soft); color: var(--warning); }
    .detail-list { display: grid; gap: 5px; margin: 0; padding: 0; list-style: none; }
    .detail-list li { display: flex; gap: 6px; align-items: baseline; min-width: 0; }
    .detail-list button { min-width: 0; padding: 0; border: 0; color: var(--accent); background: none; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
    .detail-list button:hover { text-decoration: underline; }
    .relation-kind { flex: 0 0 auto; color: var(--muted); font-size: 11px; }
    .meta-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .meta-table th, .meta-table td { padding: 5px 0; border-bottom: 1px solid var(--line); vertical-align: top; text-align: left; }
    .meta-table th { width: 40%; color: var(--muted); font-weight: 500; }
    .meta-table td { overflow-wrap: anywhere; }
    .heat { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; white-space: nowrap; }
    .heat select { padding: 8px 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-soft); color: var(--text); font: inherit; }
    .graph-card.heat-0 { background: #eaf8f0; }
    .graph-card.heat-1 { background: #fbf6dc; }
    .graph-card.heat-2 { background: #fce8c8; }
    .graph-card.heat-3 { background: #fad2bd; }
    .graph-card.heat-4 { background: #f5b7ae; }
    .graph-card.heat-unknown { background: repeating-linear-gradient(135deg, #ffffff 0 6px, #e9edf3 6px 12px); }
    .graph-card.on-path { outline: 3px solid #f59e0b; outline-offset: 1px; }
    .graph-edges path.edge-on-path { stroke: #f59e0b; stroke-width: 4; stroke-dasharray: none; opacity: 1; }
    .legend-swatch { display: inline-block; width: 22px; height: 11px; border: 1px solid #d5dce7; border-radius: 3px; background: linear-gradient(90deg, #eaf8f0, #fce8c8, #f5b7ae); }
    .legend-swatch.unknown { background: repeating-linear-gradient(135deg, #ffffff 0 3px, #e9edf3 3px 6px); }
    .unknown { color: var(--muted); font-style: italic; }
    .hotspot-title { margin-top: 22px; }
    .hotspot-score { color: var(--warning); font-variant-numeric: tabular-nums; }
    .path-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .path-ends { margin: 10px 0 6px; color: var(--muted); }
    .path-steps { display: grid; gap: 4px; margin: 0; padding-left: 20px; }
    .path-steps button { padding: 0; border: 0; background: none; color: var(--accent); cursor: pointer; text-align: left; }
    .path-steps .relation-kind { margin-right: 6px; }
    @media (max-width: 1100px) { .app { grid-template-columns: 230px minmax(360px, 1fr); } .details { grid-column: 1 / -1; border: 0; border-top: 1px solid var(--line); max-height: 420px; } }
    @media (max-width: 720px) { .app { display: block; } .topbar { flex-wrap: wrap; } .brand { min-width: 0; } .stats { margin-left: 0; } .sidebar, .details { max-height: none; border: 0; border-bottom: 1px solid var(--line); } .workspace { padding: 18px 14px 30px; } .node-file { display: none; } }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <div class="brand"><h1>CraftTS · Dependency Explorer</h1><p>Analyse statique AST + typage TypeScript</p></div>
      <label class="search"><span>⌕</span><input id="search" type="search" placeholder="Rechercher une route, un composant, un service…" aria-label="Rechercher"></label>
      <label class="heat"><span>Carte de chaleur</span><select id="heatmap" aria-label="Carte de chaleur"><option value="none">Aucune</option><option value="complexity">Complexité</option><option value="fan-in">Fan-in</option><option value="coverage">Couverture</option></select></label>
      <div class="stats" id="stats"></div>
    </header>
    <aside class="sidebar">
      <div class="side-title"><h2>Routes</h2><span class="badge" id="route-count"></span></div>
      <div class="route-list" id="routes"></div>
      <div class="side-title hotspot-title"><h2>Points chauds</h2><span class="badge" id="hotspot-count"></span></div>
      <div class="route-list" id="hotspots"></div>
    </aside>
    <main class="workspace">
      <div class="workspace-head"><div><h2 id="route-title">Routes</h2><p id="route-subtitle">Sélectionnez une route pour explorer ses dépendances.</p></div></div>
      <div class="filter-bar" id="filters"></div>
      <div class="legend"><span class="legend-item"><span class="legend-line template"></span>Template</span><span class="legend-item"><span class="legend-line setup"></span>Setup</span><span class="legend-item"><span class="legend-line both"></span>Template + setup</span><span class="legend-item"><span class="legend-line depends"></span>Dépendance computed / state</span><span class="legend-item"><span class="legend-line calls"></span>Appel de méthode</span><span class="legend-item" id="heat-legend" hidden><span class="legend-swatch"></span>faible → élevé<span class="legend-swatch unknown"></span>inconnu</span></div>
      <div class="tree" id="tree"></div>
    </main>
    <aside class="details" id="details"></aside>
  </div>
  <script>
    const GRAPH = ${serializedGraph};
    const HOTSPOTS = ${serializedHotspots};
    const hasCoverage = GRAPH.nodes.some(function (node) { return Boolean(node.metrics && node.metrics.coverage); });
    const heatMax = {
      complexity: Math.max(2, ...GRAPH.nodes.map(function (node) { return (node.metrics && node.metrics.cyclomaticTotal) || 0; })),
      fanIn: Math.max(1, ...GRAPH.nodes.map(function (node) { return (node.metrics && node.metrics.fanIn) || 0; })),
    };
    const nodes = new Map(GRAPH.nodes.map(function (node) { return [node.id, node]; }));
    const outgoing = new Map();
    const incoming = new Map();
    GRAPH.edges.forEach(function (edge) {
      if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
      if (!incoming.has(edge.to)) incoming.set(edge.to, []);
      outgoing.get(edge.from).push(edge);
      incoming.get(edge.to).push(edge);
    });
    const routes = GRAPH.nodes.filter(function (node) { return node.kind === 'route'; });
    const services = GRAPH.nodes.filter(function (node) { return node.kind === 'service'; });
    const routeReachability = new Map();
    const serviceRoutes = new Map();
    const state = { routeId: routes[0] && routes[0].id, selectedId: routes[0] && routes[0].id, filter: 'all', search: '', expanded: new Set(), heatmap: 'none', pathFrom: null, pathTo: null, path: null, pathNodes: new Set(), pathEdges: new Set() };
    const filters = [['all', 'Tout'], ['component', 'Composants'], ['service', 'Services'], ['primitive', 'Primitives'], ['source', 'Sources'], ['unique', 'Uniques'], ['route-check', 'Preuves']];

    function esc(value) {
      return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function relativePath(filePath) {
      if (!filePath) return '';
      const rootPath = GRAPH.rootDir.split(String.fromCharCode(92)).join('/');
      const root = rootPath.endsWith('/') ? rootPath.slice(0, -1) : rootPath;
      const path = filePath.split(String.fromCharCode(92)).join('/');
      return path.indexOf(root + '/') === 0 ? path.slice(root.length + 1) : path;
    }
    function kindLabel(kind) {
      return ({ 'route': 'route', 'route-hook': 'hook', 'route-check': 'preuve', 'app-config': 'app config', 'component': 'composant', 'service': 'service', 'property': 'champ', 'primitive': 'primitive', 'source': 'source$', 'http-endpoint': 'http', 'unique': 'unique' })[kind] || kind;
    }
    function displayLabel(node) {
      if (!node) return '';
      return node.label;
    }
    function searchMatches(node) {
      if (!state.search) return true;
      const haystack = [node.label, node.kind, relativePath(node.filePath)].join(' ').toLowerCase();
      return haystack.indexOf(state.search.toLowerCase()) >= 0;
    }
    function relatedNodeIds(routeId) {
      const result = new Set([routeId]);
      const queue = [routeId];
      while (queue.length) {
        const current = queue.shift();
        (outgoing.get(current) || []).forEach(function (edge) {
          if (result.has(edge.to)) return;
          result.add(edge.to);
          queue.push(edge.to);
        });
        (incoming.get(current) || []).forEach(function (edge) {
          if (edge.kind !== 'checks' || result.has(edge.from)) return;
          result.add(edge.from);
          queue.push(edge.from);
        });
      }
      return result;
    }
    routes.forEach(function (route) {
      const ids = relatedNodeIds(route.id);
      routeReachability.set(route.id, ids);
      ids.forEach(function (id) {
        const node = nodes.get(id);
        if (node && node.kind === 'service') {
          if (!serviceRoutes.has(id)) serviceRoutes.set(id, []);
          serviceRoutes.get(id).push(route);
        }
      });
    });
    function serviceBadge(node) {
      const users = serviceRoutes.get(node.id) || [];
      return users.length > 1 ? '<span class="badge shared">partagé · ' + users.length + ' routes</span>' : '';
    }
    function edgeKinds(parentId, childId) {
      const outgoingKinds = (outgoing.get(parentId) || []).filter(function (edge) { return edge.to === childId; }).map(function (edge) { return edge.kind; });
      const incomingChecks = (incoming.get(parentId) || []).filter(function (edge) { return edge.from === childId && edge.kind === 'checks'; }).map(function () { return 'checks'; });
      return [...new Set(outgoingKinds.concat(incomingChecks))];
    }
    function childIds(nodeId) {
      const seen = new Set();
      const fromOutgoing = (outgoing.get(nodeId) || []).map(function (edge) { return edge.to; });
      const fromChecks = (incoming.get(nodeId) || []).filter(function (edge) { return edge.kind === 'checks'; }).map(function (edge) { return edge.from; });
      return fromOutgoing.concat(fromChecks).filter(function (id) {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    }
    function relationGroupLabel(kinds) {
      if (kinds.some(function (kind) { return kind === 'checks'; })) return 'Preuves DI';
      if (kinds.some(function (kind) { return kind === 'loads' || kind === 'renders'; })) return 'Routes et composants';
      if (kinds.some(function (kind) { return kind === 'depends-on'; })) return 'Dépendances externes';
      if (kinds.some(function (kind) { return kind === 'provides'; })) return 'Providers';
      if (kinds.some(function (kind) { return kind === 'uses-property'; })) return 'Champs et states utilisés';
      if (kinds.some(function (kind) { return kind === 'calls'; })) return 'Méthodes appelées';
      if (kinds.some(function (kind) { return kind === 'reads' || kind === 'writes' || kind === 'subscribes' || kind === 'triggers'; })) return 'Interactions source$';
      if (kinds.some(function (kind) { return kind === 'contains'; })) return 'Contenu interne';
      return 'Relations';
    }
    function childGroups(nodeId) {
      const groups = new Map();
      childIds(nodeId).forEach(function (childId) {
        const kinds = edgeKinds(nodeId, childId);
        const label = relationGroupLabel(kinds);
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push({ id: childId, kinds: kinds });
      });
      return [...groups.entries()];
    }
    function selectNode(id) {
      state.selectedId = id;
      renderTree();
      renderDetails();
    }
    function selectRoute(id) {
      state.routeId = id;
      state.selectedId = id;
      state.expanded = new Set([id]);
      childIds(id).forEach(function (childId) {
        const child = nodes.get(childId);
        if (child && child.kind === 'component') state.expanded.add(childId);
      });
      renderRoutes();
      renderTree();
      renderDetails();
    }
    function toggleNode(id) {
      if (state.expanded.has(id)) state.expanded.delete(id); else state.expanded.add(id);
      renderTree();
    }
    function renderRoutes() {
      const container = document.getElementById('routes');
      const visible = routes.filter(searchMatches);
      document.getElementById('route-count').textContent = visible.length + ' / ' + routes.length;
      if (!visible.length) { container.innerHTML = '<div class="empty">Aucune route trouvée.</div>'; return; }
      container.innerHTML = visible.map(function (route) {
        const ids = routeReachability.get(route.id) || new Set();
        const shared = services.filter(function (service) { return ids.has(service.id) && (serviceRoutes.get(service.id) || []).length > 1; }).length;
        return '<button class="route-button ' + (route.id === state.routeId ? 'active' : '') + '" data-route="' + esc(route.id) + '"><span class="route-label" title="' + esc(route.label) + '">' + esc(route.label) + '</span><span class="route-meta"><span>' + ids.size + '</span>' + (shared ? '<span class="badge shared">' + shared + '</span>' : '') + '</span></button>';
      }).join('');
      container.querySelectorAll('[data-route]').forEach(function (button) { button.addEventListener('click', function () { selectRoute(button.getAttribute('data-route')); }); });
    }
    function renderFilters() {
      document.getElementById('filters').innerHTML = filters.map(function (item) { return '<button class="filter ' + (state.filter === item[0] ? 'active' : '') + '" data-filter="' + item[0] + '">' + item[1] + '</button>'; }).join('');
      document.querySelectorAll('[data-filter]').forEach(function (button) { button.addEventListener('click', function () { state.filter = button.getAttribute('data-filter'); renderFilters(); renderTree(); }); });
    }
    function renderNode(nodeId, depth, trail) {
      const node = nodes.get(nodeId);
      if (!node || trail.has(nodeId)) return '';
      const groups = childGroups(nodeId).map(function (entry) {
        return [entry[0], entry[1].map(function (child) { return { node: nodes.get(child.id), kinds: child.kinds }; }).filter(function (child) { return Boolean(child.node); })];
      }).filter(function (entry) { return entry[1].length > 0; });
      const children = groups.reduce(function (all, entry) { return all.concat(entry[1].map(function (child) { return child.node; })); }, []);
      const matching = state.filter === 'all' || node.kind === state.filter;
      const isExpanded = state.expanded.has(nodeId);
      const childHtml = isExpanded ? groups.map(function (group) {
        return '<div class="relation-group"><div class="group-title"><span>' + esc(group[0]) + '</span><span>' + group[1].length + '</span></div>' + group[1].map(function (child) {
          return '<div class="edge-label">' + esc(child.kinds.join(' · ')) + '</div>' + renderNode(child.node.id, Math.min(depth + 1, 5), new Set([...trail, nodeId]));
        }).join('') + '</div>';
      }).join('') : '';
      if (!matching && !childHtml) return '';
      const file = relativePath(node.filePath) + (node.line ? ':' + node.line : '');
      const badges = node.kind === 'service' ? serviceBadge(node) : '';
      const selected = state.selectedId === node.id ? ' selected' : '';
      const toggleClass = children.length ? '' : ' empty';
      return '<div class="tree-item depth-' + depth + '"><div class="node-row"><button class="toggle' + toggleClass + '" data-toggle="' + esc(node.id) + '" aria-label="Déplier ou replier">' + (isExpanded ? '▾' : '▸') + '</button><button class="node kind-' + esc(node.kind) + selected + '" data-node="' + esc(node.id) + '" title="' + esc(file) + '"><span class="node-kind">' + esc(kindLabel(node.kind)) + '</span><span class="node-label">' + esc(displayLabel(node)) + '</span>' + badges + '<span class="node-file">' + esc(file) + '</span></button></div>' + (isExpanded && childHtml ? '<div class="tree-children">' + childHtml + '</div>' : '') + '</div>';
    }
    function renderFiltered(ids) {
      return [...ids].map(function (id) { return nodes.get(id); }).filter(function (node) { return node && node.id !== state.routeId && (state.filter === 'all' || node.kind === state.filter) && searchMatches(node); }).sort(function (a, b) { return a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label); }).map(function (node) { return renderNode(node.id, 1, new Set()); }).join('');
    }
    function graphColumn(node) {
      if (node.kind === 'route') return 0;
      if (node.kind === 'component' || node.kind === 'route-hook') return 1;
      if (node.kind === 'service') return state.graphServiceDependencyTargets.has(node.id) ? 3 : 2;
      return 4;
    }
    function graphColumnTitle(column) {
      return ['Route', 'Composants et hooks', 'Services du composant', 'Services utilisés par ces services', 'Détails et interactions'][column];
    }
    function graphCard(node) {
      const file = relativePath(node.filePath) + (node.line ? ':' + node.line : '');
      const selected = state.selectedId === node.id ? ' selected' : '';
      const badges = node.kind === 'service' ? serviceBadge(node) : '';
      const decoration = heatClass(node) + (state.pathNodes.has(node.id) ? ' on-path' : '');
      return '<button class="graph-card kind-' + esc(node.kind) + selected + decoration + '" data-graph-node="' + esc(node.id) + '" title="' + esc(file) + '"><span class="card-topline"><span class="node-kind">' + esc(kindLabel(node.kind)) + '</span>' + badges + '</span><span class="node-label">' + esc(displayLabel(node)) + '</span><span class="node-file">' + esc(file) + '</span></button>';
    }
    function internalChildren(ownerId, ids) {
      return (outgoing.get(ownerId) || []).filter(function (edge) {
        return edge.kind === 'contains' && ids.has(edge.to) && nodes.has(edge.to);
      }).map(function (edge) { return edge.to; }).filter(function (id, index, all) { return all.indexOf(id) === index; });
    }
    function dependencyChildren(ownerId, ids) {
      return (outgoing.get(ownerId) || []).filter(function (edge) {
        return (edge.kind === 'depends-on' || edge.kind === 'calls' || edge.kind === 'provides') && ids.has(edge.to) && nodes.has(edge.to);
      }).map(function (edge) { return { id: edge.to, kind: edge.kind }; }).filter(function (item, index, all) {
        return all.findIndex(function (other) { return other.id === item.id && other.kind === item.kind; }) === index;
      });
    }
    function renderInternalNode(nodeId, ids, trail) {
      if (trail.has(nodeId)) return '';
      const node = nodes.get(nodeId);
      if (!node) return '';
      const children = internalChildren(nodeId, ids);
      const dependencies = dependencyChildren(nodeId, ids);
      const childHtml = children.map(function (childId) { return renderInternalNode(childId, ids, new Set([...trail, nodeId])); }).join('');
      const dependencyHtml = dependencies.map(function (item) {
        const target = nodes.get(item.id);
        return target ? '<div class="internal-node"><span class="internal-relation">' + (item.kind === 'calls' ? 'appelle' : item.kind === 'provides' ? 'provide' : 'dépend de') + '</span>' + graphCard(target) + '</div>' : '';
      }).join('');
      return '<div class="internal-node"><span class="internal-relation">contient</span>' + graphCard(node) + childHtml + dependencyHtml + '</div>';
    }
    function componentChildrenForUsage(ownerId, ids, usage) {
      return (outgoing.get(ownerId) || []).filter(function (edge) {
        const edgeUsage = edge.details && edge.details.usage;
        const matchesUsage = !edgeUsage || String(edgeUsage).split('+').indexOf(usage) >= 0;
        const isInternal = edge.kind === 'contains' || ((edge.kind === 'uses-property' || edge.kind === 'calls') && matchesUsage);
        return isInternal && ids.has(edge.to) && nodes.has(edge.to);
      }).map(function (edge) { return edge.to; }).filter(function (id, index, all) { return all.indexOf(id) === index; });
    }
    function renderComponentPart(owner, ids, usage, title) {
      const children = componentChildrenForUsage(owner.id, ids, usage);
      const content = children.length
        ? children.map(function (childId) { return renderInternalNode(childId, ids, new Set([owner.id])); }).join('')
        : '<span class="component-empty">Aucun élément interne détecté</span>';
      return '<section class="component-part"><div class="component-part-title">' + title + '</div><div class="component-anchor" data-graph-anchor="' + esc(owner.id + '::' + usage) + '">' + title + '</div>' + content + '</section>';
    }
    function renderComponentBlock(node, ids) {
      return '<div class="graph-block">' + graphCard(node) + '<div class="component-parts">' + renderComponentPart(node, ids, 'setup', 'Setup') + renderComponentPart(node, ids, 'template', 'Template') + '</div></div>';
    }
    function renderGraphBlock(node, ids) {
      if (node.kind === 'component') return renderComponentBlock(node, ids);
      const children = internalChildren(node.id, ids);
      if (!children.length) return graphCard(node);
      return '<div class="graph-block">' + graphCard(node) + '<div class="graph-internals"><div class="internal-title">Contenu interne · ' + children.length + '</div>' + children.map(function (childId) { return renderInternalNode(childId, ids, new Set([node.id])); }).join('') + '</div></div>';
    }
    function graphEndpointKey(nodeId, edge, source) {
      const node = nodes.get(nodeId);
      if (!source || !node || node.kind !== 'component') return nodeId;
      const usage = edge.details && edge.details.usage;
      return nodeId + '::' + (usage && String(usage).indexOf('template') >= 0 ? 'template' : 'setup');
    }
    function renderGraph(ids) {
      const visibleNodes = [...ids].map(function (id) { return nodes.get(id); }).filter(function (node) {
        return node && (node.id === state.routeId || ((state.filter === 'all' || node.kind === state.filter) && searchMatches(node)));
      });
      state.graphIds = new Set(visibleNodes.map(function (node) { return node.id; }));
      state.graphServiceDependencyTargets = new Set();
      (GRAPH.edges || []).filter(function (edge) {
        return edge.kind === 'depends-on' && state.graphIds.has(edge.from) && state.graphIds.has(edge.to);
      }).forEach(function (edge) {
        const target = nodes.get(edge.to);
        const source = nodes.get(edge.from);
        if (target && target.kind === 'service' && source && (source.kind === 'service' || source.kind === 'primitive')) {
          state.graphServiceDependencyTargets.add(target.id);
        }
      });
      state.graphInternalOwner = new Map();
      visibleNodes.filter(function (node) { return node.kind === 'route' || node.kind === 'component' || node.kind === 'service'; }).forEach(function (owner) {
        const queue = internalChildren(owner.id, state.graphIds);
        const visited = new Set();
        while (queue.length) {
          const childId = queue.shift();
          if (visited.has(childId)) continue;
          visited.add(childId);
          state.graphInternalOwner.set(childId, owner.id);
          internalChildren(childId, state.graphIds).forEach(function (nestedId) { queue.push(nestedId); });
        }
      });
      const columns = [[], [], [], [], []];
      visibleNodes.filter(function (node) { return !state.graphInternalOwner.has(node.id); }).forEach(function (node) { columns[graphColumn(node)].push(node); });
      columns.forEach(function (column) { column.sort(function (a, b) { return a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label); }); });
      const columnHtml = columns.map(function (column, index) {
        return '<section class="graph-column"><div class="graph-column-title">' + graphColumnTitle(index) + ' <span>(' + column.length + ')</span></div>' + (column.length ? column.map(function (node) { return renderGraphBlock(node, state.graphIds); }).join('') : '<div class="empty">Aucun nœud</div>') + '</section>';
      }).join('');
      return '<div class="graph-scroll"><div class="graph-canvas" id="graph-canvas"><svg class="graph-edges" aria-hidden="true"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#9aa9bf"></path></marker><marker id="arrow-depends" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#00a884"></path></marker><marker id="arrow-primitive-member" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#a7d8ca"></path></marker></defs></svg>' + columnHtml + '</div></div>';
    }
    function drawGraphEdges() {
      const canvas = document.getElementById('graph-canvas');
      if (!canvas) return;
      const svg = canvas.querySelector('.graph-edges');
      const bounds = canvas.getBoundingClientRect();
      const elements = new Map([...canvas.querySelectorAll('[data-graph-node], [data-graph-anchor]')].map(function (element) { return [element.getAttribute('data-graph-node') || element.getAttribute('data-graph-anchor'), element]; }));
      svg.setAttribute('width', canvas.scrollWidth);
      svg.setAttribute('height', canvas.scrollHeight);
      svg.setAttribute('viewBox', '0 0 ' + canvas.scrollWidth + ' ' + canvas.scrollHeight);
      svg.querySelectorAll('path.graph-edge').forEach(function (element) { element.remove(); });
      (GRAPH.edges || []).filter(function (edge) { return state.graphIds.has(edge.from) && state.graphIds.has(edge.to); }).forEach(function (edge) {
        const fromOwner = state.graphInternalOwner.get(edge.from);
        const toOwner = state.graphInternalOwner.get(edge.to);
        if (fromOwner && fromOwner === toOwner && edge.kind === 'contains') return;
        const from = elements.get(graphEndpointKey(edge.from, edge, true));
        const to = elements.get(graphEndpointKey(edge.to, edge, false));
        if (!from || !to) return;
        const fromBox = from.getBoundingClientRect();
        const toBox = to.getBoundingClientRect();
        const fromX = fromBox.left - bounds.left;
        const fromY = fromBox.top - bounds.top;
        const toX = toBox.left - bounds.left;
        const toY = toBox.top - bounds.top;
        let startX;
        let startY;
        let endX;
        let endY;
        let pathData;
        if (Math.abs(toX - fromX) < 35) {
          startX = fromX + fromBox.width / 2;
          startY = fromY + fromBox.height;
          endX = toX + toBox.width / 2;
          endY = toY;
          const bend = Math.max(22, (endY - startY) / 2);
          pathData = 'M ' + startX + ' ' + startY + ' C ' + startX + ' ' + (startY + bend) + ', ' + endX + ' ' + (endY - bend) + ', ' + endX + ' ' + endY;
        } else if (toX > fromX) {
          startX = fromX + fromBox.width;
          startY = fromY + fromBox.height / 2;
          endX = toX;
          endY = toY + toBox.height / 2;
          const bend = Math.max(32, (endX - startX) / 2);
          pathData = 'M ' + startX + ' ' + startY + ' C ' + (startX + bend) + ' ' + startY + ', ' + (endX - bend) + ' ' + endY + ', ' + endX + ' ' + endY;
        } else {
          startX = fromX;
          startY = fromY + fromBox.height / 2;
          endX = toX + toBox.width;
          endY = toY + toBox.height / 2;
          const bend = Math.max(32, (startX - endX) / 2);
          pathData = 'M ' + startX + ' ' + startY + ' C ' + (startX - bend) + ' ' + startY + ', ' + (endX + bend) + ' ' + endY + ', ' + endX + ' ' + endY;
        }
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const sourceNode = nodes.get(edge.from);
        const targetNode = nodes.get(edge.to);
        const primitiveMemberEdge =
          edge.kind === 'depends-on' &&
          sourceNode?.kind === 'primitive' &&
          targetNode?.kind === 'property';
        const propertyUsageClass =
          edge.kind === 'uses-property'
            ? edge.details?.usage === 'template'
              ? ' edge-template'
              : edge.details?.usage === 'setup'
                ? ' edge-setup'
                : edge.details?.usage === 'setup+template'
                  ? ' edge-both'
                  : ''
            : '';
        path.setAttribute(
          'class',
          'graph-edge edge-' + edge.kind +
            (primitiveMemberEdge ? ' edge-primitive-member' : '') +
            propertyUsageClass +
            (state.pathEdges.has(edgeKey(edge)) ? ' edge-on-path' : ''),
        );
        path.setAttribute('d', pathData);
        path.setAttribute(
          'marker-end',
          primitiveMemberEdge
            ? 'url(#arrow-primitive-member)'
            : edge.kind === 'depends-on'
              ? 'url(#arrow-depends)'
              : 'url(#arrow)',
        );
        path.setAttribute('data-kind', edge.kind);
        svg.appendChild(path);
      });
    }
    function renderTree() {
      const route = nodes.get(state.routeId);
      const tree = document.getElementById('tree');
      if (!route) { tree.innerHTML = '<div class="empty">Aucune route disponible dans ce projet.</div>'; return; }
      const ids = routeReachability.get(route.id) || new Set();
      document.getElementById('route-title').textContent = route.label;
      document.getElementById('route-subtitle').textContent = ids.size + ' nœuds accessibles · ' + (serviceRoutesForRoute(route.id).length) + ' services · les badges orange signalent les dépendances partagées.';
      tree.innerHTML = renderGraph(ids) || '<div class="empty">Aucune dépendance détectée.</div>';
      tree.querySelectorAll('[data-graph-node]').forEach(function (button) { button.addEventListener('click', function () { selectNode(button.getAttribute('data-graph-node')); }); });
      requestAnimationFrame(drawGraphEdges);
    }
    function serviceRoutesForRoute(routeId) {
      const ids = routeReachability.get(routeId) || new Set();
      return services.filter(function (service) { return ids.has(service.id); });
    }
    function relationList(title, edges, targetKey) {
      if (!edges.length) return '';
      return '<div class="detail-section"><h3>' + title + '</h3><ul class="detail-list">' + edges.map(function (edge) { const target = nodes.get(edge[targetKey]); const relation = edge.kind === 'depends-on' ? '' : edge.kind; return target ? '<li>' + (relation ? '<span class="relation-kind">' + esc(relation) + '</span>' : '') + '<button data-detail-node="' + esc(target.id) + '">' + esc(target.label) + '</button></li>' : ''; }).join('') + '</ul></div>';
    }
    function renderDetails() {
      const node = nodes.get(state.selectedId);
      const container = document.getElementById('details');
      if (!node) { container.innerHTML = '<div class="detail-empty">Cliquez sur un nœud pour voir ses détails.</div>'; return; }
      const outgoingEdges = outgoing.get(node.id) || [];
      const incomingEdges = incoming.get(node.id) || [];
      const location = relativePath(node.filePath) + (node.line ? ':' + node.line : '');
      const users = node.kind === 'service' ? (serviceRoutes.get(node.id) || []) : [];
      let html = '<div class="detail-head"><span class="badge">' + esc(kindLabel(node.kind)) + '</span><h2>' + esc(node.label) + '</h2><p>' + esc(location || 'Emplacement inconnu') + '</p></div>';
      if (users.length > 1) {
        html += '<div class="callout"><strong>Service partagé</strong><br>Utilisé par ' + users.length + ' routes. Cette dépendance dépasse la route sélectionnée.</div><div class="detail-section"><h3>Routes utilisatrices</h3><ul class="detail-list">' + users.map(function (route) { return '<li><span class="relation-kind">route</span><button data-route-detail="' + esc(route.id) + '">' + esc(route.label) + '</button></li>'; }).join('') + '</ul></div>';
      } else if (node.kind === 'service') {
        html += '<div class="detail-section"><div class="badge">spécifique à la route affichée</div></div>';
      }
      html += renderMetrics(node) + renderDoc(node) + renderPathControls(node);
      const details = Object.entries(node.details || {});
      if (details.length) html += '<div class="detail-section"><h3>Métadonnées</h3><table class="meta-table">' + details.map(function (entry) { return '<tr><th>' + esc(entry[0]) + '</th><td>' + esc(Array.isArray(entry[1]) ? entry[1].join(', ') : typeof entry[1] === 'object' ? JSON.stringify(entry[1]) : entry[1]) + '</td></tr>'; }).join('') + '</table></div>';
      html += relationList('Dépend de / contient', outgoingEdges, 'to');
      html += relationList('Utilisé par', incomingEdges, 'from');
      html += '<div class="detail-section"><h3>Preuve</h3><p class="badge">' + (outgoingEdges.concat(incomingEdges).some(function (edge) { return edge.evidence === 'type'; }) ? 'TypeScript + AST' : 'AST') + '</p></div>';
      container.innerHTML = html;
      container.querySelectorAll('[data-detail-node]').forEach(function (button) { button.addEventListener('click', function () { selectNode(button.getAttribute('data-detail-node')); }); });
      container.querySelectorAll('[data-route-detail]').forEach(function (button) { button.addEventListener('click', function () { selectRoute(button.getAttribute('data-route-detail')); }); });
      container.querySelectorAll('[data-path-from]').forEach(function (button) { button.addEventListener('click', function () { state.pathFrom = button.getAttribute('data-path-from'); updatePath(); }); });
      container.querySelectorAll('[data-path-to]').forEach(function (button) { button.addEventListener('click', function () { state.pathTo = button.getAttribute('data-path-to'); updatePath(); }); });
      container.querySelectorAll('[data-path-clear]').forEach(function (button) { button.addEventListener('click', function () { state.pathFrom = null; state.pathTo = null; updatePath(); }); });
    }
    function edgeKey(edge) {
      return edge.from + '|' + edge.kind + '|' + edge.to;
    }
    function heatRatio(node) {
      const metrics = node.metrics || {};
      if (state.heatmap === 'complexity') return metrics.cyclomaticTotal == null ? null : Math.log(metrics.cyclomaticTotal) / Math.log(heatMax.complexity);
      if (state.heatmap === 'fan-in') return metrics.fanIn == null ? null : metrics.fanIn / heatMax.fanIn;
      if (state.heatmap === 'coverage') {
        if (!metrics.coverage) return null;
        return metrics.coverage.statements === 0 ? 0 : 1 - metrics.coverage.covered / metrics.coverage.statements;
      }
      return undefined;
    }
    function heatClass(node) {
      const ratio = heatRatio(node);
      if (ratio === undefined) return '';
      if (ratio === null) return ' heat-unknown';
      return ' heat-' + Math.min(4, Math.floor(ratio * 5));
    }
    function unknownValue() {
      return '<span class="unknown">inconnu</span>';
    }
    function metricValue(value) {
      return value == null ? unknownValue() : esc(value);
    }
    function renderMetrics(node) {
      const metrics = node.metrics;
      if (!metrics) return '<div class="detail-section"><h3>Métriques</h3><p class="unknown">Ce graphe ne porte pas de métriques.</p></div>';
      const coverage = metrics.coverage
        ? esc(metrics.coverage.covered + ' / ' + metrics.coverage.statements + (metrics.coverage.statements ? ' (' + Math.round((100 * metrics.coverage.covered) / metrics.coverage.statements) + ' %)' : ''))
        : unknownValue();
      const rows = [
        ['Complexité propre', metricValue(metrics.cyclomaticOwn)],
        ['Complexité totale', metricValue(metrics.cyclomaticTotal)],
        ['Lignes', metricValue(metrics.lines)],
        ['Fan-in', metricValue(metrics.fanIn)],
        ['Fan-out', metricValue(metrics.fanOut)],
        ['Couverture', coverage],
      ];
      return '<div class="detail-section"><h3>Métriques</h3><table class="meta-table">' + rows.map(function (row) { return '<tr><th>' + row[0] + '</th><td>' + row[1] + '</td></tr>'; }).join('') + '</table></div>';
    }
    function renderDoc(node) {
      const doc = node.doc || {};
      let html = '';
      if (doc.summary || doc.tags) {
        html += '<div class="detail-section"><h3>Documentation</h3>' + (doc.summary ? '<p>' + esc(doc.summary) + '</p>' : '') + Object.entries(doc.tags || {}).map(function (entry) { return '<p><span class="badge">@' + esc(entry[0]) + '</span> ' + esc(entry[1].filter(Boolean).join(' · ')) + '</p>'; }).join('') + '</div>';
      }
      if (doc.rationale && doc.rationale.length) {
        html += '<div class="detail-section"><h3>Justifications</h3><ul class="detail-list">' + doc.rationale.map(function (note) { return '<li>' + esc(note) + '</li>'; }).join('') + '</ul></div>';
      }
      const pages = (incoming.get(node.id) || []).filter(function (edge) { return edge.kind === 'documents'; }).map(function (edge) { return nodes.get(edge.from); }).filter(Boolean);
      if (pages.length) {
        html += '<div class="detail-section"><h3>Pages de documentation</h3><ul class="detail-list">' + pages.map(function (page) { return '<li><span class="relation-kind">page</span>' + esc(page.label) + ' · ' + esc(relativePath(page.filePath)) + '</li>'; }).join('') + '</ul></div>';
      }
      return html;
    }
    function findPath(fromId, toId) {
      const previous = new Map([[fromId, null]]);
      const queue = [fromId];
      while (queue.length && !previous.has(toId)) {
        const current = queue.shift();
        (outgoing.get(current) || []).forEach(function (edge) {
          if (previous.has(edge.to)) return;
          previous.set(edge.to, edge);
          queue.push(edge.to);
        });
      }
      if (!previous.has(toId)) return { nodes: [], edges: [] };
      const edges = [];
      let cursor = toId;
      while (cursor !== fromId) {
        const edge = previous.get(cursor);
        edges.unshift(edge);
        cursor = edge.from;
      }
      return { nodes: [fromId].concat(edges.map(function (edge) { return edge.to; })), edges: edges };
    }
    function updatePath() {
      state.path = state.pathFrom && state.pathTo ? findPath(state.pathFrom, state.pathTo) : null;
      state.pathNodes = new Set(state.path ? state.path.nodes : []);
      state.pathEdges = new Set(state.path ? state.path.edges.map(edgeKey) : []);
      renderTree();
      renderDetails();
    }
    function renderPathControls(node) {
      let html = '<div class="detail-section"><h3>Recherche de chemin</h3><div class="path-actions"><button class="filter" data-path-from="' + esc(node.id) + '">Chemin depuis</button><button class="filter" data-path-to="' + esc(node.id) + '">Chemin vers</button>' + (state.pathFrom || state.pathTo ? '<button class="filter" data-path-clear="true">Effacer</button>' : '') + '</div>';
      if (state.pathFrom || state.pathTo) {
        const from = nodes.get(state.pathFrom);
        const to = nodes.get(state.pathTo);
        html += '<p class="path-ends">Depuis <strong>' + (from ? esc(from.label) : '…') + '</strong> vers <strong>' + (to ? esc(to.label) : '…') + '</strong></p>';
        if (state.path && state.path.nodes.length) {
          html += '<ol class="path-steps">' + state.path.nodes.map(function (id, index) {
            const step = nodes.get(id);
            const edge = index > 0 ? state.path.edges[index - 1] : null;
            return '<li>' + (edge ? '<span class="relation-kind">' + esc(edge.kind) + '</span>' : '') + '<button data-detail-node="' + esc(id) + '">' + esc(step ? step.label : id) + '</button></li>';
          }).join('') + '</ol>';
        } else if (state.path) {
          html += '<p class="callout">Aucun chemin dans ce sens : les relations se suivent dans leur direction.</p>';
        }
      }
      return html + '</div>';
    }
    function renderHotspots() {
      const container = document.getElementById('hotspots');
      document.getElementById('hotspot-count').textContent = String(HOTSPOTS.length);
      if (!HOTSPOTS.length) { container.innerHTML = '<div class="empty">Aucune complexité mesurée.</div>'; return; }
      container.innerHTML = HOTSPOTS.map(function (hotspot) {
        const node = nodes.get(hotspot.id);
        if (!node) return '';
        return '<button class="route-button" data-hotspot="' + esc(node.id) + '" title="' + esc(relativePath(node.filePath)) + '"><span class="route-label">' + esc(node.label) + '</span><span class="route-meta"><span class="badge">' + esc(kindLabel(node.kind)) + '</span><span class="hotspot-score">' + esc(hotspot.score) + '</span></span></button>';
      }).join('');
      container.querySelectorAll('[data-hotspot]').forEach(function (button) { button.addEventListener('click', function () { selectNode(button.getAttribute('data-hotspot')); }); });
    }
    function renderStats() {
      const sharedCount = services.filter(function (service) { return (serviceRoutes.get(service.id) || []).length > 1; }).length;
      const uncovered = GRAPH.nodes.filter(function (node) { return node.metrics && node.metrics.coverage && node.metrics.coverage.statements > 0 && node.metrics.coverage.covered === 0; }).length;
      document.getElementById('stats').innerHTML = '<span><strong>' + routes.length + '</strong>routes</span><span><strong>' + GRAPH.nodes.length + '</strong>nœuds</span><span><strong>' + sharedCount + '</strong>services partagés</span><span><strong>' + HOTSPOTS.length + '</strong>points chauds</span>' + (hasCoverage ? '<span><strong>' + uncovered + '</strong>nœuds non couverts</span>' : '');
    }
    document.getElementById('search').addEventListener('input', function (event) { state.search = event.target.value.trim(); renderRoutes(); renderTree(); });
    renderStats();
    renderHotspots();
    const heatSelect = document.getElementById('heatmap');
    heatSelect.querySelector('option[value=coverage]').disabled = !hasCoverage;
    heatSelect.addEventListener('change', function (event) {
      state.heatmap = event.target.value;
      document.getElementById('heat-legend').hidden = state.heatmap === 'none';
      renderTree();
    });
    renderFilters();
    if (state.routeId) selectRoute(state.routeId); else { renderRoutes(); renderTree(); renderDetails(); }
  </script>
</body>
</html>
`;
}

function collectServices(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  for (const sourceFile of sourceFiles) {
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      if (call.getExpression().getText() !== 'craftService') continue;
      const config = call
        .getArguments()[0]
        ?.asKind(SyntaxKind.ObjectLiteralExpression);
      const name =
        getStringProperty(config, 'name') ??
        inferNameFromServiceDeclaration(call);
      if (!name) continue;
      const node = addNode(
        builder,
        {
          id: `service:${sourceFile.getFilePath()}:${name}`,
          kind: 'service',
          label: name,
          filePath: sourceFile.getFilePath(),
          line: call.getStartLineNumber(),
          details: {
            scope:
              getStringProperty(config, 'scope') ??
              getStringProperty(config, 'providedIn'),
            appStart: getBooleanProperty(config, 'appStart') === true,
            browserBoundary:
              getBooleanProperty(config, 'browserBoundary') === true,
            outputProperties: [],
          },
        },
        call,
      );
      const service: ServiceInfo = {
        node,
        helpers: new Set(),
        call,
        outputPropertyNames: new Set(),
      };
      const declaration = call.getFirstAncestorByKind(
        SyntaxKind.VariableDeclaration,
      );
      if (declaration) {
        addBindingNames(declaration.getNameNode(), service.helpers);
      }
      for (const helper of service.helpers) {
        const binding = findBindingElement(declaration?.getNameNode(), helper);
        const key = symbolKey(binding?.getNameNode().getSymbol());
        if (key) builder.serviceByHelperKey.set(key, service);
        const services = builder.servicesByHelperName.get(helper) ?? [];
        if (!services.includes(service)) services.push(service);
        builder.servicesByHelperName.set(helper, services);
      }
      service.outputType = [...service.helpers]
        .map((helper) =>
          call.getType().getProperty(helper)?.getTypeAtLocation(call),
        )
        .map((type) => getServiceHelperOutputType(type))
        .find((type) => type !== undefined);
      for (const property of service.outputType?.getProperties() ?? []) {
        service.outputPropertyNames.add(property.getName());
      }
      if (node.details) {
        // `__@iterator@411` ends with an id of the compiler, which follows
        // unrelated changes of the program.
        node.details['outputProperties'] = [...service.outputPropertyNames].map(
          (name) => name.replace(/^(__@.+)@\d+$/, '$1'),
        );
        node.details['helpers'] = [...service.helpers];
      }
      builder.services.push(service);
    }
  }
  for (const service of builder.services) {
    collectProvides(builder, service.node.id, service.call.getArguments()[0]);
  }
  collectServiceAccess(builder, sourceFiles);
}

/**
 * Records the Craft services that a `provideFnWrapper` body can yield.
 * Unlike a normal service, a function wrapper can run in every injection
 * context that executes a Craft factory, so its dependencies need a separate
 * architecture check against root providers.
 */
function collectFnWrappers(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  for (const sourceFile of sourceFiles) {
    let ordinal = 0;
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      if (!isProvideFnWrapperCall(call)) continue;
      const callbackArgument = call.getArguments()[1];
      if (!callbackArgument) continue;
      const callback = resolveFnWrapperCallback(callbackArgument);
      const line = call.getStartLineNumber();
      const callbackName = Node.isIdentifier(callbackArgument)
        ? callbackArgument.getText()
        : callback && Node.isFunctionDeclaration(callback) && callback.getName()
          ? callback.getName()
          : 'inline callback';
      const label = `provideFnWrapper@${sourceFile.getBaseName()}:${line}`;
      const id = `fn-wrapper:${sourceFile.getFilePath()}:${line}:${ordinal++}`;
      const requirements = new Map<
        string,
        { service: ServiceInfo; call: CallExpression }
      >();
      const unresolvedInjectionCalls = new Set<string>();
      if (callback) {
        collectFnWrapperRequirements(
          builder,
          callback,
          sourceFile,
          requirements,
          unresolvedInjectionCalls,
        );
      }
      addNode(
        builder,
        {
          id,
          kind: 'fn-wrapper',
          label,
          filePath: sourceFile.getFilePath(),
          line,
          details: {
            callback: callbackName,
            callbackResolved: callback !== undefined,
            dependencyCount: requirements.size,
            unresolvedInjectionCalls: [...unresolvedInjectionCalls],
          },
        },
        call,
      );
      for (const { service, call: dependencyCall } of requirements.values()) {
        addEdge(
          builder,
          id,
          service.node.id,
          'depends-on',
          'ast',
          {
            via: 'fn-wrapper-yield',
          },
          {
            filePath: sourceFile.getFilePath(),
            line: dependencyCall.getStartLineNumber(),
            symbol: service.node.label,
            pattern: 'service helper called in provideFnWrapper callback',
          },
        );
      }
    }
  }
}

function collectFnWrapperRequirements(
  builder: GraphBuilder,
  callback: Node,
  registrationFile: SourceFile,
  requirements: Map<string, { service: ServiceInfo; call: CallExpression }>,
  unresolvedInjectionCalls: Set<string>,
): void {
  const pending: { body: Node; depth: number }[] = [
    { body: callback, depth: 0 },
  ];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const current = pending.pop()!;
    const key = `${current.body.getSourceFile().getFilePath()}:${current.body.getStart()}`;
    if (visited.has(key)) continue;
    visited.add(key);
    for (const nestedCall of descendantsOfKind(
      current.body,
      SyntaxKind.CallExpression,
    )) {
      const service = findServiceForCall(builder, nestedCall);
      if (service) {
        requirements.set(service.node.id, { service, call: nestedCall });
        continue;
      }
      if (isUnresolvedInjectionCall(nestedCall)) {
        unresolvedInjectionCalls.add(
          rootIdentifier(nestedCall.getExpression())?.getText() ??
            nestedCall.getExpression().getText(),
        );
        continue;
      }
      // Follow nearby helpers within the wrapper's own file. Crossing into
      // arbitrary imported call graphs would turn a focused DI check into a
      // whole-program call graph; imported `inject*` helpers are surfaced
      // above as unresolved instead.
      if (current.depth >= 3) continue;
      const identifier = rootIdentifier(nestedCall.getExpression());
      if (!identifier) continue;
      const helper = resolveFnWrapperCallback(identifier);
      if (
        helper &&
        helper.getSourceFile() === registrationFile &&
        helper !== callback
      ) {
        pending.push({ body: helper, depth: current.depth + 1 });
      }
    }
  }
}

function resolveFnWrapperCallback(argument: Node): Node | undefined {
  let callback = argument;
  while (
    Node.isParenthesizedExpression(callback) ||
    Node.isAsExpression(callback) ||
    Node.isTypeAssertion(callback) ||
    Node.isNonNullExpression(callback)
  ) {
    callback = callback.getExpression();
  }
  if (
    Node.isArrowFunction(callback) ||
    Node.isFunctionExpression(callback) ||
    Node.isFunctionDeclaration(callback)
  ) {
    return callback;
  }
  if (Node.isIdentifier(callback)) {
    const symbol =
      callback.getSymbol()?.getAliasedSymbol() ?? callback.getSymbol();
    for (const declaration of symbol?.getDeclarations() ?? []) {
      const functionLike = functionLikeFromDeclaration(declaration);
      if (functionLike) return functionLike;
    }
  }
  return undefined;
}

function isProvideFnWrapperCall(call: CallExpression): boolean {
  const identifier = rootIdentifier(call.getExpression());
  if (!identifier) return false;
  if (identifier.getText() === 'provideFnWrapper') return true;
  const symbol = identifier.getSymbol();
  const resolved = symbol?.getAliasedSymbol() ?? symbol;
  return (resolved?.getDeclarations() ?? []).some((declaration) => {
    const name =
      Node.isFunctionDeclaration(declaration) ||
      Node.isMethodDeclaration(declaration)
        ? declaration.getName()
        : undefined;
    return name === 'provideFnWrapper';
  });
}

function functionLikeFromDeclaration(declaration: Node): Node | undefined {
  if (
    Node.isArrowFunction(declaration) ||
    Node.isFunctionExpression(declaration) ||
    Node.isFunctionDeclaration(declaration)
  ) {
    return declaration;
  }
  if (Node.isVariableDeclaration(declaration)) {
    let initializer = declaration.getInitializer();
    while (
      initializer &&
      (Node.isParenthesizedExpression(initializer) ||
        Node.isAsExpression(initializer) ||
        Node.isTypeAssertion(initializer) ||
        Node.isNonNullExpression(initializer))
    ) {
      initializer = initializer.getExpression();
    }
    if (
      initializer &&
      (Node.isArrowFunction(initializer) ||
        Node.isFunctionExpression(initializer))
    ) {
      return initializer;
    }
  }
  return undefined;
}

function isUnresolvedInjectionCall(call: CallExpression): boolean {
  const expression = call.getExpression();
  const identifier = rootIdentifier(expression);
  const helperName = identifier?.getText() ?? expression.getText();
  if (/^(?:ɵ)?inject(?:$|[A-Z])/.test(helperName)) return true;
  return (
    Node.isPropertyAccessExpression(expression) &&
    expression.getName() === 'get' &&
    Node.isIdentifier(expression.getExpression()) &&
    expression.getExpression().getText() === 'injector'
  );
}

/**
 * Where each service is read, as `accessCount` / `accessSites` on its node,
 * and where it is provided, as `provideCount`.
 *
 * Counted from the references to the service's own bindings, not from graph
 * edges: a template reads `StatusView.statusEmoji` and a service reads
 * `yield* ClientUnits()` without either leaving a relation behind, and only a
 * reference sees every shape. A binding named `provide…` provisions the
 * service; any other reference to its accessor reads it. Spec files do not
 * count: a service only a test reads is still dead in the application.
 */
function collectServiceAccess(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  const accessorNames = new Set<string>();
  const provisionNames = new Set<string>();
  for (const service of builder.services) {
    for (const helper of service.helpers) {
      (isProvisionHelper(helper) ? provisionNames : accessorNames).add(helper);
    }
  }
  const accessSites = new Map<
    ServiceInfo,
    { filePath: string; line: number }[]
  >();
  const provideCount = new Map<ServiceInfo, number>();

  for (const sourceFile of sourceFiles) {
    if (/\.(spec|test)\.tsx?$/.test(sourceFile.getFilePath())) continue;
    for (const identifier of descendantsOfKind(
      sourceFile,
      SyntaxKind.Identifier,
    )) {
      const text = identifier.getText();
      const provision = provisionNames.has(text);
      if (!provision && !accessorNames.has(text)) continue;
      if (isServiceBindingSite(identifier)) continue;
      const key = symbolKey(identifier.getSymbol());
      const byName = builder.servicesByHelperName.get(text) ?? [];
      // `other.Name` names a property, not the binding: only the compiler's
      // own resolution may say it is one. The name match is for a binding it
      // could not follow across a path mapping.
      const isPropertyName = isMemberNamePosition(identifier);
      const service =
        (key && builder.serviceByHelperKey.get(key)) ||
        (!isPropertyName && byName.length === 1 ? byName[0] : undefined);
      if (!service) continue;
      const own = service.call;
      if (
        own.getSourceFile() === sourceFile &&
        identifier.getStart() >= own.getStart() &&
        identifier.getEnd() <= own.getEnd()
      ) {
        continue;
      }
      if (provision) {
        provideCount.set(service, (provideCount.get(service) ?? 0) + 1);
        continue;
      }
      builder.serviceReferences.push({ service, identifier });
      const sites = accessSites.get(service) ?? [];
      sites.push({
        filePath: sourceFile.getFilePath(),
        line: identifier.getStartLineNumber(),
      });
      accessSites.set(service, sites);
    }
  }

  for (const service of builder.services) {
    if (!service.node.details) continue;
    const sites = accessSites.get(service) ?? [];
    service.node.details['accessCount'] = sites.length;
    service.node.details['accessSites'] = sites.slice(0, 5);
    service.node.details['provideCount'] = provideCount.get(service) ?? 0;
  }
}

function isMemberNamePosition(
  identifier: import('./graph-ast.js').Identifier,
): boolean {
  const parent = identifier.getParent();
  return (
    (Node.isPropertyAccessExpression(parent) &&
      parent.getNameNode() === identifier) ||
    (Node.isPropertyAssignment(parent) && parent.getNameNode() === identifier)
  );
}

function isProvisionHelper(helper: string): boolean {
  return /^provide[A-Z]/.test(helper);
}

/**
 * A name that declares, imports or re-exports a binding is not a read of it,
 * and neither is `typeof X` in a type position.
 */
function isServiceBindingSite(
  identifier: import('./graph-ast.js').Identifier,
): boolean {
  const parent = identifier.getParent();
  if (
    Node.isImportSpecifier(parent) ||
    Node.isExportSpecifier(parent) ||
    Node.isImportClause(parent) ||
    Node.isNamespaceImport(parent)
  ) {
    return true;
  }
  if (
    (Node.isBindingElement(parent) || Node.isVariableDeclaration(parent)) &&
    parent.getNameNode() === identifier
  ) {
    return true;
  }
  return identifier.getFirstAncestorByKind(SyntaxKind.TypeQuery) !== undefined;
}

/**
 * The relations the call-driven analysis cannot see, from the references.
 *
 * `analyzeComponents` and `analyzeServiceBodies` link a service when they meet
 * a *call* to it that they can bind. A template that reads
 * `StatusView.statusEmoji`, a service that reads `yield* ClientUnits()` through
 * an import, or `.pipe(withProviders(...))` leaves no such call, and
 * the graph would call the service unused. Every reference the access scan
 * counted is therefore given its owner here, and an edge when none exists:
 *
 * - a read: `owner depends-on service`, and `uses-property` on the member read;
 * - a provision in `withProviders` / `withDynamicProviders`:
 *   `component provides service`.
 *
 * An edge already drawn is left alone — it carries more than this pass knows
 * (a loader role, a primitive owner). A reference with no owner (a helper
 * function at module level) is counted on the service as `unownedAccessCount`.
 */
function linkServiceReferences(builder: GraphBuilder): void {
  const ownerByCall = new Map<Node, DependencyGraphNode>();
  for (const component of builder.components) {
    ownerByCall.set(component.call, component.node);
  }
  for (const service of builder.services) {
    ownerByCall.set(service.call, service.node);
  }
  const routeByObject = new Map<Node, DependencyGraphNode>();
  for (const routes of builder.routeFiles.values()) {
    for (const route of routes) {
      routeByObject.set(route.object, route.node);
      if (route.exceptionHandlers) {
        routeByObject.set(route.exceptionHandlers, route.node);
      }
    }
  }
  for (const config of builder.appConfigs) {
    ownerByCall.set(config.call, config.node);
  }

  const ownerOf = (node: Node): DependencyGraphNode | undefined => {
    for (const ancestor of node.getAncestors()) {
      const byCall = ownerByCall.get(ancestor);
      if (byCall) return byCall;
      const byRoute = routeByObject.get(ancestor);
      if (byRoute) return byRoute;
      // `craftComponent(...).pipe(withProviders(...))`: the pipe is
      // the parent of the component call's value, not an ancestor of its call.
      if (Node.isCallExpression(ancestor)) {
        const expression = ancestor.getExpression();
        if (
          Node.isPropertyAccessExpression(expression) &&
          expression.getName() === 'pipe'
        ) {
          const piped = ownerByCall.get(pipeChainRoot(ancestor));
          if (piped) return piped;
        }
      }
    }
    return undefined;
  };

  const unowned = new Map<
    ServiceInfo,
    { filePath: string; line: number; in: string }[]
  >();
  for (const { service, identifier } of builder.serviceReferences) {
    const owner = ownerOf(identifier);
    if (!owner) {
      const sites = unowned.get(service) ?? [];
      sites.push({
        filePath: identifier.getSourceFile().getFilePath(),
        line: identifier.getStartLineNumber(),
        in: enclosingDeclarationName(identifier),
      });
      unowned.set(service, sites);
      continue;
    }
    if (owner.id === service.node.id) continue;

    const members = readMemberPath(identifier);
    const dependsOn = `${owner.id}:depends-on:${service.node.id}`;
    if (!builder.edges.has(dependsOn)) {
      addEdge(builder, owner.id, service.node.id, 'depends-on', 'ast', {
        ...(members.length > 0 ? { member: members.join('.') } : {}),
        access: members.length > 0 ? 'read' : 'reference',
        via: 'reference',
      });
    }
    if (owner.kind !== 'component') continue;
    // A component's reads are listed member by member, as the call-driven
    // analysis does for the ones it binds.
    let parentId = service.node.id;
    for (let index = 0; index < members.length; index += 1) {
      const name = members[index] ?? '';
      if (index > 0 && NON_DEPENDENCY_PROPERTY_NAMES.has(name)) break;
      const path = members.slice(0, index + 1).join('.');
      const property = addNode(builder, {
        id: `property:${service.node.id}:${path}`,
        kind: 'property',
        label: `${service.node.label}.${path}`,
        filePath: service.node.filePath,
        line: service.node.line,
        details: { usedIn: 'template' },
      });
      addEdge(builder, parentId, property.id, 'contains', 'type', {
        property: name,
      });
      if (!builder.edges.has(`${owner.id}:uses-property:${property.id}`)) {
        const templateRole = templateRoleOf(identifier);
        const templateHandlerId = templateHandlerIdOf(identifier);
        const templateEventHandlerId = templateEventHandlerIdOf(
          builder,
          identifier,
        );
        const templateContexts = templateContextsOf(identifier);
        addEdge(builder, owner.id, property.id, 'uses-property', 'ast', {
          property: name,
          usage: 'template',
          ...(templateRole ? { templateRole } : {}),
          ...(templateHandlerId ? { templateHandlerId } : {}),
          ...(templateEventHandlerId ? { templateEventHandlerId } : {}),
          ...(templateContexts ? { templateContexts } : {}),
        });
      }
      parentId = property.id;
    }
  }

  for (const service of builder.services) {
    if (!service.node.details) continue;
    const sites = unowned.get(service) ?? [];
    service.node.details['unownedAccessCount'] = sites.length;
    service.node.details['unownedAccessSites'] = sites.slice(0, 5);
  }
  linkPipedProviders(builder);
  linkGenericComponentProviders(builder);
}

/**
 * The module-level declaration a reference sits in, for a read no graph node
 * owns (a guard, a provider factory, a helper): the graph keeps the proof on
 * the service, since it has no node to draw an edge from.
 */
function enclosingDeclarationName(node: Node): string {
  for (const ancestor of node.getAncestors()) {
    if (!Node.isSourceFile(ancestor.getParent())) continue;
    if (Node.isVariableStatement(ancestor)) {
      return ancestor.getDeclarations()[0]?.getName() ?? '(module)';
    }
    if (
      Node.isFunctionDeclaration(ancestor) ||
      Node.isClassDeclaration(ancestor)
    ) {
      return ancestor.getName() ?? '(module)';
    }
    return '(module)';
  }
  return '(module)';
}

/** `View.a.b.c` → `['a', 'b', 'c']`; a bare `View` or `View()` → `[]`. */
function readMemberPath(
  identifier: import('./graph-ast.js').Identifier,
): string[] {
  const names: string[] = [];
  let current: Node = identifier;
  for (;;) {
    const parent: Node | undefined = current.getParent();
    if (
      !parent ||
      !Node.isPropertyAccessExpression(parent) ||
      parent.getExpression() !== current
    ) {
      return names;
    }
    names.push(parent.getName());
    current = parent;
  }
}

/**
 * Resolve the import binding, not the spelling of a provider operator. The
 * binding is followed through relative re-exports (`export { withProviders }
 * from '@craft-ts/core'` in a barrel, `export *`, a renamed hop) up to the
 * module that declares it: what counts is the file of origin.
 */
function pipedProviderOperatorName(callee: Node) {
  const expression = unwrapValueExpression(callee);
  if (Node.isIdentifier(expression)) {
    return providerOperatorOfSymbol(expression.getSymbol());
  }
  const receiver =
    Node.isPropertyAccessExpression(expression) ||
    Node.isElementAccessExpression(expression)
      ? expression.getExpression()
      : undefined;
  if (!Node.isIdentifier(receiver)) return undefined;
  const declaration = receiver
    .getSymbol()
    ?.getDeclarations()
    .find(Node.isNamespaceImport)
    ?.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
  if (!declaration) return undefined;
  const name = Node.isPropertyAccessExpression(expression)
    ? expression.getName()
    : expression
        ?.asKind(SyntaxKind.ElementAccessExpression)
        ?.getArgumentExpression()
        ?.asKind(SyntaxKind.StringLiteral)
        ?.getLiteralText();
  const direct = providerOperators.providerOperatorName(
    name,
    declaration.getModuleSpecifierValue(),
  );
  if (direct) return direct;
  // A namespace over a local module: follow the member it re-exports.
  const member = declaration
    .getModuleSpecifierSourceFile()
    ?.getExportSymbols()
    .find((exported) => exported.getName() === name);
  return providerOperatorOfSymbol(member);
}

/** The operator an imported or re-exported binding ends up designating. */
function providerOperatorOfSymbol(symbol: TsMorphSymbol | undefined) {
  const seen = new Set<TsMorphSymbol>();
  let current = symbol;
  while (current && !seen.has(current)) {
    seen.add(current);
    for (const declaration of current.getDeclarations()) {
      const specifier = Node.isImportSpecifier(declaration)
        ? {
            name: declaration.getName(),
            module: declaration
              .getImportDeclaration()
              .getModuleSpecifierValue(),
          }
        : Node.isExportSpecifier(declaration)
          ? {
              name: declaration.getName(),
              module: declaration
                .getExportDeclaration()
                .getModuleSpecifierValue(),
            }
          : undefined;
      const operator =
        specifier?.module !== undefined
          ? providerOperators.providerOperatorName(
              specifier.name,
              specifier.module,
            )
          : undefined;
      if (operator) return operator;
    }
    const next = current.hasFlags(SymbolFlags.Alias)
      ? current.getImmediatelyAliasedSymbol()
      : undefined;
    // `export *` has no specifier to read: the hop resolves straight to the
    // declaration, which is then tested through the file it lives in.
    if (!next) return operatorDeclaredInCraftPackage(current);
    current = next;
  }
  return undefined;
}

const CRAFT_OPERATOR_ORIGINS: Readonly<Record<string, RegExp>> = {
  withProviders:
    /(^|\/)(libs\/core\/src\/lib\/with-providers\.ts|node_modules\/@craft-ts\/core\/.*\.d\.ts)$/,
  withDynamicProviders:
    /(^|\/)(libs\/component\/src\/lib\/composition\.ts|node_modules\/@craft-ts\/component\/.*\.d\.ts)$/,
};

/** The operator a symbol declares, when its file is the Craft package's own. */
function operatorDeclaredInCraftPackage(symbol: TsMorphSymbol) {
  for (const [name, origin] of Object.entries(CRAFT_OPERATOR_ORIGINS)) {
    if (symbol.getName() !== name) continue;
    if (
      symbol
        .getDeclarations()
        .some((declaration) =>
          origin.test(declaration.getSourceFile().getFilePath()),
        )
    ) {
      return name;
    }
  }
  return undefined;
}

function pipedProviderOperators(pipe: CallExpression) {
  return pipe.getArguments().flatMap((argument) => {
    const operator = unwrapValueExpression(argument);
    if (!Node.isCallExpression(operator)) return [];
    const name = pipedProviderOperatorName(operator.getExpression());
    return name ? [{ operator, name }] : [];
  });
}

/** Providers belong to the receiver of `.pipe`, not the enclosing template. */
function linkPipedProviders(builder: GraphBuilder): void {
  const hosts = new Map<Node, DependencyGraphNode>([
    ...builder.components.map(({ call, node }) => [call, node] as const),
    ...builder.appConfigs.map(({ call, node }) => [call, node] as const),
    ...builder.services.map(({ call, node }) => [call, node] as const),
  ]);
  for (const sourceFile of builder.project.getSourceFiles()) {
    if (sourceFile.isDeclarationFile()) continue;
    for (const pipe of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      const access = pipe.getExpression();
      if (
        !Node.isPropertyAccessExpression(access) ||
        access.getName() !== 'pipe'
      )
        continue;
      const operators = pipedProviderOperators(pipe);
      if (operators.length === 0) continue;
      const owner = pipedProviderOwner(builder, hosts, pipe);
      if (!owner) continue;
      for (const { operator, name } of operators) {
        if (name === 'withDynamicProviders' && owner.kind !== 'component')
          continue;
        collectProviderCalls(builder, owner.id, operator, name);
      }
    }
  }
}

/**
 * A generic component has no `.pipe(...)`: its providers are the `providers`
 * option of the declaration, and mean what `withProviders` means.
 */
function linkGenericComponentProviders(builder: GraphBuilder): void {
  for (const { call, node } of builder.components) {
    if (call.getExpression().getText() !== 'craftGenericComponent') continue;
    const providers = call
      .getArguments()[3]
      ?.asKind(SyntaxKind.ObjectLiteralExpression)
      ?.getProperty('providers');
    collectProviderCalls(builder, node.id, providers, 'withProviders');
  }
}

function pipedProviderOwner(
  builder: GraphBuilder,
  hosts: ReadonlyMap<Node, DependencyGraphNode>,
  pipe: CallExpression,
): DependencyGraphNode | undefined {
  let root = pipeChainRoot(pipe);
  const seen = new Set<Node>();
  while (Node.isIdentifier(root) && !seen.has(root)) {
    seen.add(root);
    const symbol = root.getSymbol();
    const initializer = (symbol?.getAliasedSymbol() ?? symbol)
      ?.getDeclarations()
      .find(Node.isVariableDeclaration)
      ?.getInitializer();
    if (!initializer) return undefined;
    root = pipeChainRoot(initializer);
  }
  if (!Node.isCallExpression(root)) return undefined;
  const host = hosts.get(root);
  if (host) return host;
  const primitive = primitiveFactoryName(root);
  return primitive
    ? builder.nodes.get(stablePrimitiveId(root, primitive))
    : undefined;
}

/** Service accessors can run inside a provider callback without providing anything. */
function findProvidedService(
  builder: GraphBuilder,
  call: CallExpression,
): ServiceInfo | undefined {
  const expression = call.getExpression();
  // Resolving a symbol asks the compiler: leave out the callees that cannot be
  // a provider by their name.
  const callee = Node.isIdentifier(expression)
    ? expression.getText()
    : Node.isPropertyAccessExpression(expression)
      ? expression.getName()
      : undefined;
  if (callee !== undefined && !providerNames(builder).has(callee)) {
    return undefined;
  }
  const symbol = expression.getSymbol();
  const key = symbolKey(symbol);
  const service = key ? builder.serviceByHelperKey.get(key) : undefined;
  if (!service) return undefined;
  const binding = (symbol?.getAliasedSymbol() ?? symbol)
    ?.getDeclarations()
    .find(Node.isBindingElement);
  const name = (
    binding?.getPropertyNameNode() ?? binding?.getNameNode()
  )?.getText();
  const label = service.node.label;
  return name === `provide${label.charAt(0).toUpperCase()}${label.slice(1)}`
    ? service
    : undefined;
}

/**
 * The name each `provide…` helper is bound to, plus every name an import or an
 * export can give something else: a renamed re-export in one file changes what
 * another file calls.
 */
function providerNames(builder: GraphBuilder): ReadonlySet<string> {
  if (builder.providerNames) return builder.providerNames;
  const names = new Set<string>();
  for (const [helper, services] of builder.servicesByHelperName) {
    for (const { call } of services) {
      const binding = findBindingElement(
        call
          .getFirstAncestorByKind(SyntaxKind.VariableDeclaration)
          ?.getNameNode(),
        helper,
      );
      if (binding?.getPropertyNameNode()?.getText().startsWith('provide')) {
        names.add(helper);
      }
    }
    if (helper.startsWith('provide')) names.add(helper);
  }
  for (const sourceFile of builder.project.getSourceFiles()) {
    for (const kind of [
      SyntaxKind.ImportSpecifier,
      SyntaxKind.ExportSpecifier,
    ] as const) {
      for (const specifier of descendantsOfKind(sourceFile, kind)) {
        const alias = specifier.getAliasNode();
        if (alias) names.add(alias.getText());
      }
    }
    for (const declaration of sourceFile.getImportDeclarations()) {
      const byDefault = declaration.getDefaultImport();
      if (byDefault) names.add(byDefault.getText());
    }
  }
  // `ns.default()` calls a default export through its namespace.
  names.add('default');
  builder.providerNames = names;
  return names;
}

/** `a.pipe(x).pipe(y)` → `a`, for a component or a `craftComponent(...)` call. */
function pipeChainRoot(expression: Node): Node {
  let current = expression;
  for (;;) {
    current = unwrapValueExpression(current) ?? current;
    const access = Node.isCallExpression(current)
      ? current.getExpression()
      : undefined;
    if (
      !access ||
      !Node.isPropertyAccessExpression(access) ||
      access.getName() !== 'pipe'
    ) {
      return current;
    }
    current = access.getExpression();
  }
}

function isInsideWhenPredicate(call: Node, operator: Node): boolean {
  const property = call.getFirstAncestor(
    (ancestor) =>
      (Node.isPropertyAssignment(ancestor) ||
        Node.isMethodDeclaration(ancestor)) &&
      ancestor.getName() === 'when',
  );
  return (
    property !== undefined &&
    operator.containsRange(property.getPos(), property.getEnd())
  );
}

function collectSources(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  for (const sourceFile of sourceFiles) {
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      const creator = sourceCreatorOf(call);
      if (!creator) continue;
      const name = getStringArgument(call, 0) ?? creator;
      const members =
        creator === 'sourceGroup$' ? sourceGroupMembers(call) : undefined;
      const variableNames = new Set<string>();
      const declaration = call.getFirstAncestorByKind(
        SyntaxKind.VariableDeclaration,
      );
      if (declaration)
        addBindingNames(declaration.getNameNode(), variableNames);
      const node = addNode(
        builder,
        {
          id: stableNodeId('source', 'source', call),
          kind: 'source',
          label: `${name} (${creator})`,
          filePath: sourceFile.getFilePath(),
          line: call.getStartLineNumber(),
          details: { creator },
        },
        call,
      );
      builder.sources.push({
        node,
        variableNames,
        call,
        ...(members ? { members } : {}),
      });
    }
  }
}

function collectCraftUniques(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  for (const sourceFile of sourceFiles) {
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      if (call.getExpression().getText() !== 'craftUnique') continue;
      addCraftUniqueUsage(builder, call);
    }
  }
}

function collectComponents(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  for (const sourceFile of sourceFiles) {
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      if (!isComponentDeclarationCallee(call.getExpression().getText()))
        continue;
      const explicitLabel = getStringArgument(call, 0);
      // An anonymous component used to be named after its line, which renamed
      // it on every edit above it. The owner path plus an ordinal names the
      // same component for as long as its declaration keeps its name.
      const label =
        explicitLabel ?? `AnonymousComponent@${anonymousComponentSuffix(call)}`;
      const component: ComponentInfo = {
        node: addNode(
          builder,
          {
            id: `component:${sourceFile.getFilePath()}:${label}`,
            kind: 'component',
            label,
            filePath: sourceFile.getFilePath(),
            line: call.getStartLineNumber(),
            ...(explicitLabel ? {} : { details: { anonymous: true } }),
          },
          call,
        ),
        call,
        bindings: new Map(),
      };
      builder.components.push(component);
      const declaration = call.getFirstAncestorByKind(
        SyntaxKind.VariableDeclaration,
      );
      if (declaration) {
        for (const name of getBindingNames(declaration.getNameNode())) {
          builder.componentByVariable.set(name, component);
          const nameNode = findBindingNameNode(declaration.getNameNode(), name);
          const key = symbolKey(nameNode?.getSymbol());
          if (key) builder.componentByVariableKey.set(key, component);
          const components = builder.componentsByVariableName.get(name) ?? [];
          if (!components.includes(component)) components.push(component);
          builder.componentsByVariableName.set(name, components);
        }
      }
    }
  }
}

function routeBuilderCall(element: Node): CallExpression | undefined {
  let current = element.asKind(SyntaxKind.CallExpression);
  while (current) {
    if (current.getExpression().getText() === 'craftRoute') return current;
    const expression = current
      .getExpression()
      .asKind(SyntaxKind.PropertyAccessExpression);
    if (!expression || expression.getName() !== 'withProviders') {
      return undefined;
    }
    current = expression.getExpression().asKind(SyntaxKind.CallExpression);
  }
  return undefined;
}

/**
 * The exception tags whose handler calls `renderComponent`, in the third
 * argument of `craftRoute` or in the route's `handleExceptions`. Read from
 * object literals only: a map or a handler declared elsewhere is left out, so
 * the graph never claims a render it has not read.
 */
function renderedExceptionTags(
  object: ObjectLiteralExpression,
  builderCall: CallExpression | undefined,
): string[] {
  const tags = new Set<string>();
  for (const map of [
    builderCall?.getArguments()[2],
    object
      .getProperty('handleExceptions')
      ?.asKind(SyntaxKind.PropertyAssignment)
      ?.getInitializer(),
  ]) {
    for (const property of map
      ?.asKind(SyntaxKind.ObjectLiteralExpression)
      ?.getProperties() ?? []) {
      if (!Node.isPropertyAssignment(property)) continue;
      const renders = descendantsOfKind(
        property,
        SyntaxKind.CallExpression,
      ).some((call) =>
        /(^|\.)renderComponent$/.test(call.getExpression().getText()),
      );
      const name = property.getNameNode();
      if (renders)
        tags.add(
          Node.isStringLiteral(name) ? name.getLiteralText() : name.getText(),
        );
    }
  }
  return [...tags].sort();
}

/**
 * The routes of a collection. A list built at run time (`pages.map(...)`) has no
 * elements to read: each `craftRoute` call written in it stands for the routes
 * it builds.
 */
function routeElements(routes: Node): Node[] {
  const literal = routes.asKind(SyntaxKind.ArrayLiteralExpression);
  if (literal) return literal.getElements();
  return descendantsOfKind(routes, SyntaxKind.CallExpression).filter(
    (call) => call.getExpression().getText() === 'craftRoute',
  );
}

function collectRoutes(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  for (const sourceFile of sourceFiles) {
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      if (call.getExpression().getText() !== 'craftRoutes') continue;
      const collectionName =
        getStringArgument(call, 0) ?? sourceFile.getBaseNameWithoutExtension();
      const routesName = getCraftRoutesBindingName(call) ?? collectionName;
      const routes = call.getArguments()[1];
      if (!routes) continue;
      const routeInfos: RouteInfo[] = [];
      for (const element of routeElements(routes)) {
        const builderCall = routeBuilderCall(element);
        const object =
          element.asKind(SyntaxKind.ObjectLiteralExpression) ??
          builderCall
            ?.getArguments()[1]
            ?.asKind(SyntaxKind.ObjectLiteralExpression);
        if (!object) continue;
        const path =
          getStringProperty(object, 'path') ??
          (builderCall ? getStringArgument(builderCall, 0) : undefined) ??
          '<dynamic>';
        const label = `${collectionName}:${path}`;
        const renderedExceptions = renderedExceptionTags(object, builderCall);
        const exceptionHandlers = builderCall?.getArguments()[2];
        const route: RouteInfo = {
          node: addNode(
            builder,
            {
              id: `route:${sourceFile.getFilePath()}:${label}`,
              kind: 'route',
              label,
              filePath: sourceFile.getFilePath(),
              line: object.getStartLineNumber(),
              details: {
                collection: collectionName,
                path,
                routesName,
                hasComponent: routeHasTargetComponent(object),
                hasPendingComponent: Boolean(
                  object.getProperty('pendingComponent'),
                ),
                hasErrorComponent: Boolean(
                  object.getProperty('errorComponent'),
                ),
                ...(renderedExceptions.length ? { renderedExceptions } : {}),
              },
            },
            object,
          ),
          sourceFile,
          object,
          ...(builderCall ? { builderCall } : {}),
          ...(exceptionHandlers ? { exceptionHandlers } : {}),
          routesName,
          collectionName,
        };
        routeInfos.push(route);
        analyzeRouteObject(builder, route);
        collectRouteQueryParamsProviders(builder, route);
        let entry = element.asKind(SyntaxKind.CallExpression);
        while (entry && entry !== builderCall) {
          collectProviderCalls(
            builder,
            route.node.id,
            entry.getArguments()[0],
            'withProviders',
          );
          entry = entry
            .getExpression()
            .asKind(SyntaxKind.PropertyAccessExpression)
            ?.getExpression()
            .asKind(SyntaxKind.CallExpression);
        }
      }
      const existing = builder.routeFiles.get(sourceFile.getFilePath()) ?? [];
      builder.routeFiles.set(sourceFile.getFilePath(), [
        ...existing,
        ...routeInfos,
      ]);
    }
  }
}

/** Link a lazy queryParams definition listed on the route that owns it. */
function collectRouteQueryParamsProviders(
  builder: GraphBuilder,
  route: RouteInfo,
): void {
  const property = route.object.getProperty('queryParams');
  if (!property || !Node.isPropertyAssignment(property)) return;
  const array = property
    .getInitializer()
    ?.asKind(SyntaxKind.ArrayLiteralExpression);
  if (!array) return;

  for (const element of array.getElements()) {
    let definition = unwrapExpression(element);
    if (Node.isIdentifier(definition)) {
      const symbol =
        definition.getSymbol()?.getAliasedSymbol() ?? definition.getSymbol();
      const declaration = symbol
        ?.getDeclarations()
        .find(Node.isVariableDeclaration);
      const initializer = declaration?.getInitializer();
      if (initializer) definition = unwrapExpression(initializer);
    }
    const call = Node.isCallExpression(definition) ? definition : undefined;
    if (!call || primitiveFactoryName(call) !== 'queryParams') continue;
    const primitive = addPrimitiveNode(
      builder,
      call,
      'queryParams',
      route.node.id,
    );
    const definitionName = getStringArgument(call, 0) ?? 'queryParams';
    primitive.details = {
      ...(primitive.details ?? {}),
      providerName: `${definitionName.charAt(0).toUpperCase()}${definitionName.slice(1)}QueryParams`,
    };
    addEdge(builder, route.node.id, primitive.id, 'provides', 'ast', {
      via: 'queryParams',
    });
  }
}

function collectAppConfigs(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  for (const sourceFile of sourceFiles) {
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      if (call.getExpression().getText() !== 'craftAppConfig') continue;
      const object = call
        .getArguments()[0]
        ?.asKind(SyntaxKind.ObjectLiteralExpression);
      const declaration = call.getFirstAncestorByKind(
        SyntaxKind.VariableDeclaration,
      );
      const nameNode = declaration?.getNameNode();
      const label =
        nameNode && Node.isIdentifier(nameNode)
          ? nameNode.getText()
          : 'appConfig';
      const calls = object
        ? [...descendantsOfKind(object, SyntaxKind.CallExpression)]
        : [];
      let receiver = call;
      for (;;) {
        const access = receiver.getParentIfKind(
          SyntaxKind.PropertyAccessExpression,
        );
        const pipe = access?.getParentIfKind(SyntaxKind.CallExpression);
        if (
          !access ||
          access.getName() !== 'pipe' ||
          access.getExpression() !== receiver ||
          pipe?.getExpression() !== access
        )
          break;
        for (const { operator, name } of pipedProviderOperators(pipe)) {
          if (name === 'withProviders') {
            calls.push(
              ...descendantsOfKind(operator, SyntaxKind.CallExpression),
            );
          }
        }
        receiver = pipe;
      }
      const globalErrorCall = calls.find(
        (item) =>
          item.getExpression().getText() ===
            'provideCraftGlobalErrorComponent' ||
          item.getExpression().getText() === 'withErrorComponent',
      );
      const routeLoadErrorCall = calls.find(
        (item) =>
          item.getExpression().getText() ===
            'provideCraftRouteLoadErrorComponent' ||
          item.getExpression().getText() === 'withRouteLoadError',
      );
      const rootComponentCall = calls.find(
        (item) =>
          item.getExpression().getText() === 'provideCraftRootComponent',
      );
      const node = addNode(
        builder,
        {
          id: `app-config:${sourceFile.getFilePath()}:${label}`,
          kind: 'app-config',
          label,
          filePath: sourceFile.getFilePath(),
          line: (object ?? call).getStartLineNumber(),
          details: {
            hasGlobalError: Boolean(globalErrorCall),
            hasRouteLoadError: Boolean(routeLoadErrorCall),
            globalErrorComponent: appConfigComponentName(globalErrorCall),
            routeLoadErrorComponent: appConfigComponentName(routeLoadErrorCall),
            rootComponent: appConfigComponentName(rootComponentCall),
          },
        },
        object ?? call,
      );
      builder.appConfigs.push({ node, sourceFile, call });
      collectProvides(builder, node.id, object);
      // The app config renders its root and fallback screens: they are the
      // application shell, whatever their file is called.
      for (const [role, componentCall] of [
        ['root', rootComponentCall],
        ['global-error', globalErrorCall],
        ['route-load-error', routeLoadErrorCall],
      ] as const) {
        const component = appConfigComponent(builder, componentCall);
        if (component)
          addEdge(builder, node.id, component.node.id, 'renders', 'ast', {
            role,
          });
      }
    }
  }
}

function appConfigComponent(
  builder: GraphBuilder,
  call: CallExpression | undefined,
): ComponentInfo | undefined {
  const first = call?.getArguments()[0];
  if (!first) return undefined;
  const component =
    first
      .asKind(SyntaxKind.ObjectLiteralExpression)
      ?.getProperty('component')
      ?.asKind(SyntaxKind.PropertyAssignment)
      ?.getInitializer() ?? first;
  return findComponentForExpression(builder, component);
}

function appConfigComponentName(
  call: CallExpression | undefined,
): string | undefined {
  if (!call) return undefined;
  const first = call.getArguments()[0];
  if (!first) return undefined;
  if (Node.isIdentifier(first)) return first.getText();
  const object = first.asKind(SyntaxKind.ObjectLiteralExpression);
  const component = object
    ?.getProperty('component')
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializer();
  return component && Node.isIdentifier(component)
    ? component.getText()
    : undefined;
}

function getCraftRoutesBindingName(call: CallExpression): string | undefined {
  const declaration = call.getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  const nameNode = declaration?.getNameNode();
  if (!nameNode) return undefined;
  if (Node.isIdentifier(nameNode)) return nameNode.getText();
  if (!Node.isObjectBindingPattern(nameNode)) return undefined;
  const collection = call.getArguments()[0];
  const expected = Node.isStringLiteral(collection)
    ? `${uncapitalize(toPascalCase(collection.getLiteralValue()))}Routes`
    : undefined;
  const routeBindings = nameNode
    .getElements()
    .filter((element) =>
      (element.getPropertyNameNode()?.getText() ?? element.getName()).endsWith(
        'Routes',
      ),
    );
  const match = routeBindings.find(
    (element) =>
      expected !== undefined &&
      (element.getPropertyNameNode()?.getText() ?? element.getName()) ===
        expected,
  );
  return (
    match?.getName() ??
    (routeBindings.length === 1 ? routeBindings[0].getName() : undefined)
  );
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

function routeHasTargetComponent(object: ObjectLiteralExpression): boolean {
  if (
    object
      .getProperties()
      .some(
        (property) =>
          Node.isPropertyAssignment(property) &&
          ['component', 'loadComponent'].includes(property.getName()),
      )
  ) {
    return true;
  }
  return descendantsOfKind(object, SyntaxKind.CallExpression).some(
    (call) => call.getExpression().getText() === 'loadCraftComponent',
  );
}

type TypeCheckHints = {
  imports: string[];
  strings: string[];
  typeofNames: string[];
};

type ResolvedRouteCheck = {
  mechanism: RouteCheckMechanism;
  hintNodes: Node[];
};

function collectRouteChecks(builder: GraphBuilder): void {
  const files = new Map<
    string,
    { sourceFile: SourceFile; routes: RouteInfo[]; appConfig?: AppConfigInfo }
  >();
  for (const routes of builder.routeFiles.values()) {
    const sourceFile = routes[0]?.sourceFile;
    if (!sourceFile) continue;
    files.set(sourceFile.getFilePath(), { sourceFile, routes });
  }
  for (const appConfig of builder.appConfigs) {
    const path = appConfig.sourceFile.getFilePath();
    const existing = files.get(path);
    if (existing) {
      existing.appConfig = appConfig;
      continue;
    }
    files.set(path, {
      sourceFile: appConfig.sourceFile,
      routes: [],
      appConfig,
    });
  }

  for (const { sourceFile, routes, appConfig } of files.values()) {
    const aliases = new Map(
      sourceFile.getTypeAliases().map((alias) => [alias.getName(), alias]),
    );

    for (const alias of sourceFile.getTypeAliases()) {
      const typeNode = alias.getTypeNode();
      if (!typeNode || !Node.isTypeReference(typeNode)) continue;
      const typeName = typeNode.getTypeName().getText();
      if (typeName === 'CanRun') {
        const canRun = addRouteCheckNode(
          builder,
          sourceFile,
          alias.getName(),
          'CanRun',
          alias.getStartLineNumber(),
          alias,
        );
        const innerNode = typeNode.getTypeArguments()[0];
        if (!innerNode) continue;
        const inner = resolveRouteCheck(innerNode, aliases, new Set());
        if (!inner || inner.mechanism === 'CanRun') continue;
        const innerRef = Node.isTypeReference(innerNode)
          ? innerNode
          : undefined;
        const innerName = innerRef?.getTypeName().getText();
        const mapperName =
          innerName &&
          aliases.has(innerName) &&
          (innerRef?.getTypeArguments().length ?? 0) === 0
            ? innerName
            : `${alias.getName()}:${inner.mechanism}`;
        const mapper = addRouteCheckNode(
          builder,
          sourceFile,
          mapperName,
          inner.mechanism,
          alias.getStartLineNumber(),
          // A synthesised mapper shares the CanRun alias: only a named alias
          // has a range of its own.
          aliases.get(mapperName),
        );
        addEdge(builder, canRun.id, mapper.id, 'contains', 'ast');
        linkMapperToRoutes(builder, mapper.id, inner, [
          ...routes,
          ...routesProvedByAppConfig(builder, appConfig, inner),
        ]);
        linkMapperToAppConfig(builder, mapper.id, inner, appConfig);
        continue;
      }
      if (alias.getTypeParameters().length > 0) continue;
      const resolved = resolveRouteCheck(typeNode, aliases, new Set());
      if (!resolved || resolved.mechanism === 'CanRun') continue;
      const mapper = addRouteCheckNode(
        builder,
        sourceFile,
        alias.getName(),
        resolved.mechanism,
        alias.getStartLineNumber(),
        alias,
      );
      linkMapperToRoutes(builder, mapper.id, resolved, [
        ...routes,
        ...routesProvedByAppConfig(builder, appConfig, resolved),
      ]);
      linkMapperToAppConfig(builder, mapper.id, resolved, appConfig);
    }

    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      if (
        call.getExpression().getText() !== 'assertExhaustiveRouteExceptions'
      ) {
        continue;
      }
      const targetName = call.getArguments()[0]?.getText();
      const key = stableFamilyKey('route-check', call);
      const assertNode = addRouteCheckNode(
        builder,
        sourceFile,
        `assertExhaustiveRouteExceptions:${
          targetName ??
          `${key}/${key === undefined ? 0 : stableOrdinal('route-check', call, key)}`
        }`,
        'assertExhaustiveRouteExceptions',
        call.getStartLineNumber(),
        call,
      );
      for (const route of routes) {
        if (!targetName || route.routesName === targetName) {
          addEdge(builder, assertNode.id, route.node.id, 'checks', 'ast', {
            target: 'collection',
          });
        }
      }
    }
  }
}

function addRouteCheckNode(
  builder: GraphBuilder,
  sourceFile: SourceFile,
  name: string,
  mechanism: RouteCheckMechanism,
  line: number,
  source?: Node,
): DependencyGraphNode {
  return addNode(
    builder,
    {
      id: `route-check:${sourceFile.getFilePath()}:${name}`,
      kind: 'route-check',
      label: `${mechanism} ${name}`,
      filePath: sourceFile.getFilePath(),
      line,
      details: { mechanism, name },
    },
    source,
  );
}

function resolveRouteCheck(
  typeNode: Node,
  aliases: Map<string, { getName(): string; getTypeNode(): Node | undefined }>,
  visited: Set<string>,
): ResolvedRouteCheck | undefined {
  if (!Node.isTypeReference(typeNode)) return undefined;
  const name = typeNode.getTypeName().getText();
  const canonical: RouteCheckMechanism[] = [
    'CanRun',
    'ValidateCascadeRoutesFile',
    'RouteCheckedDI',
    'RouteExceptionComponentCheckedDI',
  ];
  if (canonical.includes(name as RouteCheckMechanism)) {
    return { mechanism: name as RouteCheckMechanism, hintNodes: [typeNode] };
  }
  if (visited.has(name)) return undefined;
  visited.add(name);
  const alias = aliases.get(name);
  const body = alias?.getTypeNode();
  if (!body) return undefined;
  const inner = resolveRouteCheck(body, aliases, visited);
  if (!inner) return undefined;
  return {
    mechanism: inner.mechanism,
    hintNodes: [typeNode, ...inner.hintNodes],
  };
}

function collectTypeCheckHints(node: Node): TypeCheckHints {
  const text = node.getText();
  return {
    imports: [...text.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map(
      (match) => match[1] ?? '',
    ),
    strings: [
      ...(Node.isStringLiteral(node) ? [node.getLiteralValue()] : []),
      ...descendantsOfKind(node, SyntaxKind.StringLiteral).map((literal) =>
        literal.getLiteralValue(),
      ),
    ],
    typeofNames: [...text.matchAll(/\btypeof\s+([A-Za-z_$][\w$]*)/g)].map(
      (match) => match[1] ?? '',
    ),
  };
}

function mergeTypeCheckHints(nodes: readonly Node[]): TypeCheckHints {
  const merged: TypeCheckHints = { imports: [], strings: [], typeofNames: [] };
  for (const node of nodes) {
    const hints = collectTypeCheckHints(node);
    merged.imports.push(...hints.imports);
    merged.strings.push(...hints.strings);
    merged.typeofNames.push(...hints.typeofNames);
  }
  return merged;
}

function linkMapperToRoutes(
  builder: GraphBuilder,
  mapperId: string,
  resolved: ResolvedRouteCheck,
  routes: readonly RouteInfo[],
): void {
  const hints = mergeTypeCheckHints(resolved.hintNodes);
  const pending = hints.strings.some((value) => /pending/i.test(value));
  const error = hints.strings.some((value) =>
    /error component|exception component/i.test(value),
  );
  for (const route of routes) {
    if (!routeCheckCoversRoute(hints, route)) continue;
    if (pending && route.node.details?.['hasPendingComponent']) {
      addEdge(builder, mapperId, route.node.id, 'checks', 'type', {
        target: 'pending',
      });
      continue;
    }
    if (error && route.node.details?.['hasErrorComponent']) {
      addEdge(builder, mapperId, route.node.id, 'checks', 'type', {
        target: 'error',
      });
      continue;
    }
    if (route.node.details?.['hasComponent']) {
      addEdge(builder, mapperId, route.node.id, 'checks', 'type', {
        target: 'component',
      });
    }
  }
}

/**
 * The app config may prove the collection it imports: the routes file cannot
 * read the provided names back from it without an import cycle. Only a cascade
 * naming the imported collection (`typeof appRoutes`) counts.
 */
function routesProvedByAppConfig(
  builder: GraphBuilder,
  appConfig: AppConfigInfo | undefined,
  resolved: ResolvedRouteCheck,
): RouteInfo[] {
  if (!appConfig || resolved.mechanism !== 'ValidateCascadeRoutesFile') {
    return [];
  }
  const { typeofNames } = mergeTypeCheckHints(resolved.hintNodes);
  const proved: RouteInfo[] = [];
  for (const declaration of appConfig.sourceFile.getImportDeclarations()) {
    const target = declaration.getModuleSpecifierSourceFile()?.getFilePath();
    if (!target || target === appConfig.sourceFile.getFilePath()) continue;
    const imported = new Set(
      declaration.getNamedImports().map((named) => named.getName()),
    );
    for (const routes of builder.routeFiles.values()) {
      proved.push(
        ...routes.filter(
          (route) =>
            route.sourceFile.getFilePath() === target &&
            imported.has(route.routesName) &&
            typeofNames.includes(route.routesName),
        ),
      );
    }
  }
  return proved;
}

function linkMapperToAppConfig(
  builder: GraphBuilder,
  mapperId: string,
  resolved: ResolvedRouteCheck,
  appConfig: AppConfigInfo | undefined,
): void {
  if (!appConfig) return;
  if (resolved.mechanism !== 'RouteExceptionComponentCheckedDI') return;
  const hints = mergeTypeCheckHints(resolved.hintNodes);
  const blob = [
    ...hints.strings,
    ...hints.typeofNames,
    ...resolved.hintNodes.map((node) => node.getText()),
  ].join(' ');
  const component = String(
    appConfig.node.details?.['globalErrorComponent'] ?? '',
  );
  const loadComponent = String(
    appConfig.node.details?.['routeLoadErrorComponent'] ?? '',
  );
  if (
    appConfig.node.details?.['hasGlobalError'] &&
    ((/global error/i.test(blob) && !/route load error/i.test(blob)) ||
      blobNamesComponent(blob, component))
  ) {
    addEdge(builder, mapperId, appConfig.node.id, 'checks', 'type', {
      target: 'global-error',
    });
  }
  if (
    appConfig.node.details?.['hasRouteLoadError'] &&
    (/route load error/i.test(blob) || blobNamesComponent(blob, loadComponent))
  ) {
    addEdge(builder, mapperId, appConfig.node.id, 'checks', 'type', {
      target: 'route-load-error',
    });
  }
}

function blobNamesComponent(blob: string, name: string): boolean {
  if (!name) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(?:typeof\\s+)?${escaped}\\b`).test(blob);
}

function routeCheckCoversRoute(
  hints: TypeCheckHints,
  route: RouteInfo,
): boolean {
  if (hints.typeofNames.includes(route.routesName)) return true;
  const routeImports = findDynamicImportSpecifiers(route.object);
  if (hints.imports.some((specifier) => routeImports.includes(specifier))) {
    return true;
  }
  const path = String(route.node.details?.['path'] ?? '');
  return hints.strings.some((value) => typeStringCoversPath(value, path));
}

function typeStringCoversPath(value: string, path: string): boolean {
  if (path === '') {
    return /path:\s*['"]{2}/.test(value) || value === '';
  }
  if (value === path) return true;
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`(?:path:\\s*)?['"]${escaped}['"]`).test(value)) return true;
  return value.endsWith(`/${path}`) || value.endsWith(path);
}

function analyzeServiceBodies(builder: GraphBuilder): void {
  for (const service of builder.services) {
    const factory = service.call.getArguments()[1];
    if (!factory) continue;
    for (const call of descendantsOfKind(factory, SyntaxKind.CallExpression)) {
      const httpClientUsage = findCraftHttpClientUsage(call);
      if (httpClientUsage) {
        const ownerNode = ownerNodeForCall(builder, call, service.node.id);
        addHttpClientUsage(builder, ownerNode.id, httpClientUsage, {
          ...(resourceLoaderFactory(call) ? { resourceRole: 'loader' } : {}),
        });
        addHttpClientDependencies(builder, service.node.id, httpClientUsage);
      }
      addServerFunctionUsage(builder, call, service.node.id);
      const temporalUsage = findCraftTemporalUsage(call);
      if (temporalUsage) {
        const ownerNode = ownerNodeForCall(builder, call, service.node.id);
        addTemporalUsage(builder, ownerNode.id, temporalUsage);
      }
      const helper = findServiceForCall(builder, call);
      if (helper && helper !== service) {
        addEdge(builder, service.node.id, helper.node.id, 'depends-on', 'type');
        addServiceDependency(builder, service.node.id, helper, call);
      }
      if (isPrimitiveFactory(call)) {
        addOwnedPrimitive(builder, call, service.node.id);
      }
    }
    const bindings = collectReactiveBindings(builder, factory, service.node.id);
    // An explicitly exposed callable is an alias, not a new action. Keep its
    // target so a template output binding can own a source in another service.
    for (const call of descendantsOfKind(factory, SyntaxKind.CallExpression)) {
      if (call.getExpression().getText() !== 'craftExpose') continue;
      // A craftExpose in an insertion exposes a member of that primitive, not
      // of the service.
      if (nearestPrimitiveFactory(call)) continue;
      const name = getStringArgument(call, 0);
      const target = resolveReactiveTarget(
        builder,
        call.getArguments()[1],
        bindings,
        undefined,
        service.node.id,
      );
      if (!name || !target) continue;
      const property = addServiceMemberProperty(builder, service, name, call);
      addEdge(builder, property.id, target.id, 'calls', 'ast', {
        forwardedAlias: true,
      });
    }
    analyzeReactiveDependencies(builder, factory, bindings, service.node.id);
    analyzePrimitiveStateWrites(builder, service.node.id, factory);
    addSourceInteractions(builder, service.node.id, factory);
  }
}

/** Links calls to methods exposed by a state primitive back to their writer. */
function analyzePrimitiveStateWrites(
  builder: GraphBuilder,
  serviceId: string,
  factory: Node,
): void {
  const states = new Map<
    string,
    {
      node: DependencyGraphNode;
      methods: ReadonlySet<string>;
      bindingKey?: string;
    }
  >();
  for (const call of descendantsOfKind(factory, SyntaxKind.CallExpression)) {
    if (primitiveFactoryName(call) !== 'state') continue;
    const declaration = primitiveVariableDeclaration(call);
    const primitiveName = getStringArgument(call, 0);
    if (!declaration || !primitiveName) continue;
    const node = findOwnedPrimitive(builder, serviceId, primitiveName, 'state');
    if (!node) continue;
    const methods = new Set(readStringArray(node.details?.['exposedMethods']));
    if (methods.size === 0) continue;
    for (const binding of bindingIdentifierNodes(declaration.getNameNode())) {
      states.set(binding.getText(), {
        node,
        methods,
        ...(symbolKey(binding.getSymbol())
          ? { bindingKey: symbolKey(binding.getSymbol()) }
          : {}),
      });
    }
  }
  if (states.size === 0) return;

  for (const call of descendantsOfKind(factory, SyntaxKind.CallExpression)) {
    const expression = call.getExpression();
    if (!Node.isPropertyAccessExpression(expression)) continue;
    const chain = propertyAccessChain(expression);
    const stateName = chain?.[0];
    const method = chain?.at(-1);
    if (!stateName || !method) continue;
    const state = states.get(stateName);
    if (!state || !state.methods.has(method)) continue;
    const root = rootIdentifier(expression);
    const key = root ? symbolKey(root.getSymbol()) : undefined;
    if (state.bindingKey && key !== state.bindingKey) continue;
    const writer = ownerNodeForAst(builder, call, serviceId);
    if (writer.id === state.node.id) continue;
    addEdge(builder, writer.id, state.node.id, 'writes', 'ast', {
      operation: method,
      via: 'state-method',
      line: call.getStartLineNumber(),
    });
  }
}

function analyzeComponents(builder: GraphBuilder): void {
  for (const component of builder.components) {
    const call = component.call;
    const setup = call.getArguments()[1];
    const template = setup;
    const setupPartsForMetadata = componentImplementationParts(setup);
    const templatePartsForMetadata = templateImplementationParts(template);
    component.node.details = {
      ...(component.node.details ?? {}),
      hasInsertForm: setupPartsForMetadata.some((part) =>
        containsCallNamed(part, 'insertForm'),
      ),
      hasFormNode: templatePartsForMetadata.some((part) =>
        containsCallNamed(part, 'form'),
      ),
    };
    const implementations =
      template === setup
        ? ([[template, 'template']] as const)
        : ([
            [setup, 'setup'],
            [template, 'template'],
          ] as const);
    for (const [implementation, usage] of implementations) {
      for (const part of componentImplementationParts(implementation)) {
        if (!part) continue;
        collectServiceBindingsFromReturns(component, part, builder);
        for (const nested of descendantsOfKind(
          part,
          SyntaxKind.CallExpression,
        )) {
          const httpClientUsage = findCraftHttpClientUsage(nested);
          if (httpClientUsage) {
            const ownerNode = ownerNodeForCall(
              builder,
              nested,
              component.node.id,
            );
            addHttpClientUsage(builder, ownerNode.id, httpClientUsage, {
              ...(resourceLoaderFactory(nested)
                ? { resourceRole: 'loader' }
                : {}),
            });
            addHttpClientDependencies(
              builder,
              component.node.id,
              httpClientUsage,
            );
          }
          addServerFunctionUsage(builder, nested, component.node.id);
          const temporalUsage = findCraftTemporalUsage(nested);
          if (temporalUsage) {
            const ownerNode = ownerNodeForCall(
              builder,
              nested,
              component.node.id,
            );
            addTemporalUsage(builder, ownerNode.id, temporalUsage);
          }
          const helper =
            findServiceForCall(builder, nested) ??
            findComponentBoundService(component, nested);
          if (helper) {
            addEdge(
              builder,
              component.node.id,
              helper.node.id,
              'depends-on',
              'type',
            );
            addServiceDependency(builder, component.node.id, helper, nested);
            if (!nearestPrimitiveFactory(nested)) {
              collectServiceBindings(component, nested, helper);
            }
          }
          if (isPrimitiveFactory(nested)) {
            addOwnedPrimitive(builder, nested, component.node.id, { usage });
          }
          const child = findComponentForCall(builder, nested);
          if (child && child !== component) {
            addEdge(
              builder,
              component.node.id,
              child.node.id,
              'renders',
              'ast',
            );
          }
        }
        addSourceInteractions(builder, component.node.id, part, usage);
      }
    }
    const setupParts = componentImplementationParts(setup);
    const setupBindings = new Map<string, ReactiveBinding>();
    for (const setupPart of setupParts) {
      for (const [name, binding] of collectReactiveBindings(
        builder,
        setupPart,
        component.node.id,
        component,
      )) {
        setupBindings.set(name, binding);
      }
      analyzeReactiveDependencies(
        builder,
        setupPart,
        setupBindings,
        component.node.id,
      );
    }
    for (const templatePart of templateImplementationParts(template)) {
      analyzeTemplateDependencies(
        builder,
        component,
        templatePart,
        setupBindings,
      );
    }
    collectServicePropertyUses(builder, component);
  }
}

/**
 * A craftComponent may keep its setup/template beside the declaration as a
 * named function. Walking only the identifier makes the graph miss every
 * primitive and HTTP call in that implementation, so resolve local symbols
 * before collecting the component body.
 */
function componentImplementationParts(part: Node | undefined): Node[] {
  if (!part) return [];
  const identifier = part.asKind(SyntaxKind.Identifier);
  if (!identifier) return [part];
  const symbol = identifier.getSymbol();
  const resolved = symbol?.getAliasedSymbol() ?? symbol;
  const declarations = (resolved?.getDeclarations() ?? []).filter(
    (declaration) => !declaration.getSourceFile().isDeclarationFile(),
  );
  return declarations.length > 0 ? declarations : [part];
}

/**
 * Resolves the callable body of a component template. Templates are commonly
 * kept in a named `craftTemplate` constant so they can be reused or tested;
 * the graph still needs the function node to resolve its context bindings and
 * its reactive expressions.
 */
function templateImplementationParts(part: Node | undefined): Node[] {
  const resolve = (node: Node, seen: Set<Node>): Node[] => {
    if (seen.has(node)) return [];
    seen.add(node);
    if (isFunctionNode(node)) return [node];
    if (Node.isVariableDeclaration(node)) {
      const initializer = node.getInitializer();
      return initializer ? resolve(initializer, seen) : [];
    }
    if (
      Node.isCallExpression(node) &&
      node.getExpression().getText() === 'craftTemplate'
    ) {
      const template = node.getArguments()[0];
      return template ? resolve(template, seen) : [];
    }
    if (Node.isIdentifier(node)) {
      return componentImplementationParts(node).flatMap((declaration) =>
        resolve(declaration, seen),
      );
    }
    return [];
  };

  return (part ? componentImplementationParts(part) : []).flatMap((node) =>
    resolve(node, new Set()),
  );
}

const NAMED_HTML_HELPERS = new Set([
  'a',
  'area',
  'article',
  'aside',
  'button',
  'canvas',
  'caption',
  'dialog',
  'div',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'iframe',
  'img',
  'input',
  'kbd',
  'label',
  'legend',
  'li',
  'linearGradient',
  'main',
  'nav',
  'ol',
  'option',
  'p',
  'pre',
  'section',
  'select',
  'small',
  'source',
  'span',
  'stop',
  'strong',
  'svg',
  'svgText',
  'table',
  'tbody',
  'td',
  'textarea',
  'th',
  'thead',
  'tr',
  'tspan',
  'ul',
  'video',
]);

const INTERACTIVE_ELEMENT_TAGS = new Set([
  'a',
  'button',
  'input',
  'select',
  'textarea',
]);

const INTERACTIVE_ELEMENT_HANDLERS = new Set([
  'click',
  'onClick',
  'input',
  'onInput',
  'change',
  'onChange',
  'submit',
  'onSubmit',
]);

export type ParsedHyperscript = {
  tag: string;
  name?: string;
  nameKind: 'literal' | 'non-static' | 'missing';
  props?: ObjectLiteralExpression;
  /**
   * Index of the first child argument.
   *
   * The helpers have four call shapes and the children start at a different
   * place in each. Computing it once, here, is what lets the contrast pass ask
   * "can this element hold text?" without re-deriving the shape and getting it
   * wrong for one of the four.
   */
  childrenStart: number;
};

/**
 * `a('openProduct', …)`: the name is the navigation the route answers. With an
 * `href` or a `CraftRouterLink`, the name only designates the element.
 */
function isNamedNavigation(
  call: CallExpression,
  { nameKind, props }: ParsedHyperscript,
): boolean {
  if (call.getExpression().getText() !== 'a' || nameKind !== 'literal')
    return false;
  if (props?.getProperty('href')) return false;
  const access = call.getParentIfKind(SyntaxKind.PropertyAccessExpression);
  const pipe = access?.getParentIfKind(SyntaxKind.CallExpression);
  return !(
    access?.getName() === 'pipe' &&
    pipe
      ?.getArguments()
      .some(
        (argument) =>
          Node.isCallExpression(argument) &&
          argument.getExpression().getText() === 'CraftRouterLink',
      )
  );
}

function collectInteractiveTemplateElements(builder: GraphBuilder): void {
  for (const component of builder.components) {
    const template = component.call.getArguments()[1];
    for (const templatePart of templateImplementationParts(template))
      walkTemplate(templatePart, (node) => {
        if (!Node.isCallExpression(node)) return;
        if (isComponentDeclarationCallee(node.getExpression().getText()))
          return 'skip';
        const parsed = parseCraftHyperscript(node);
        if (!parsed || !isInteractiveElement(parsed)) return undefined;
        const filePath = node.getSourceFile().getFilePath();
        const element = addNode(
          builder,
          {
            id: stableNodeId('template-element', 'template-element', node),
            kind: 'template-element',
            label: parsed.name ?? '(unnamed)',
            filePath,
            line: node.getStartLineNumber(),
            details: {
              tag: parsed.tag,
              localName: parsed.name,
              static: parsed.nameKind !== 'non-static',
              missing: parsed.nameKind === 'missing',
              component: component.node.label,
              ...(isNamedNavigation(node, parsed) ? { navigation: true } : {}),
            },
          },
          node,
        );
        addEdge(builder, component.node.id, element.id, 'contains', 'ast');
        return undefined;
      });
  }
}

export function walkTemplate(
  node: Node,
  visit: (node: Node) => 'skip' | void,
): void {
  if (visit(node) === 'skip') return;
  node.forEachChild((child) => walkTemplate(child, visit));
}

export function parseCraftHyperscript(
  call: CallExpression,
): ParsedHyperscript | undefined {
  const callee = call.getExpression().getText();
  const args = call.getArguments();
  if (callee === 'h' || callee === 'customElement') {
    const tag = args[0]?.asKind(SyntaxKind.StringLiteral)?.getLiteralValue();
    if (!tag) return undefined;
    return {
      tag,
      nameKind: 'missing',
      props: args[1]?.asKind(SyntaxKind.ObjectLiteralExpression),
      childrenStart: 2,
    };
  }
  if (!NAMED_HTML_HELPERS.has(callee)) return undefined;
  const first = args[0];
  const second = args[1];
  if (
    first?.asKind(SyntaxKind.StringLiteral) &&
    (second?.asKind(SyntaxKind.ObjectLiteralExpression) ||
      second?.getKind() === SyntaxKind.NullKeyword)
  ) {
    return {
      tag: callee === 'svgText' ? 'text' : callee,
      name: first.asKind(SyntaxKind.StringLiteral)?.getLiteralValue(),
      nameKind: 'literal',
      props: second.asKind(SyntaxKind.ObjectLiteralExpression),
      childrenStart: 2,
    };
  }
  if (first && Node.isObjectLiteralExpression(first)) {
    return {
      tag: callee === 'svgText' ? 'text' : callee,
      nameKind: 'missing',
      props: first,
      childrenStart: 1,
    };
  }
  if (
    first &&
    (second?.asKind(SyntaxKind.ObjectLiteralExpression) ||
      second?.getKind() === SyntaxKind.NullKeyword) &&
    !first.asKind(SyntaxKind.StringLiteral)
  ) {
    return {
      tag: callee === 'svgText' ? 'text' : callee,
      nameKind: 'non-static',
      props: second?.asKind(SyntaxKind.ObjectLiteralExpression),
      childrenStart: 2,
    };
  }
  return {
    tag: callee === 'svgText' ? 'text' : callee,
    nameKind: 'missing',
    childrenStart: 0,
  };
}

export function isInteractiveElement(parsed: ParsedHyperscript): boolean {
  if (
    parsed.tag === 'input' &&
    getStringProperty(parsed.props, 'type') === 'hidden'
  ) {
    return false;
  }
  if (INTERACTIVE_ELEMENT_TAGS.has(parsed.tag)) return true;
  return hasInteractiveHandler(parsed.props);
}

function hasInteractiveHandler(
  props: ObjectLiteralExpression | undefined,
): boolean {
  if (!props) return false;
  return [...INTERACTIVE_ELEMENT_HANDLERS].some(
    (name) => props.getProperty(name) !== undefined,
  );
}

// ─── styled elements ────────────────────────────────────────────────────────
//
// The contrast proof needs a finer grain than "this component uses these
// sheets". Text takes its colour from the element that carries it or from an
// ancestor that set `color`; the background behind it is almost always painted
// two or three levels up. A component-to-class relation cannot express either,
// so this pass records one node per hyperscript call, the parent link between
// them, and the class each one carries.
//
// It is deliberately separate from `collectInteractiveTemplateElements`: that
// pass records the *interactive* subset under the `template-element` kind, and
// a11y rules, the attestation tooling and the existing graph snapshots all key
// on those ids. Widening it would move ids that other things depend on.

/** Helpers whose call is a template block rather than an element. */
const TEMPLATE_BLOCK_HELPERS = new Set([
  'ifNode',
  'forNode',
  'matchNode',
  'deferNode',
  'content',
  'craftTemplate',
  'renderTemplate',
  'renderContent',
]);

/**
 * What the graph knows about the text an element can hold.
 *
 * `none` is a real answer and not a missing one: an element with only element
 * children has no text of its own, and checking its `color` against its
 * background would report a failure nobody can see.
 */
export type ElementTextKind = 'none' | 'static' | 'dynamic';

type BranchSegment = {
  /** `if:isOpen` — the decision. Two segments with the same key exclude. */
  readonly key: string;
  readonly side: string;
};

type StyleClassResolution =
  | {
      readonly kind: 'resolved';
      readonly keys: readonly string[];
      /**
       * Keys whose `craftStyles(...)` call lives outside a `*.style.ts`. The
       * build plugin only evaluates style modules, so such a class is set on
       * the element and has no CSS behind it.
       */
      readonly outsideStyleModule?: readonly string[];
    }
  | { readonly kind: 'absent' }
  | {
      readonly kind: 'unresolved';
      readonly detail: string;
      /**
       * The class could not be named, but its **type** is a sheet class: an
       * input typed `CraftClass`, or a function returning one. Unknown to the
       * contrast solver, legitimate for the style-only rule.
       */
      readonly typedAsSheetClass?: boolean;
    };

const STYLE_MODULE_FILE = /\.style\.[cm]?[jt]s$/;

function craftStylesSheet(
  identifier: Node,
): { readonly prefix: string; readonly filePath: string } | undefined {
  if (!Node.isIdentifier(identifier)) return undefined;
  const symbol = identifier.getSymbol();
  const resolved = symbol?.getAliasedSymbol() ?? symbol;
  for (const declaration of resolved?.getDeclarations() ?? []) {
    const initializer = Node.isVariableDeclaration(declaration)
      ? declaration.getInitializer()
      : undefined;
    if (!initializer || !Node.isCallExpression(initializer)) continue;
    if (initializer.getExpression().getText() !== 'craftStyles') continue;
    const prefix = initializer
      .getArguments()[0]
      ?.asKind(SyntaxKind.StringLiteral)
      ?.getLiteralValue();
    if (prefix) {
      return { prefix, filePath: declaration.getSourceFile().getFilePath() };
    }
  }
  return undefined;
}

/**
 * Whether a type is a sheet class — `CraftClass<…>` from `@craft-ts/style` —
 * or a function / generator producing one. Read off the alias name because
 * the brand itself is a declared symbol the checker prints as `__@VARIANTS…`.
 */
function isSheetClassType(type: Type, depth = 0): boolean {
  if (depth > 4) return false;
  if (type.getAliasSymbol()?.getName() === 'CraftClass') return true;
  if (type.isUnion()) {
    const members = type
      .getUnionTypes()
      .filter((member) => !member.isNull() && !member.isUndefined());
    return (
      members.length > 0 &&
      members.every((member) => isSheetClassType(member, depth + 1))
    );
  }
  if (
    type.isIntersection() &&
    type
      .getIntersectionTypes()
      .some((member) =>
        member
          .getProperties()
          .some((property) => property.getName().startsWith('__@VARIANTS')),
      )
  ) {
    return true;
  }
  const signatures = type.getCallSignatures();
  if (signatures.length > 0) {
    return signatures.every((signature) => {
      const returned = signature.getReturnType();
      const generatorReturn =
        returned.getSymbol()?.getName() === 'Generator'
          ? returned.getTypeArguments()[1]
          : undefined;
      return isSheetClassType(generatorReturn ?? returned, depth + 1);
    });
  }
  return false;
}

function resolveStyleClasses(
  expression: Node | undefined,
): StyleClassResolution {
  if (!expression) return { kind: 'absent' };
  if (Node.isArrayLiteralExpression(expression)) {
    const parts = expression.getElements().map(resolveStyleClasses);
    const unresolved = parts.find((part) => part.kind === 'unresolved');
    if (unresolved) return unresolved;
    const outside = parts.flatMap((part) =>
      part.kind === 'resolved' ? (part.outsideStyleModule ?? []) : [],
    );
    return {
      kind: 'resolved',
      keys: parts.flatMap((part) =>
        part.kind === 'resolved' ? part.keys : [],
      ),
      ...(outside.length ? { outsideStyleModule: outside } : {}),
    };
  }
  const typedAsSheetClass = (() => {
    try {
      return isSheetClassType(expression.getType());
    } catch {
      return false;
    }
  })();
  if (Node.isPropertyAccessExpression(expression)) {
    const sheet = craftStylesSheet(expression.getExpression());
    if (!sheet) {
      return {
        kind: 'unresolved',
        detail: `${quoted(expression)} does not resolve to a craftStyles(...) sheet, so the class it sets cannot be joined to the style dump.`,
        ...(typedAsSheetClass ? { typedAsSheetClass } : {}),
      };
    }
    const key = `${sheet.prefix}-${expression.getName()}`;
    return {
      kind: 'resolved',
      keys: [key],
      ...(STYLE_MODULE_FILE.test(sheet.filePath)
        ? {}
        : { outsideStyleModule: [key] }),
    };
  }
  return {
    kind: 'unresolved',
    detail: `${quoted(expression)} is not a constant sheet class. The contrast solver reads the styles of a class it can name; a computed class names none.`,
    ...(typedAsSheetClass ? { typedAsSheetClass } : {}),
  };
}

/**
 * Source text for a message: one line, and quoted at most once.
 *
 * A class expression can be a multi-line arrow, and a string literal already
 * carries its own quotes — `''craft-ai-cancel''` in a diagnostic reads as a
 * bug in the tool rather than as a quotation.
 */
function quoted(expression: Node): string {
  const text = expression.getText().replace(/\s+/g, ' ').trim();
  const clipped = text.length > 120 ? `${text.slice(0, 117)}...` : text;
  return /^['"`]/.test(clipped) ? clipped : `'${clipped}'`;
}

/** The `class` prop's initializer, whatever spelling it uses. */
function classExpression(
  props: ObjectLiteralExpression | undefined,
): Node | undefined {
  return props
    ?.getProperty('class')
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializer();
}

const isTextLiteral = (node: Node): boolean =>
  Node.isStringLiteral(node) ||
  Node.isNoSubstitutionTemplateLiteral(node) ||
  Node.isTemplateExpression(node) ||
  Node.isNumericLiteral(node);

/**
 * Whether this element can end up with text in it, and of which kind.
 *
 * A child that is another hyperscript call is structure, not text. Anything
 * else in child position — an identifier bound to a signal, a call, a
 * conditional — can render as a string, so it counts as `dynamic`. Erring
 * towards "can hold text" is the safe direction: the cost is a contrast check
 * on an element that turns out to be empty, and the cost of the other
 * direction is silence about text that fails.
 */
function textKindOf(
  call: CallExpression,
  childrenStart: number,
  bindings: ReadonlyMap<string, Node> = new Map(),
): ElementTextKind {
  let kind: ElementTextKind = 'none';
  for (const rawChild of call.getArguments().slice(childrenStart)) {
    const child = resolveTemplateBinding(rawChild, bindings);
    if (isTextLiteral(child)) return 'static';
    if (Node.isCallExpression(child)) {
      const callee = child.getExpression().getText();
      if (parseCraftHyperscript(child) || TEMPLATE_BLOCK_HELPERS.has(callee)) {
        continue;
      }
    }
    if (Node.isArrayLiteralExpression(child)) continue;
    kind = 'dynamic';
  }
  return kind;
}

/**
 * Recover text known at build time. Nested hyperscript calls contribute their
 * rendered text; dynamic expressions leave the value unknown rather than
 * producing a partial string.
 */
function staticTextOf(
  call: CallExpression,
  childrenStart: number,
  bindings: ReadonlyMap<string, Node> = new Map(),
): string | undefined {
  const collect = (expression: Node): string | undefined => {
    const node = resolveTemplateBinding(expression, bindings);
    if (
      Node.isStringLiteral(node) ||
      Node.isNoSubstitutionTemplateLiteral(node)
    ) {
      return node.getLiteralValue();
    }
    if (Node.isNumericLiteral(node)) return node.getLiteralValue().toString();
    if (Node.isArrayLiteralExpression(node)) {
      const parts = node.getElements().map(collect);
      return parts.every((part) => part !== undefined)
        ? parts.join('')
        : undefined;
    }
    if (Node.isCallExpression(node)) {
      const parsed = parseCraftHyperscript(node);
      if (parsed) return staticTextOf(node, parsed.childrenStart, bindings);
    }
    return undefined;
  };

  const parts = call.getArguments().slice(childrenStart).map(collect);
  return parts.every((part) => part !== undefined) ? parts.join('') : undefined;
}

/** Resolve a template-helper parameter to the expression supplied at its call site. */
function resolveTemplateBinding(
  node: Node,
  bindings: ReadonlyMap<string, Node>,
): Node {
  if (!Node.isIdentifier(node)) return node;
  const bound = bindings.get(node.getText());
  return bound && bound !== node
    ? resolveTemplateBinding(bound, bindings)
    : node;
}

type TemplateHelperFunction =
  | import('./graph-ast.js').ArrowFunction
  | import('./graph-ast.js').FunctionDeclaration
  | import('./graph-ast.js').FunctionExpression
  | import('./graph-ast.js').MethodDeclaration;

function isTemplateHelperFunction(node: Node): node is TemplateHelperFunction {
  return (
    Node.isArrowFunction(node) ||
    Node.isFunctionDeclaration(node) ||
    Node.isFunctionExpression(node) ||
    Node.isMethodDeclaration(node)
  );
}

function returnsTemplateNode(expression: Node): boolean {
  if (Node.isCallExpression(expression)) {
    return (
      parseCraftHyperscript(expression) !== undefined ||
      TEMPLATE_BLOCK_HELPERS.has(expression.getExpression().getText())
    );
  }
  if (Node.isArrayLiteralExpression(expression)) {
    return expression.getElements().some(returnsTemplateNode);
  }
  if (Node.isConditionalExpression(expression)) {
    return (
      returnsTemplateNode(expression.getWhenTrue()) ||
      returnsTemplateNode(expression.getWhenFalse())
    );
  }
  if (
    Node.isParenthesizedExpression(expression) ||
    Node.isAsExpression(expression) ||
    Node.isSatisfiesExpression(expression)
  ) {
    return returnsTemplateNode(expression.getExpression());
  }
  return false;
}

/**
 * The element calls used by the contrast graph are sometimes hidden behind a
 * small render helper (`skipLink` is one). Resolve its returned expression and
 * bind its parameters to the call-site arguments so the caller's element tree
 * retains the helper's tag and class and the caller's text.
 */
function templateHelperReturns(
  call: CallExpression,
  inheritedBindings: ReadonlyMap<string, Node>,
  activeHelpers: ReadonlySet<Node>,
):
  | {
      readonly expressions: readonly Node[];
      readonly bindings: ReadonlyMap<string, Node>;
      readonly declaration: Node;
    }
  | undefined {
  const callee = call.getExpression();
  const symbol = callee.getSymbol();
  const resolved = symbol?.getAliasedSymbol() ?? symbol;
  const declarations = resolved?.getDeclarations() ?? [];

  for (const declaration of declarations) {
    let implementation: TemplateHelperFunction | undefined;
    if (isTemplateHelperFunction(declaration)) {
      implementation = declaration;
    } else if (Node.isVariableDeclaration(declaration)) {
      const initializer = declaration.getInitializer();
      if (initializer && isTemplateHelperFunction(initializer)) {
        implementation = initializer;
      }
    }
    if (!implementation || activeHelpers.has(implementation)) continue;
    const body = implementation.getBody();
    if (!body) continue;

    const bindings = new Map(inheritedBindings);
    implementation.getParameters().forEach((parameter, index) => {
      const argument = call.getArguments()[index];
      if (argument) {
        bindings.set(
          parameter.getName(),
          resolveTemplateBinding(argument, inheritedBindings),
        );
      }
    });

    const expressions: Node[] = [];
    if (!Node.isBlock(body)) {
      expressions.push(body);
    } else {
      const collectReturns = (node: Node): void => {
        if (isTemplateHelperFunction(node)) return;
        if (Node.isReturnStatement(node)) {
          const expression = node.getExpression();
          if (expression) expressions.push(expression);
          return;
        }
        node.forEachChild(collectReturns);
      };
      collectReturns(body);
    }
    if (expressions.some(returnsTemplateNode)) {
      return { expressions, bindings, declaration: implementation };
    }
  }
  return undefined;
}

/**
 * The branch an element sits in, as a path of exclusive decisions.
 *
 * Only `ifNode` contributes: its two arms are mutually exclusive by
 * construction, which is the one exclusivity the graph can prove rather than
 * assume. `forNode` and `matchNode` bodies are walked, and contribute nothing
 * — a repeated element is co-present with itself, and a match arm's
 * exclusivity depends on the discriminant, which is not read here.
 */
function branchSegmentFor(
  call: CallExpression,
  argument: Node,
): BranchSegment | undefined {
  if (call.getExpression().getText() !== 'ifNode') return undefined;
  const args = call.getArguments();
  const condition = args[0]?.getText() ?? '?';
  if (args[1] === argument) return { key: `if:${condition}`, side: 'true' };
  if (args[2] === argument) return { key: `if:${condition}`, side: 'false' };
  return undefined;
}

const branchPathText = (path: readonly BranchSegment[]): string =>
  path.map((segment) => `${segment.key}=${segment.side}`).join('+');

/**
 * One node per hyperscript call, plus the tree between them.
 *
 * The walk is explicit rather than a `walkTemplate` visit because the parent
 * of an element is the enclosing *element*, not the enclosing AST node: a
 * `div` inside `ifNode(c, () => span(...))` is a child of nothing in the AST
 * sense and a child of the `div` above the `ifNode` in the render sense.
 */
function collectStyledElements(builder: GraphBuilder): void {
  for (const component of builder.components) {
    const template = component.call.getArguments()[1];
    for (const part of templateImplementationParts(template)) {
      walkStyledElements(builder, component, part, undefined, [], 0);
    }
  }
}

function walkStyledElements(
  builder: GraphBuilder,
  component: ComponentInfo,
  node: Node,
  parentId: string | undefined,
  branch: readonly BranchSegment[],
  depth: number,
  context: {
    readonly bindings: ReadonlyMap<string, Node>;
    readonly instanceCall?: CallExpression;
    readonly activeHelpers: ReadonlySet<Node>;
  } = { bindings: new Map(), activeHelpers: new Set() },
): void {
  const descend = (
    child: Node,
    nextParent: string | undefined,
    nextBranch: readonly BranchSegment[],
    nextDepth: number,
    nextContext = context,
  ) =>
    walkStyledElements(
      builder,
      component,
      child,
      nextParent,
      nextBranch,
      nextDepth,
      nextContext,
    );

  if (Node.isCallExpression(node)) {
    const callee = node.getExpression().getText();
    if (isComponentDeclarationCallee(callee)) return;

    const child = findComponentForCall(builder, node);
    if (child && child !== component) {
      // Where a child component is rendered, so a component whose text
      // inherits its colour can be judged once per surface it appears on
      // rather than once in the abstract.
      if (parentId) {
        addEdge(builder, parentId, child.node.id, 'renders', 'ast');
      }
      for (const argument of node.getArguments()) {
        descend(argument, parentId, branch, depth);
      }
      return;
    }

    const parsed = parseCraftHyperscript(node);
    if (parsed) {
      const element = addStyledElementNode(
        builder,
        component,
        node,
        parsed,
        branch,
        depth,
        context.bindings,
        context.instanceCall,
      );
      if (parentId) {
        addEdge(builder, parentId, element.id, 'contains', 'ast');
      } else {
        addEdge(builder, component.node.id, element.id, 'contains', 'ast');
      }
      for (const argument of node.getArguments()) {
        descend(argument, element.id, branch, depth + 1);
      }
      return;
    }

    const helper = templateHelperReturns(
      node,
      context.bindings,
      context.activeHelpers,
    );
    if (helper) {
      const instanceCall = context.instanceCall ?? node;
      const activeHelpers = new Set(context.activeHelpers);
      activeHelpers.add(helper.declaration);
      const helperContext = {
        bindings: helper.bindings,
        instanceCall,
        activeHelpers,
      };
      for (const expression of helper.expressions) {
        descend(expression, parentId, branch, depth, helperContext);
      }
      return;
    }

    if (TEMPLATE_BLOCK_HELPERS.has(callee)) {
      for (const argument of node.getArguments()) {
        const segment = branchSegmentFor(node, argument);
        descend(
          argument,
          parentId,
          segment ? [...branch, segment] : branch,
          depth,
        );
      }
      return;
    }
  }

  node.forEachChild((child) => descend(child, parentId, branch, depth));
}

// Absence is evidence only for explicit attributes on an unwrapped element.
// A spread/computed key or node directive may supply the driver at runtime.
function knownStyleAxisAttributes(
  call: CallExpression,
  props?: ObjectLiteralExpression,
) {
  const parent = call.getParent();
  if (
    !props ||
    (Node.isPropertyAccessExpression(parent) && parent.getExpression() === call)
  )
    return;
  const names: string[] = [];
  for (const prop of props.getProperties()) {
    if (
      !Node.isPropertyAssignment(prop) &&
      !Node.isShorthandPropertyAssignment(prop) &&
      !Node.isMethodDeclaration(prop)
    )
      return;
    const name = prop.getNameNode();
    if (!Node.isStringLiteral(name) && !Node.isIdentifier(name)) return;
    const text = Node.isStringLiteral(name)
      ? name.getLiteralValue()
      : name.getText();
    if (text.startsWith('data-')) names.push(text.toLowerCase());
    // `asyncPhase` / `observePhase` write `data-async-phase` on the element.
    else if (text === 'asyncPhase' || text === 'observePhase')
      names.push('data-async-phase');
  }
  return [...new Set(names)].sort();
}

function addStyledElementNode(
  builder: GraphBuilder,
  component: ComponentInfo,
  call: CallExpression,
  parsed: ParsedHyperscript,
  branch: readonly BranchSegment[],
  depth: number,
  bindings: ReadonlyMap<string, Node> = new Map(),
  instanceCall?: CallExpression,
): DependencyGraphNode {
  const localAxisAttributes = knownStyleAxisAttributes(call, parsed.props);
  const classValue = classExpression(parsed.props);
  const classes = resolveStyleClasses(
    classValue ? resolveTemplateBinding(classValue, bindings) : undefined,
  );
  const textKind = textKindOf(call, parsed.childrenStart, bindings);
  const staticText =
    textKind === 'static'
      ? staticTextOf(call, parsed.childrenStart, bindings)
      : undefined;
  const sourceCall = instanceCall ?? call;
  const filePath = sourceCall.getSourceFile().getFilePath();
  const label = parsed.name ? `${parsed.tag}.${parsed.name}` : `${parsed.tag}`;
  const id = stableNodeId(
    'styled-element',
    'styled-element',
    sourceCall,
    instanceCall
      ? `helper:${call.getSourceFile().getFilePath()}#${call.getStart()}`
      : undefined,
  );

  const element = addNode(
    builder,
    {
      id,
      kind: 'styled-element',
      label,
      filePath,
      line: sourceCall.getStartLineNumber(),
      details: {
        tag: parsed.tag,
        localName: parsed.name,
        component: component.node.label,
        componentId: component.node.id,
        depth,
        branch: branchPathText(branch),
        branchSegments: branch.map((segment) => ({ ...segment })),
        mayContainText: textKind !== 'none',
        textKind,
        ...(staticText !== undefined ? { staticText } : {}),
        classKeys: classes.kind === 'resolved' ? classes.keys : [],
        ...(localAxisAttributes ? { localAxisAttributes } : {}),
        ...(classes.kind === 'resolved' && classes.outsideStyleModule
          ? { sheetOutsideStyleModule: classes.outsideStyleModule }
          : {}),
        ...(classes.kind === 'unresolved' && classes.typedAsSheetClass
          ? { classTypedAsSheetClass: true }
          : {}),
      },
    },
    sourceCall,
  );

  if (classes.kind === 'resolved') {
    for (const key of classes.keys) {
      addEdge(builder, element.id, styleClassNodeId(key), 'styled-by', 'ast', {
        classKey: key,
      });
    }
  } else if (classes.kind === 'unresolved') {
    // Not silence: an element the pass cannot attach to a class is an element
    // the contrast report has to declare indeterminate, and it can only do
    // that if the gap is recorded rather than skipped.
    builder.diagnostics.push({
      code: 'styled-element-class-unresolved',
      message: `${component.node.label}: ${classes.detail}`,
      proof: {
        filePath,
        line: sourceCall.getStartLineNumber(),
        symbol: component.node.label,
      },
    });
    element.details = {
      ...(element.details ?? {}),
      unresolvedClass: classes.detail,
    };
  }

  return element;
}

/**
 * The style-class node id, spelled here rather than imported.
 *
 * `style-graph.ts` imports this module; importing it back would close a cycle
 * for one template literal. The two are pinned together by
 * `style-graph.spec.ts`, which asserts they agree.
 */
export const styleClassNodeId = (key: string): string => `style-class:${key}`;

function analyzePrimitiveInsertionMetadata(builder: GraphBuilder): void {
  const scopes: { node: Node; ownerId: string }[] = [];
  let accessesByName: PropertyAccessIndex | undefined;
  for (const service of builder.services) {
    const factory = service.call.getArguments()[1];
    if (factory) scopes.push({ node: factory, ownerId: service.node.id });
  }
  for (const component of builder.components) {
    const setup = component.call.getArguments()[1];
    for (const node of componentImplementationParts(setup)) {
      scopes.push({ node, ownerId: component.node.id });
    }
  }
  for (const { node, ownerId } of scopes) {
    for (const call of descendantsOfKind(node, SyntaxKind.CallExpression)) {
      if (isPrimitiveFactory(call)) {
        const primitive = primitiveFactoryName(call);
        const methods = primitive
          ? exposedPrimitiveMethods(call)
          : new Set<string>();
        if (primitive && methods.size > 0) {
          const primitiveNode = addPrimitiveNode(
            builder,
            call,
            primitive,
            ownerId,
          );
          primitiveNode.details = {
            ...(primitiveNode.details ?? {}),
            exposedMethods: [
              ...new Set([
                ...readStringArray(primitiveNode.details?.['exposedMethods']),
                ...methods,
              ]),
            ],
          };
          for (const method of methods) {
            const property = addPrimitiveMemberProperty(
              builder,
              primitiveNode.id,
              method,
              call,
            );
            property.details = {
              ...(property.details ?? {}),
              exposedMethod: true,
            };
          }
          accessesByName ??= indexPropertyAccessesByName(builder.project);
          addExposedPrimitiveMethodUsageEdges(
            builder,
            primitiveNode,
            call,
            methods,
            accessesByName,
          );
        }
      }
    }
  }
}

function analyzeInsertions(builder: GraphBuilder): void {
  const scopes: { node: Node; ownerId: string }[] = [];
  for (const service of builder.services) {
    const factory = service.call.getArguments()[1];
    if (factory) scopes.push({ node: factory, ownerId: service.node.id });
  }
  for (const component of builder.components) {
    const setup = component.call.getArguments()[1];
    for (const node of componentImplementationParts(setup)) {
      scopes.push({ node, ownerId: component.node.id });
    }
  }
  for (const { node, ownerId } of scopes) {
    for (const call of descendantsOfKind(node, SyntaxKind.CallExpression)) {
      const name = call.getExpression().getText();
      if (name === 'insertReactOnMutation') {
        addReactOnMutation(builder, call, ownerId, 'query');
      }
      if (name === 'insertStateReactOnMutation') {
        addReactOnMutation(builder, call, ownerId, 'state');
      }
      if (QUERY_CACHE_INSERTIONS.has(name)) {
        addPersistedQueryCache(builder, call, ownerId);
      }
    }
  }
}

type PropertyAccessIndex = Map<
  string,
  { order: number; access: PropertyAccessExpression }[]
>;

/**
 * Every property access of the project, bucketed by accessed name.
 *
 * Built once and shared by all primitives: scanning the whole project per
 * primitive made this pass the most expensive part of the analysis.
 */
function indexPropertyAccessesByName(project: Project): PropertyAccessIndex {
  const index: PropertyAccessIndex = new Map();
  let order = 0;
  for (const sourceFile of project.getSourceFiles()) {
    for (const access of descendantsOfKind(
      sourceFile,
      SyntaxKind.PropertyAccessExpression,
    )) {
      const name = access.getName();
      const bucket = index.get(name);
      const entry = { order: order++, access };
      if (bucket) bucket.push(entry);
      else index.set(name, [entry]);
    }
  }
  return index;
}

function addExposedPrimitiveMethodUsageEdges(
  builder: GraphBuilder,
  primitive: DependencyGraphNode,
  declaration: CallExpression,
  methods: ReadonlySet<string>,
  accessesByName: PropertyAccessIndex,
): void {
  const variableDeclaration = primitiveVariableDeclaration(declaration);
  const bindingNodes = variableDeclaration
    ? bindingIdentifierNodes(variableDeclaration.getNameNode())
    : [];
  const bindingKeys = new Set(
    bindingNodes.map((node) => symbolKey(node.getSymbol())).filter(Boolean),
  );
  const bindingNames = new Set(
    bindingNodes
      .map((node) => node.getText())
      .concat(
        typeof primitive.details?.['name'] === 'string'
          ? [primitive.details['name']]
          : [],
      ),
  );
  const primitiveName =
    typeof primitive.details?.['name'] === 'string'
      ? primitive.details['name']
      : undefined;
  const namedPrimitiveCount = primitiveName
    ? [...builder.nodes.values()].filter(
        (node) =>
          node.kind === 'primitive' && node.details?.['name'] === primitiveName,
      ).length
    : 0;
  const ownerId =
    typeof primitive.details?.['ownerId'] === 'string'
      ? primitive.details['ownerId']
      : primitive.id;

  // Every matching access ends with one of `methods`, so only those buckets
  // can match. Sorting by `order` keeps the project-wide visit order, which
  // matters because addEdge lets the last call site win.
  const candidates = [...methods]
    .flatMap((method) => accessesByName.get(method) ?? [])
    .sort((left, right) => left.order - right.order);
  for (const { access } of candidates) {
    const chain = propertyAccessChain(access);
    const root = rootIdentifier(access);
    const method = chain?.at(-1) ?? access.getName();
    const nestedMethod = chain?.at(-1);
    const isNamedNestedMethod =
      Boolean(primitiveName) &&
      (!root || chain?.length !== 2 || namedPrimitiveCount === 1) &&
      methods.has(method) &&
      access.getText().endsWith(`${primitiveName}.${method}`);
    if (
      (!root && !isNamedNestedMethod) ||
      (!isNamedNestedMethod && chain?.length !== 2) ||
      !method ||
      (!methods.has(method) && !isNamedNestedMethod) ||
      (!isNamedNestedMethod && !bindingNames.has(chain?.[0] ?? ''))
    ) {
      continue;
    }
    const key = root ? symbolKey(root.getSymbol()) : undefined;
    if (
      !isNamedNestedMethod &&
      variableDeclaration &&
      bindingKeys.size > 0 &&
      (!key || !bindingKeys.has(key))
    ) {
      continue;
    }
    // An unbound primitive is reached from another file only through a path
    // that names it (`View.clientCurrency.client.changeClient`).
    if (
      !variableDeclaration &&
      !isNamedNestedMethod &&
      access.getSourceFile().getFilePath() !== primitive.filePath
    ) {
      continue;
    }
    addEdge(
      builder,
      ownerId,
      `property:${primitive.id}:${method}`,
      'uses-property',
      'ast',
      {
        path: nestedMethod ?? method,
        callSite: {
          filePath: access.getSourceFile().getFilePath(),
          line: access.getStartLineNumber(),
          offset: access.getStart(),
        },
      },
    );
  }
}

function primitiveVariableDeclaration(
  call: CallExpression,
): import('./graph-ast.js').VariableDeclaration | undefined {
  let current: Node | undefined = call.getParent();
  while (current) {
    if (Node.isVariableDeclaration(current)) return current;
    if (
      Node.isArrowFunction(current) ||
      Node.isFunctionExpression(current) ||
      Node.isMethodDeclaration(current)
    ) {
      return undefined;
    }
    current = current.getParent();
  }
  return undefined;
}

function bindingIdentifierNodes(
  node: Node,
): import('./graph-ast.js').Identifier[] {
  if (Node.isIdentifier(node)) return [node];
  if (Node.isObjectBindingPattern(node) || Node.isArrayBindingPattern(node)) {
    return node
      .getElements()
      .flatMap((element) =>
        Node.isBindingElement(element)
          ? bindingIdentifierNodes(element.getNameNode())
          : [],
      );
  }
  return [];
}

function exposedPrimitiveMethods(call: CallExpression): Set<string> {
  const methods = new Set<string>();
  for (const argument of call.getArguments().slice(2)) {
    collectInsertionMethods(argument, methods);
  }
  return methods;
}

function collectInsertionMethods(node: Node, methods: Set<string>): void {
  const current = unwrapExpression(node);
  if (!current) return;

  // An insertion is a generator function of the primitive's context.
  if (Node.isFunctionExpression(current) && current.isGenerator()) {
    // An insertion exposes what it yields: `yield* craftMethod('name', …)`,
    // `yield* craftExpose('name', fn)`, and the members of a nested
    // `yield* craftPipe(context, …)`.
    for (const yielded of insertionYieldedCalls(current)) {
      if (yielded.isPrivate) continue;
      const callee = yielded.call.getExpression().getText();
      if (callee === 'craftPipe') {
        for (const member of yielded.call.getArguments().slice(1)) {
          collectInsertionMethods(member, methods);
        }
        continue;
      }
      const name = getStringArgument(yielded.call, 0);
      if (!name) continue;
      if (callee === 'craftMethod') methods.add(name);
      if (callee === 'craftExpose') {
        const value = unwrapExpression(yielded.call.getArguments()[1]);
        if (
          value &&
          (Node.isArrowFunction(value) || Node.isFunctionExpression(value))
        ) {
          methods.add(name);
        }
      }
    }
    return;
  }

  if (
    Node.isCallExpression(current) &&
    Node.isIdentifier(current.getExpression()) &&
    INSERTION_PIPES.has(current.getExpression().getText())
  ) {
    for (const argument of current.getArguments()) {
      collectInsertionMethods(argument, methods);
    }
  }
}

/**
 * The calls an insertion body yields as statements — `yield* <call>` or
 * `const x = yield* <call>` — looking through `craftPrivate(<call>)`.
 */
function insertionYieldedCalls(
  node: import('./graph-ast.js').FunctionExpression,
): { call: CallExpression; isPrivate: boolean }[] {
  const body = node.getBody();
  if (!Node.isBlock(body)) return [];
  const result: { call: CallExpression; isPrivate: boolean }[] = [];
  for (const statement of body.getStatements()) {
    const expressions: (Node | undefined)[] = Node.isExpressionStatement(
      statement,
    )
      ? [statement.getExpression()]
      : Node.isVariableStatement(statement)
        ? statement
            .getDeclarations()
            .map((declaration) => declaration.getInitializer())
        : [];
    for (const expression of expressions) {
      const yielded = unwrapExpression(expression);
      if (
        !yielded ||
        !Node.isYieldExpression(yielded) ||
        !yielded.getAsteriskToken()
      ) {
        continue;
      }
      // `unwrapExpression` looks through `craftPrivate(...)`: test it first.
      let call: Node | undefined = yielded.getExpression();
      while (call && Node.isParenthesizedExpression(call)) {
        call = call.getExpression();
      }
      const isPrivate =
        call !== undefined &&
        Node.isCallExpression(call) &&
        call.getExpression().getText() === 'craftPrivate';
      call = unwrapExpression(call);
      if (call && Node.isCallExpression(call)) result.push({ call, isPrivate });
    }
  }
  return result;
}

function returnedObject(
  node:
    | import('./graph-ast.js').ArrowFunction
    | import('./graph-ast.js').FunctionExpression,
): import('./graph-ast.js').ObjectLiteralExpression | undefined {
  let body = node.getBody();
  if (Node.isParenthesizedExpression(body)) body = body.getExpression();
  if (Node.isObjectLiteralExpression(body)) return body;
  if (!Node.isBlock(body)) return undefined;
  const returned = body.getStatements().find(Node.isReturnStatement);
  const expression = returned?.getExpression();
  return expression && Node.isObjectLiteralExpression(expression)
    ? expression
    : undefined;
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function addReactOnMutation(
  builder: GraphBuilder,
  call: CallExpression,
  ownerId: string,
  hostPrimitive: 'query' | 'state',
): void {
  const host = nearestHostPrimitive(
    builder,
    call,
    ownerId,
    new Set([hostPrimitive]),
  );
  const mutationName = identifierText(call.getArguments()[0]);
  if (!host || !mutationName) return;
  const mutationNode =
    findOwnedPrimitive(builder, ownerId, mutationName, 'mutation') ??
    findServiceMutation(builder, call.getArguments()[0], mutationName);
  if (!mutationNode) return;
  addEdge(builder, mutationNode.id, host.id, 'triggers', 'ast', {
    insertion: 'react-on-mutation',
    line: call.getStartLineNumber(),
  });
}

function findServiceMutation(
  builder: GraphBuilder,
  reference: Node | undefined,
  mutationName: string,
): DependencyGraphNode | undefined {
  const identifier = unwrapExpression(reference);
  if (!identifier || !Node.isIdentifier(identifier)) return undefined;

  const key = symbolKey(identifier.getSymbol());
  const service =
    (key && builder.serviceByHelperKey.get(key)) ??
    serviceForBindingReference(builder, identifier);
  return service
    ? findOwnedPrimitive(builder, service.node.id, mutationName, 'mutation')
    : undefined;
}

function serviceForBindingReference(
  builder: GraphBuilder,
  identifier: import('./graph-ast.js').Identifier,
): ServiceInfo | undefined {
  for (const declaration of identifier.getSymbol()?.getDeclarations() ?? []) {
    const variable = declaration.getFirstAncestorByKind(
      SyntaxKind.VariableDeclaration,
    );
    const initializer = variable?.getInitializer();
    const serviceCall =
      initializer &&
      descendantsOfKind(initializer, SyntaxKind.CallExpression).find((call) =>
        findServiceForCall(builder, call),
      );
    const service = serviceCall && findServiceForCall(builder, serviceCall);
    if (service) return service;
  }
  return undefined;
}

function addPersistedQueryCache(
  builder: GraphBuilder,
  call: CallExpression,
  ownerId: string,
): void {
  const identity = persistedIdentityOf(call);
  if (!identity) return;
  const host = nearestHostPrimitive(builder, call, ownerId);
  if (!host) return;
  host.details = {
    ...(host.details ?? {}),
    persisted: true,
    persistedUnique: identity.unique,
  };
}

/**
 * Whether an `insertQueryCache(...)` or `insertPersisted(...)` call persists,
 * read from its arguments:
 * the same insertion is an in-memory cache `insertQueryCache(options?)` or a
 * persisted one `insertQueryCache(identity, options?)`, so the name alone says
 * nothing.
 *
 * - `insertQueryCache()` and `insertQueryCache({ staleTime, ... })`: memory.
 * - `insertQueryCache(craftUnique(...), ...)`: persisted, with a unique identity.
 * - `insertQueryCache({ storeName, key }, ...)` (an identity-shaped object, or
 *   any second argument): persisted, without `craftUnique` — the violation the
 *   persisted-identity check reports.
 * - a variable: followed to its static initializer, then read the same way; one
 *   that cannot be resolved is treated as a memory cache (the type already
 *   requires a `CraftUnique` identity to persist).
 */
function persistedIdentityOf(
  call: CallExpression,
): { unique: boolean } | undefined {
  const args = call.getArguments();
  if (args.length === 0) return undefined;
  const first = resolveStaticArgument(args[0]);
  if (isCraftUniqueCall(first)) return { unique: true };
  if (
    first?.isKind(SyntaxKind.ObjectLiteralExpression) &&
    first.getProperties().some((property) => {
      const name =
        Node.isPropertyAssignment(property) ||
        Node.isShorthandPropertyAssignment(property)
          ? property.getName()
          : undefined;
      return name === 'storeName' || name === 'key';
    })
  ) {
    return { unique: false };
  }
  if (args.length >= 2) return { unique: false };
  return undefined;
}

function isCraftUniqueCall(node: Node | undefined): boolean {
  return (
    Boolean(node?.isKind(SyntaxKind.CallExpression)) &&
    (node as CallExpression).getExpression().getText() === 'craftUnique'
  );
}

/** The expression an argument statically stands for: itself, or a `const` initializer. */
function resolveStaticArgument(node: Node | undefined): Node | undefined {
  let current = unwrapExpression(node);
  const visited = new Set<Node>();
  while (current && Node.isIdentifier(current) && !visited.has(current)) {
    visited.add(current);
    const declaration = current
      .getSymbol()
      ?.getDeclarations()
      .find(Node.isVariableDeclaration);
    const initializer = declaration?.getInitializer();
    if (!initializer) return current;
    current = unwrapExpression(initializer);
  }
  return current;
}

function nearestHostPrimitive(
  builder: GraphBuilder,
  node: Node,
  aggregateOwnerId: string,
  hosts: ReadonlySet<string> = HOST_PRIMITIVES,
): DependencyGraphNode | undefined {
  let current: Node | undefined = node.getParent();
  while (current) {
    if (Node.isCallExpression(current) && isPrimitiveFactory(current)) {
      const primitive = primitiveFactoryName(current);
      if (primitive && hosts.has(primitive)) {
        return addPrimitiveNode(builder, current, primitive, aggregateOwnerId);
      }
    }
    current = current.getParent();
  }
  return undefined;
}

function findOwnedPrimitive(
  builder: GraphBuilder,
  ownerId: string,
  name: string,
  primitive?: string,
): DependencyGraphNode | undefined {
  return preferOwnerLevelPrimitive(
    builder,
    [...builder.nodes.values()].filter(
      (node) =>
        node.kind === 'primitive' &&
        node.details?.['ownerId'] === ownerId &&
        (primitive === undefined ||
          node.details?.['primitive'] === primitive) &&
        (node.details?.['usage'] === name || node.details?.['name'] === name),
    ),
  );
}

/**
 * The owner's own primitive, when one of its primitives' insertions yields a
 * member of the same name: `Service.decrement` designates the service's
 * `craftMethod('decrement')`, not the `decrement` of a state it wraps — both
 * carry the service as their owner.
 */
function preferOwnerLevelPrimitive(
  builder: GraphBuilder,
  matches: readonly DependencyGraphNode[],
): DependencyGraphNode | undefined {
  if (matches.length < 2) return matches[0];
  const members = primitiveMembers.get(builder);
  return matches.find((node) => !members?.has(node.id)) ?? matches[0];
}

/** The primitives declared inside another primitive (an insertion's yields). */
const primitiveMembers = new WeakMap<GraphBuilder, Set<string>>();

function identifierText(node: Node | undefined): string | undefined {
  const current = unwrapExpression(node);
  if (!current) return undefined;
  if (Node.isIdentifier(current)) return current.getText();
  return undefined;
}

/** The route fields that run code of their own, each a `route-hook` node. */
const ROUTE_HOOK_NAMES: ReadonlySet<string> = new Set([
  'canActivate',
  'canMatch',
  'holdUntil',
  'queryParams',
  'handleExceptions',
]);

function analyzeRoutes(builder: GraphBuilder): void {
  for (const routeInfos of builder.routeFiles.values()) {
    for (const route of routeInfos) {
      for (const property of route.object.getProperties()) {
        if (!Node.isPropertyAssignment(property)) continue;
        if (property.getName() === 'component') {
          const component = findComponentForExpression(
            builder,
            property.getInitializer(),
          );
          if (component) {
            addEdge(builder, route.node.id, component.node.id, 'loads', 'ast');
          }
        }
        if (property.getName() === 'loadComponent') {
          for (const identifier of descendantsOfKind(
            property,
            SyntaxKind.Identifier,
          )) {
            const component = findComponentForExpression(builder, identifier);
            if (component) {
              addEdge(
                builder,
                route.node.id,
                component.node.id,
                'loads',
                'ast',
              );
            }
          }
        }
      }
      // A handler's `renderComponent` lazy-loads a component for this route
      // too, whether it sits in the definition or in the third argument.
      for (const declaration of [route.object, route.exceptionHandlers]) {
        if (declaration) linkRouteImports(builder, route, declaration);
      }
      const hooks = new Map<string, Node>();
      for (const property of route.object.getProperties()) {
        if (!Node.isPropertyAssignment(property)) continue;
        const name = property.getName();
        if (ROUTE_HOOK_NAMES.has(name)) hooks.set(name, property);
      }
      // Same field, same node: moving the handlers from one place to the other
      // must not change the graph. The argument wins, as it does at runtime.
      if (route.exceptionHandlers) {
        hooks.set('handleExceptions', route.exceptionHandlers);
      }
      // One node per reaction: its name says why the route goes away.
      for (const reaction of navigateWhenReactions(route.object)) {
        hooks.set(`navigateWhen.${reaction.getName()}`, reaction);
      }
      for (const [name, declaration] of hooks) {
        const hook = addNode(
          builder,
          {
            id: `route-hook:${route.node.id}:${name}`,
            kind: 'route-hook',
            label: `${route.node.label}.${name}`,
            filePath: route.sourceFile.getFilePath(),
            line: declaration.getStartLineNumber(),
          },
          declaration,
        );
        addEdge(builder, route.node.id, hook.id, 'contains', 'ast');
        collectRouteHookServiceDependencies(builder, hook.id, declaration);
      }
    }
  }
}

/** The reactions of `navigateWhen: { orderPaid: … }`, written as fields or methods. */
function navigateWhenReactions(
  route: ObjectLiteralExpression,
): (PropertyAssignment | MethodDeclaration)[] {
  const table = route.getProperty('navigateWhen');
  const reactions = unwrapExpression(
    Node.isPropertyAssignment(table) ? table.getInitializer() : undefined,
  );
  return Node.isObjectLiteralExpression(reactions)
    ? reactions
        .getProperties()
        .filter(
          (property) =>
            Node.isPropertyAssignment(property) ||
            Node.isMethodDeclaration(property),
        )
    : [];
}

/** The components and child routes a route declaration imports lazily. */
function linkRouteImports(
  builder: GraphBuilder,
  route: RouteInfo,
  declaration: Node,
): void {
  for (const specifier of findDynamicImportSpecifiers(declaration)) {
    const target = resolveImportedSource(
      route.sourceFile,
      specifier,
      builder.project,
    );
    if (!target) continue;
    const exportNames = findDynamicImportExportNames(declaration, specifier);
    for (const component of builder.components.filter(
      (candidate) =>
        candidate.node.filePath === target.getFilePath() &&
        (exportNames === undefined ||
          exportNames.length === 0 ||
          componentExportNames(candidate).some((name) =>
            exportNames.includes(name),
          )),
    )) {
      addEdge(builder, route.node.id, component.node.id, 'loads', 'ast');
    }
    for (const childRoute of builder.routeFiles.get(target.getFilePath()) ??
      []) {
      addEdge(builder, route.node.id, childRoute.node.id, 'loads', 'ast');
    }
  }
}

function collectRouteHookServiceDependencies(
  builder: GraphBuilder,
  hookId: string,
  declaration: Node,
): void {
  const visitedDeclarations = new Set<string>();
  const pendingScopes: Node[] = [declaration];

  while (pendingScopes.length > 0) {
    const scope = pendingScopes.shift();
    if (!scope) continue;

    // A handler map can itself be a call: `craftRoute(p, d, handlersFor(x))`.
    const calls = [
      ...(Node.isCallExpression(scope) ? [scope] : []),
      ...descendantsOfKind(scope, SyntaxKind.CallExpression),
    ];
    for (const call of calls) {
      const httpClientUsage = findCraftHttpClientUsage(call);
      if (httpClientUsage) {
        addHttpClientUsage(builder, hookId, httpClientUsage);
        addHttpClientDependencies(builder, hookId, httpClientUsage);
      }
      const temporalUsage = findCraftTemporalUsage(call);
      if (temporalUsage) addTemporalUsage(builder, hookId, temporalUsage);
      const helper = findServiceForCall(builder, call);
      if (helper) {
        addEdge(builder, hookId, helper.node.id, 'depends-on', 'type');
      }

      for (const declaration of resolveCallableDeclarations(call)) {
        if (declaration.getSourceFile().isDeclarationFile()) continue;
        const declarationKey = `${declaration.getSourceFile().getFilePath()}:${declaration.getStart()}`;
        if (visitedDeclarations.has(declarationKey)) continue;
        visitedDeclarations.add(declarationKey);
        pendingScopes.push(declaration);
      }
    }
  }
}

function resolveCallableDeclarations(call: CallExpression): Node[] {
  const identifier = rootIdentifier(call.getExpression());
  const symbol = identifier?.getSymbol();
  const resolved = symbol?.getAliasedSymbol() ?? symbol;
  return resolved?.getDeclarations() ?? [];
}

function analyzeRouteObject(builder: GraphBuilder, route: RouteInfo): void {
  collectProvides(builder, route.node.id, route.object);
}

function collectProvides(
  builder: GraphBuilder,
  ownerId: string,
  object: Node | undefined,
): void {
  if (!object || !Node.isObjectLiteralExpression(object)) return;
  const property = object.getProperty('providers');
  if (!property || !Node.isPropertyAssignment(property)) return;
  collectProviderCalls(builder, ownerId, property);
}

function collectProviderCalls(
  builder: GraphBuilder,
  ownerId: string,
  container: Node | undefined,
  via?: string,
): void {
  if (!container) return;
  for (const call of descendantsOfKind(container, SyntaxKind.CallExpression)) {
    if (via !== 'withProviders' && isInsideWhenPredicate(call, container))
      continue;
    const helper = via
      ? findProvidedService(builder, call)
      : findServiceForCall(builder, call);
    if (!helper) continue;
    addEdge(builder, ownerId, helper.node.id, 'provides', 'type', {
      helper: call.getExpression().getText(),
      ...(via ? { via } : {}),
    });
  }
}

function collectServiceBindings(
  component: ComponentInfo,
  serviceCall: CallExpression,
  service: ServiceInfo,
): void {
  const yieldExpression = serviceCall.getFirstAncestorByKind(
    SyntaxKind.YieldExpression,
  );
  const declaration = yieldExpression?.getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  if (declaration) {
    for (const name of getBindingNames(declaration.getNameNode()))
      component.bindings.set(name, service);
  }
  const property = yieldExpression?.getFirstAncestorByKind(
    SyntaxKind.PropertyAssignment,
  );
  if (property) component.bindings.set(property.getName(), service);
}

function collectServiceBindingsFromReturns(
  component: ComponentInfo,
  part: Node,
  builder: GraphBuilder,
): void {
  for (const yieldExpression of descendantsOfKind(
    part,
    SyntaxKind.YieldExpression,
  )) {
    const expression = yieldExpression.getExpression();
    const call = expression?.asKind(SyntaxKind.CallExpression);
    if (!call) continue;
    if (nearestPrimitiveFactory(call)) continue;
    const service = findServiceForCall(builder, call);
    if (service) collectServiceBindings(component, call, service);
  }
}

function collectServicePropertyUses(
  builder: GraphBuilder,
  component: ComponentInfo,
): void {
  // One function: what it reads, it reads from the template.
  const template = component.call.getArguments()[1];
  const parts = [[template, 'template']] as const;
  for (const [part, usage] of parts) {
    if (!part) continue;
    for (const access of descendantsOfKind(
      part,
      SyntaxKind.PropertyAccessExpression,
    )) {
      const chain = propertyAccessChain(access);
      if (!chain) continue;
      const service = component.bindings.get(chain[0]);
      if (!service || chain.length < 2) continue;
      let parentId = service.node.id;
      let currentType = service.outputType;
      for (const [index, propertyName] of chain.slice(1).entries()) {
        if (index > 0 && NON_DEPENDENCY_PROPERTY_NAMES.has(propertyName)) break;
        if (index > 0 && currentType?.isArray()) break;
        const property = currentType?.getProperty(propertyName);
        const propertyType = property?.getTypeAtLocation(access);
        const propertyPath = chain
          .slice(1, chain.indexOf(propertyName) + 1)
          .join('.');
        const propertyId = `property:${service.node.id}:${propertyPath}`;
        const propertyNode = addNode(builder, {
          id: propertyId,
          kind: 'property',
          label: `${service.node.label}.${propertyPath}`,
          filePath: component.node.filePath,
          line: access.getStartLineNumber(),
          details: {
            type: propertyType?.getText(access),
            declaredOnServiceType: Boolean(property),
            usedIn: usage,
          },
        });
        mergeUsageDetail(propertyNode, 'usedIn', usage);
        addEdge(builder, parentId, propertyNode.id, 'contains', 'type', {
          property: propertyName,
        });
        addEdge(
          builder,
          component.node.id,
          propertyNode.id,
          'uses-property',
          'type',
          {
            property: propertyName,
            usage,
          },
        );
        parentId = propertyNode.id;
        currentType = propertyType;
      }
    }
  }
}

function addSourceInteractions(
  builder: GraphBuilder,
  ownerId: string,
  node: Node,
  usage?: 'setup' | 'template',
): void {
  for (const source of builder.sources) {
    for (const name of source.variableNames) {
      for (const access of descendantsOfKind(
        node,
        SyntaxKind.PropertyAccessExpression,
      )) {
        const text = access.getText();
        const directSourceAccess = text.startsWith(`${name}.`);
        const exposedMachineSourceAccess = isExposedMachineSourceAccess(
          source,
          access,
          name,
        );
        if (!directSourceAccess && !exposedMachineSourceAccess) continue;
        const owner = ownerNodeForAst(builder, access, ownerId);
        const groupMember =
          directSourceAccess && source.members?.has(text.slice(name.length + 1))
            ? text.slice(name.length + 1)
            : undefined;
        if (
          groupMember !== undefined ||
          text.endsWith('.emit') ||
          text.endsWith('.set')
        ) {
          const templateRole =
            usage === 'template' ? templateRoleOf(access) : undefined;
          const templateHandlerId =
            usage === 'template' ? templateHandlerIdOf(access) : undefined;
          const templateEventHandlerId =
            usage === 'template'
              ? templateEventHandlerIdOf(builder, access)
              : undefined;
          addEdge(builder, owner.id, source.node.id, 'writes', 'ast', {
            operation:
              groupMember === undefined ? text.split('.').pop() : 'emit',
            ...(groupMember === undefined ? {} : { members: [groupMember] }),
            callSite: {
              filePath: access.getSourceFile().getFilePath(),
              line: access.getStartLineNumber(),
            },
            ...(usage ? { usage } : {}),
            ...(templateRole ? { templateRole } : {}),
            ...(templateHandlerId ? { templateHandlerId } : {}),
            ...(templateEventHandlerId ? { templateEventHandlerId } : {}),
            ...(exposedMachineSourceAccess
              ? { exposedThrough: 'state-machine' }
              : {}),
          });
        } else if (
          text.endsWith('.subscribe') ||
          text.endsWith('.asReadonly')
        ) {
          addEdge(builder, owner.id, source.node.id, 'subscribes', 'ast');
        } else {
          addEdge(builder, owner.id, source.node.id, 'reads', 'ast');
        }
      }
      for (const call of descendantsOfKind(node, SyntaxKind.CallExpression)) {
        const expression = call.getExpression().getText();
        if (expression !== 'on$') continue;
        if (call.getArguments()[0]?.getText() === name) {
          const primitive = nearestPrimitiveFactory(call);
          addEdge(
            builder,
            source.node.id,
            primitive ? primitiveNodeId(primitive) : ownerId,
            primitive ? 'triggers' : 'subscribes',
            'ast',
          );
        }
      }
    }
  }
}

/**
 * A state-machine insertion can expose a source under an alias such as
 * `machine.change$`. The source declaration is still the one nested in the
 * machine context factory, so connect that exposed access back to the source
 * node instead of leaving the graph at an anonymous machine property.
 */
function isExposedMachineSourceAccess(
  source: SourceInfo,
  access: PropertyAccessExpression,
  sourceName: string,
): boolean {
  const chain = propertyAccessChain(access);
  if (!chain || chain.length < 3 || !chain.includes(sourceName)) return false;
  const machineCall = nearestPrimitiveFactory(source.call);
  if (
    !machineCall ||
    primitiveFactoryName(machineCall) !== 'craftStateMachine'
  ) {
    return false;
  }
  const machineDeclaration = machineCall.getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  const machineNames = new Set<string>();
  if (machineDeclaration) {
    addBindingNames(machineDeclaration.getNameNode(), machineNames);
  }
  if (!machineNames.has(chain[0] ?? '')) return false;
  const sourceIndex = chain.indexOf(sourceName);
  return sourceIndex > 0 && chain[sourceIndex + 1] === 'emit';
}

function primitiveNodeId(call: CallExpression): string {
  return stablePrimitiveId(nearestPrimitiveFactory(call) ?? call);
}

function ownerNodeForCall(
  builder: GraphBuilder,
  call: CallExpression,
  aggregateOwnerId: string,
): DependencyGraphNode {
  return ownerNodeForAst(builder, call, aggregateOwnerId);
}

function ownerNodeForAst(
  builder: GraphBuilder,
  node: Node,
  aggregateOwnerId: string,
): DependencyGraphNode {
  const ownerPrimitive = nearestPrimitiveFactory(node);
  const ownerPrimitiveName =
    ownerPrimitive && primitiveFactoryName(ownerPrimitive);
  return ownerPrimitive && ownerPrimitiveName
    ? addPrimitiveNode(
        builder,
        ownerPrimitive,
        ownerPrimitiveName,
        aggregateOwnerId,
      )
    : (builder.nodes.get(aggregateOwnerId) ?? {
        id: aggregateOwnerId,
        kind: 'service',
        label: aggregateOwnerId,
      });
}

function addOwnedPrimitive(
  builder: GraphBuilder,
  call: CallExpression,
  aggregateOwnerId: string,
  details?: Record<string, unknown>,
): DependencyGraphNode | undefined {
  const primitive = primitiveFactoryName(call);
  if (!primitive) return undefined;
  const primitiveNode = addPrimitiveNode(
    builder,
    call,
    primitive,
    aggregateOwnerId,
  );
  const enclosing = nearestPrimitiveFactory(call);
  const enclosingName = enclosing && primitiveFactoryName(enclosing);
  const parentId =
    enclosing && enclosingName
      ? addPrimitiveNode(builder, enclosing, enclosingName, aggregateOwnerId).id
      : aggregateOwnerId;
  if (parentId !== aggregateOwnerId) {
    let members = primitiveMembers.get(builder);
    if (!members) primitiveMembers.set(builder, (members = new Set()));
    members.add(primitiveNode.id);
  }
  addEdge(builder, parentId, primitiveNode.id, 'contains', 'ast', details);
  return primitiveNode;
}

function collectReactiveBindings(
  builder: GraphBuilder,
  scope: Node,
  ownerId: string,
  component?: ComponentInfo,
): Map<string, ReactiveBinding> {
  const bindings = new Map<string, ReactiveBinding>();

  for (const call of descendantsOfKind(scope, SyntaxKind.CallExpression)) {
    if (!isPrimitiveFactory(call)) continue;
    const primitive = primitiveFactoryName(call);
    if (!primitive) continue;
    const primitiveNode = addPrimitiveNode(builder, call, primitive, ownerId);

    const declaration = initializerDeclaration(call);
    const declarationName = declaration?.getNameNode();
    if (declarationName && Node.isIdentifier(declarationName)) {
      bindings.set(declarationName.getText(), {
        primitiveId: primitiveNode.id,
        bindingKey: symbolKey(declarationName.getSymbol()),
      });
    }

    const property = initializerProperty(call);
    if (property) {
      bindings.set(property.getName(), { primitiveId: primitiveNode.id });
    }
  }

  if (component) {
    for (const [name, service] of component.bindings) {
      const primitive = findPrimitiveByName(builder, service.node.id, name);
      if (primitive) {
        bindings.set(name, { primitiveId: primitive.id, service });
        continue;
      }
      const isKnownMember =
        service.outputPropertyNames.size === 0 ||
        service.outputPropertyNames.has(name);
      if (!isKnownMember) {
        bindings.set(name, { primitiveId: service.node.id, service });
        continue;
      }
      bindings.set(name, {
        primitiveId: `property:${service.node.id}:${name}`,
        service,
      });
      addNode(builder, {
        id: `property:${service.node.id}:${name}`,
        kind: 'property',
        label: `${service.node.label}.${name}`,
        filePath: service.node.filePath,
        line: service.node.line,
        details: { member: name },
      });
      addEdge(
        builder,
        service.node.id,
        `property:${service.node.id}:${name}`,
        'contains',
        'type',
        {
          property: name,
        },
      );
    }
  }

  return bindings;
}

function analyzeReactiveDependencies(
  builder: GraphBuilder,
  scope: Node,
  bindings: Map<string, ReactiveBinding>,
  aggregateOwnerId: string,
  component?: ComponentInfo,
): void {
  for (const call of descendantsOfKind(scope, SyntaxKind.CallExpression)) {
    if (isResourcePrimitive(call)) {
      const host = addOwnedPrimitive(builder, call, aggregateOwnerId);
      const params = resourceParamsInitializer(call);
      if (host && params) {
        addReactiveDependencyEdges(
          builder,
          host,
          collectResourceParamExpressions(params),
          bindings,
          component,
          aggregateOwnerId,
          'params',
        );
      }
      const method = resourceMethodInitializer(call);
      if (host && method) {
        addReactiveDependencyEdges(
          builder,
          host,
          collectResourceParamExpressions(method),
          bindings,
          component,
          aggregateOwnerId,
          'method',
        );
      }
    }
    if (!isTrackedReactiveHost(call)) continue;
    const host = addOwnedPrimitive(builder, call, aggregateOwnerId);
    if (!host) continue;
    const body = reactiveHostBody(call);
    if (!body) continue;
    addReactiveDependencyEdges(
      builder,
      host,
      collectReactiveExpressions(body),
      bindings,
      component,
      aggregateOwnerId,
    );
  }
}

function addReactiveDependencyEdges(
  builder: GraphBuilder,
  host: DependencyGraphNode,
  expressions: readonly Node[],
  bindings: Map<string, ReactiveBinding>,
  component: ComponentInfo | undefined,
  aggregateOwnerId: string,
  resourceRole?: 'params' | 'method',
): void {
  for (const expression of expressions) {
    const target = resolveReactiveTarget(
      builder,
      expression,
      bindings,
      component,
      aggregateOwnerId,
    );
    if (!target || target.id === host.id) continue;
    addEdge(builder, host.id, target.id, target.kind, 'ast', {
      ...(resourceRole ? { resourceRole } : {}),
      ...target.details,
      ...(target.kind === 'calls'
        ? {
            callSite: {
              filePath: expression.getSourceFile().getFilePath(),
              line: expression.getStartLineNumber(),
              offset: expression.getStart(),
            },
          }
        : {}),
    });
  }
}

function isResourcePrimitive(call: CallExpression): boolean {
  const primitive = primitiveFactoryName(call);
  return (
    primitive === 'query' ||
    primitive === 'mutation' ||
    primitive === 'asyncProcess'
  );
}

function resourceMethodInitializer(call: CallExpression): Node | undefined {
  const config = call
    .getArguments()[1]
    ?.asKind(SyntaxKind.ObjectLiteralExpression);
  const property = config?.getProperty('method');
  return property?.isKind(SyntaxKind.PropertyAssignment)
    ? property.getInitializer()
    : property?.isKind(SyntaxKind.ShorthandPropertyAssignment)
      ? property.getNameNode()
      : undefined;
}

function resourceParamsInitializer(call: CallExpression): Node | undefined {
  for (const argument of call.getArguments()) {
    const object = argument.asKind(SyntaxKind.ObjectLiteralExpression);
    const property = object?.getProperty('params');
    const initializer = property?.isKind(SyntaxKind.PropertyAssignment)
      ? property.getInitializer()
      : property?.isKind(SyntaxKind.ShorthandPropertyAssignment)
        ? property.getNameNode()
        : undefined;
    if (initializer) return initializer;
  }
  return undefined;
}

function collectResourceParamExpressions(initializer: Node): Node[] {
  const expressions = collectReactiveExpressions(initializer);
  const root = unwrapExpression(initializer);
  if (
    root &&
    (Node.isIdentifier(root) ||
      Node.isPropertyAccessExpression(root) ||
      Node.isCallExpression(root))
  ) {
    expressions.unshift(root);
  }

  const pending = [...expressions];
  const visited = new Set<Node>();
  while (pending.length > 0) {
    const expression = pending.shift();
    if (!expression) continue;
    const declaration = localFunctionDeclaration(expression);
    if (!declaration || visited.has(declaration)) continue;
    visited.add(declaration);
    const body = functionDeclarationBody(declaration);
    for (const nested of collectReactiveExpressions(body)) {
      if (expressions.includes(nested)) continue;
      expressions.push(nested);
      pending.push(nested);
    }
  }
  return expressions;
}

function localFunctionDeclaration(
  expression: Node,
): VariableDeclaration | FunctionDeclaration | undefined {
  const root = unwrapExpression(expression);
  const identifier = Node.isIdentifier(root)
    ? root
    : Node.isCallExpression(root) && Node.isIdentifier(root.getExpression())
      ? root.getExpression()
      : undefined;
  if (!identifier) return undefined;

  const symbol = identifier.getSymbol();
  for (const declaration of symbol?.getDeclarations() ?? []) {
    if (Node.isFunctionDeclaration(declaration)) return declaration;
    if (!Node.isVariableDeclaration(declaration)) continue;
    const initializer = declaration.getInitializer();
    if (
      initializer &&
      (Node.isArrowFunction(initializer) ||
        Node.isFunctionExpression(initializer))
    ) {
      return declaration;
    }
  }
  return undefined;
}

function functionDeclarationBody(
  declaration: VariableDeclaration | FunctionDeclaration,
): Node {
  if (Node.isFunctionDeclaration(declaration)) {
    return declaration.getBody() ?? declaration;
  }
  const initializer = declaration.getInitializer();
  return Node.isArrowFunction(initializer) ||
    Node.isFunctionExpression(initializer)
    ? initializer.getBody()
    : declaration;
}

function analyzeTemplateDependencies(
  builder: GraphBuilder,
  component: ComponentInfo,
  template: Node,
  bindings: Map<string, ReactiveBinding>,
): void {
  const methodAliases = collectPrimitiveMethodAliases(
    builder,
    component,
    template,
    bindings,
  );
  const parameterNames = templateParameterNames(template);
  for (const expression of collectReactiveExpressions(template)) {
    if (
      Node.isIdentifier(expression) &&
      parameterNames.has(expression.getText()) &&
      isBindingName(expression)
    ) {
      continue;
    }
    // Naming a method — `const go = counter.increment;` — is not a call site.
    // Only what the template binds to `go` counts.
    if (isMethodAliasDeclaration(expression, methodAliases)) continue;
    if (Node.isIdentifier(expression)) {
      const alias = methodAliases.get(symbolKey(expression.getSymbol()));
      if (alias) {
        const templateRole = templateRoleOf(expression);
        const templateHandlerId = templateHandlerIdOf(expression);
        const templateEventHandlerId = templateEventHandlerIdOf(
          builder,
          expression,
        );
        const templateContexts = templateContextsOf(expression);
        addEdge(builder, component.node.id, alias.propertyId, 'calls', 'ast', {
          path: alias.method,
          usage: 'template',
          ...(templateRole ? { templateRole } : {}),
          ...(templateHandlerId ? { templateHandlerId } : {}),
          ...(templateEventHandlerId ? { templateEventHandlerId } : {}),
          ...(templateContexts ? { templateContexts } : {}),
          callSite: {
            filePath: expression.getSourceFile().getFilePath(),
            line: expression.getStartLineNumber(),
            offset: expression.getStart(),
          },
        });
        continue;
      }
    }
    const target = resolveReactiveTarget(
      builder,
      expression,
      bindings,
      component,
      component.node.id,
    );
    if (!target) continue;
    const kind = target.kind === 'calls' ? 'calls' : 'uses-property';
    const templateRole = templateRoleOf(expression);
    const templateHandlerId = templateHandlerIdOf(expression);
    const templateEventHandlerId = templateEventHandlerIdOf(
      builder,
      expression,
    );
    const templateContexts = templateContextsOf(expression);
    addEdge(builder, component.node.id, target.id, kind, 'ast', {
      ...target.details,
      usage: 'template',
      ...(templateRole ? { templateRole } : {}),
      ...(templateHandlerId ? { templateHandlerId } : {}),
      ...(templateEventHandlerId ? { templateEventHandlerId } : {}),
      ...(templateContexts ? { templateContexts } : {}),
      ...(kind === 'calls'
        ? {
            callSite: {
              filePath: expression.getSourceFile().getFilePath(),
              line: expression.getStartLineNumber(),
              offset: expression.getStart(),
            },
          }
        : {}),
    });
  }
}

function containsCallNamed(node: Node, name: string): boolean {
  return descendantsOfKind(node, SyntaxKind.CallExpression).some(
    (call) => call.getExpression().getText() === name,
  );
}

function templateRoleOf(
  node: Node,
): 'input-value' | 'button-action' | undefined {
  let current: Node | undefined = node;
  while (current) {
    if (Node.isPropertyAssignment(current)) {
      const propertyName = current.getNameNode().getText().replace(/["']/g, '');
      const options = current.getParentIfKind(
        SyntaxKind.ObjectLiteralExpression,
      );
      const owner = options?.getParentIfKind(SyntaxKind.CallExpression);

      if (
        propertyName === 'value' &&
        owner &&
        ['input', 'textarea'].includes(owner.getExpression().getText())
      ) {
        // A statically read-only or disabled element displays a value; the
        // user cannot type into it, so it is not a form input.
        return options && isStaticallyNonEditable(options)
          ? undefined
          : 'input-value';
      }

      if (
        (propertyName === 'click' || propertyName === 'onClick') &&
        owner?.getExpression().getText() === 'button'
      ) {
        return 'button-action';
      }
    }
    current = current.getParent();
  }
  return undefined;
}

function isStaticallyNonEditable(options: ObjectLiteralExpression): boolean {
  return ['readOnly', 'readonly', 'disabled'].some((name) => {
    const property = options.getProperty(name);
    return (
      Node.isPropertyAssignment(property) &&
      property.getInitializer()?.getKind() === SyntaxKind.TrueKeyword
    );
  });
}

function templateHandlerIdOf(node: Node): string | undefined {
  let current: Node | undefined = node;
  while (current) {
    if (Node.isPropertyAssignment(current)) {
      const propertyName = current.getNameNode().getText().replace(/['"]/g, '');
      const options = current.getParentIfKind(
        SyntaxKind.ObjectLiteralExpression,
      );
      const owner = options?.getParentIfKind(SyntaxKind.CallExpression);
      if (
        (propertyName === 'click' || propertyName === 'onClick') &&
        owner?.getExpression().getText() === 'button'
      ) {
        return `${current.getSourceFile().getFilePath()}:${current.getStart()}`;
      }
    }
    current = current.getParent();
  }
  return undefined;
}

const TEMPLATE_EVENT_HANDLER_NAMES = new Set([
  'click',
  'onClick',
  'input',
  'onInput',
  'change',
  'onChange',
  'submit',
  'onSubmit',
  'keydown',
  'onKeyDown',
  'keyup',
  'onKeyUp',
  'focus',
  'onFocus',
  'blur',
  'onBlur',
  'pointerdown',
  'onPointerDown',
  'pointerup',
  'onPointerUp',
  'mousedown',
  'onMouseDown',
  'mouseup',
  'onMouseUp',
]);

/**
 * The semantic callbacks of the `drag` and `swipe` directives from
 * `@craft-ts/core`. Each runs behind a replay trigger for one user gesture, so
 * it owns the events it emits like a `click` does. `onDragStart` and
 * `onDragPreview` are presentation hooks and own nothing.
 */
const GESTURE_EVENT_HANDLER_NAMES: ReadonlyMap<
  string,
  ReadonlySet<string>
> = new Map([
  ['drag', new Set(['onDrop', 'onDragCancel'])],
  ['swipe', new Set(['onSwipe'])],
]);

function isGestureEventHandler(
  owner: CallExpression,
  propertyName: string,
): boolean {
  const callee = owner.getExpression();
  return (
    Node.isIdentifier(callee) &&
    (GESTURE_EVENT_HANDLER_NAMES.get(callee.getText())?.has(propertyName) ??
      false)
  );
}

function isComponentOutputBinding(
  builder: GraphBuilder,
  owner: CallExpression,
  propertyName: string,
  location: Node,
): boolean {
  const component = findComponentForCall(builder, owner);
  if (!component) return false;
  const template = component.call.getArguments().at(-1);
  const inputParameter =
    template && isFunctionNode(template)
      ? template.getParameters()[0]
      : undefined;
  const property = inputParameter?.getType().getProperty(propertyName);
  return (
    property
      ?.getTypeAtLocation(location)
      .getProperties()
      .some((symbol) => symbol.getName().startsWith('__@OUTPUT_BRAND@')) ??
    false
  );
}

function templateEventHandlerIdOf(
  builder: GraphBuilder,
  node: Node,
): string | undefined {
  let current: Node | undefined = node;
  while (current) {
    if (
      Node.isPropertyAssignment(current) ||
      Node.isShorthandPropertyAssignment(current) ||
      Node.isMethodDeclaration(current)
    ) {
      const propertyName = current.getNameNode().getText().replace(/["']/g, '');
      const options = current.getParentIfKind(
        SyntaxKind.ObjectLiteralExpression,
      );
      const owner = options?.getParentIfKind(SyntaxKind.CallExpression);
      if (
        owner &&
        options &&
        (TEMPLATE_EVENT_HANDLER_NAMES.has(propertyName) ||
          isGestureEventHandler(owner, propertyName) ||
          isComponentOutputBinding(builder, owner, propertyName, current))
      ) {
        return `${current.getSourceFile().getFilePath()}:${current.getStart()}`;
      }
    }
    current = current.getParent();
  }
  return undefined;
}

function templateContextsOf(node: Node):
  | readonly {
      role: string;
      handlerId?: string;
      filePath: string;
      offset: number;
    }[]
  | undefined {
  const role = templateRoleOf(node);
  if (!role) return undefined;
  const handlerId = templateHandlerIdOf(node);
  return [
    {
      role,
      ...(handlerId ? { handlerId } : {}),
      filePath: node.getSourceFile().getFilePath(),
      offset: node.getStart(),
    },
  ];
}

type PrimitiveMethodAlias = {
  propertyId: string;
  method: string;
};

/**
 * Follows unchanged exposed-method references from component setup into the
 * template. A wrapper such as `() => counter.increment()` is intentionally not
 * equivalent: it is a new call site with its own behavior.
 */
function isMethodAliasDeclaration(
  expression: Node,
  methodAliases: Map<string | undefined, PrimitiveMethodAlias>,
): boolean {
  const declaration = expression.getParent();
  if (
    !declaration ||
    !Node.isVariableDeclaration(declaration) ||
    declaration.getInitializer() !== expression
  ) {
    return false;
  }
  const name = declaration.getNameNode();
  return (
    Node.isIdentifier(name) && methodAliases.has(symbolKey(name.getSymbol()))
  );
}

export function collectPrimitiveMethodAliases(
  builder: GraphBuilder,
  component: ComponentInfo,
  template: Node,
  bindings: Map<string, ReactiveBinding>,
): Map<string | undefined, PrimitiveMethodAlias> {
  const aliases = new Map<string | undefined, PrimitiveMethodAlias>();
  const aliasesByName = new Map<string, PrimitiveMethodAlias>();
  const contextProperties = new Map<string, PrimitiveMethodAlias>();
  const setup = component.call.getArguments()[1];
  if (!setup || !isFunctionNode(setup) || !isFunctionNode(template)) {
    return aliases;
  }

  const targetOf = (
    node: Node | undefined,
  ): PrimitiveMethodAlias | undefined => {
    const unwrapped = unwrapExpression(node);
    if (!unwrapped) return undefined;
    if (Node.isIdentifier(unwrapped)) {
      return (
        aliases.get(symbolKey(unwrapped.getSymbol())) ??
        aliasesByName.get(unwrapped.getText())
      );
    }
    if (!Node.isPropertyAccessExpression(unwrapped)) return undefined;
    const target = resolveReactiveTarget(
      builder,
      unwrapped,
      bindings,
      component,
      component.node.id,
    );
    if (target?.kind !== 'calls') return undefined;
    const property = builder.nodes.get(target.id);
    // `counter.increment`, where the insertion yields
    // `craftMethod('increment', …)`: the member resolves to that craftMethod.
    if (
      property?.kind === 'primitive' &&
      property.details?.['primitive'] === 'craftMethod' &&
      typeof property.details?.['name'] === 'string'
    ) {
      return { propertyId: target.id, method: property.details['name'] };
    }
    const method = property?.details?.['member'];
    return property?.kind === 'property' &&
      property.details?.['exposedMethod'] === true &&
      typeof method === 'string'
      ? { propertyId: target.id, method }
      : undefined;
  };

  let changed = true;
  while (changed) {
    changed = false;

    for (const scope of [setup, template]) {
      for (const declaration of descendantsOfKind(
        scope,
        SyntaxKind.VariableDeclaration,
      )) {
        const name = declaration.getNameNode();
        if (!Node.isIdentifier(name)) continue;
        const target = targetOf(declaration.getInitializer());
        const key = symbolKey(name.getSymbol());
        if (
          target &&
          key &&
          !samePrimitiveMethodAlias(aliases.get(key), target)
        ) {
          aliases.set(key, target);
          aliasesByName.set(name.getText(), target);
          changed = true;
        }
      }
    }

    const returned = returnedObject(setup);
    for (const property of returned?.getProperties() ?? []) {
      const name = Node.isPropertyAssignment(property)
        ? property.getNameNode().getText()
        : Node.isShorthandPropertyAssignment(property)
          ? property.getName()
          : undefined;
      const target = Node.isPropertyAssignment(property)
        ? targetOf(property.getInitializer())
        : Node.isShorthandPropertyAssignment(property)
          ? targetOf(property.getNameNode())
          : undefined;
      if (
        !target ||
        !name ||
        samePrimitiveMethodAlias(contextProperties.get(name), target)
      ) {
        continue;
      }
      contextProperties.set(name, target);
      changed = true;
    }

    const parameter = template.getParameters()[0]?.getNameNode();
    if (!parameter || !Node.isObjectBindingPattern(parameter)) continue;
    for (const property of parameter.getElements()) {
      if (!Node.isBindingElement(property)) continue;
      const propertyName =
        property.getPropertyNameNode()?.getText() ??
        property.getNameNode().getText();
      const target = contextProperties.get(propertyName);
      const name = property.getNameNode();
      if (!target || !Node.isIdentifier(name)) continue;
      const key = symbolKey(name.getSymbol());
      if (key && !samePrimitiveMethodAlias(aliases.get(key), target)) {
        aliases.set(key, target);
        aliasesByName.set(name.getText(), target);
        changed = true;
      }
    }
  }

  return aliases;
}

function samePrimitiveMethodAlias(
  left: PrimitiveMethodAlias | undefined,
  right: PrimitiveMethodAlias,
): boolean {
  return left?.propertyId === right.propertyId && left.method === right.method;
}

function isFunctionNode(
  node: Node,
): node is
  | import('./graph-ast.js').ArrowFunction
  | import('./graph-ast.js').FunctionExpression {
  return Node.isArrowFunction(node) || Node.isFunctionExpression(node);
}

export function collectReactiveExpressions(scope: Node): Node[] {
  const expressions: Node[] = [];
  const seen = new Set<Node>();
  const add = (node: Node | undefined): void => {
    if (!node || seen.has(node)) return;
    seen.add(node);
    expressions.push(node);
  };

  for (const yieldExpression of descendantsOfKind(
    scope,
    SyntaxKind.YieldExpression,
  )) {
    add(unwrapExpression(yieldExpression.getExpression()));
  }
  for (const call of descendantsOfKind(scope, SyntaxKind.CallExpression)) {
    if (
      isPrimitiveFactory(call) ||
      findCraftHttpClientUsage(call) ||
      findCraftTemporalUsage(call)
    ) {
      continue;
    }
    add(call);
  }
  for (const access of descendantsOfKind(
    scope,
    SyntaxKind.PropertyAccessExpression,
  )) {
    if (access.getParent()?.isKind(SyntaxKind.CallExpression)) continue;
    add(access);
  }
  for (const identifier of descendantsOfKind(scope, SyntaxKind.Identifier)) {
    if (isBindingName(identifier)) continue;
    const parent = identifier.getParent();
    if (parent?.isKind(SyntaxKind.PropertyAssignment)) {
      const property = parent.asKind(SyntaxKind.PropertyAssignment);
      if (property?.getNameNode() === identifier) continue;
    }
    if (parent?.isKind(SyntaxKind.PropertyAccessExpression)) continue;
    if (parent?.isKind(SyntaxKind.CallExpression)) continue;
    add(identifier);
  }
  return expressions;
}

export function resolveReactiveTarget(
  builder: GraphBuilder,
  expression: Node | undefined,
  bindings: Map<string, ReactiveBinding>,
  component: ComponentInfo | undefined,
  aggregateOwnerId: string,
):
  | {
      id: string;
      kind: 'depends-on' | 'calls';
      details?: Record<string, unknown>;
    }
  | undefined {
  const unwrapped = unwrapExpression(expression);
  if (!unwrapped) return undefined;

  if (Node.isCallExpression(unwrapped)) {
    const callee = unwrapped.getExpression();
    const wrapperName = Node.isIdentifier(callee)
      ? callee.getText()
      : undefined;
    if (wrapperName && REACTIVE_WRAPPER_NAMES.has(wrapperName)) {
      return resolveReactiveTarget(
        builder,
        unwrapped.getArguments()[0],
        bindings,
        component,
        aggregateOwnerId,
      );
    }
    const chain = Node.isIdentifier(callee)
      ? [callee.getText()]
      : Node.isPropertyAccessExpression(callee)
        ? reactiveAccessChain(builder, callee)
        : undefined;
    const target = chain
      ? resolveReactiveChain(
          builder,
          chain,
          unwrapped,
          bindings,
          component,
          aggregateOwnerId,
        )
      : undefined;
    return target ?? resolvePrimitiveSymbolTarget(builder, unwrapped);
  }

  if (Node.isIdentifier(unwrapped)) {
    return (
      resolveReactiveChain(
        builder,
        [unwrapped.getText()],
        unwrapped,
        bindings,
        component,
        aggregateOwnerId,
      ) ?? resolvePrimitiveSymbolTarget(builder, unwrapped)
    );
  }

  if (Node.isPropertyAccessExpression(unwrapped)) {
    const chain = reactiveAccessChain(builder, unwrapped);
    const target = chain
      ? resolveReactiveChain(
          builder,
          chain,
          unwrapped,
          bindings,
          component,
          aggregateOwnerId,
        )
      : undefined;
    return target ?? resolvePrimitiveSymbolTarget(builder, unwrapped);
  }

  return undefined;
}

/**
 * Resolve a service shortcut such as `(yield* ProjectsPageView()).formName()`
 * from its TypeScript symbol when there is no local service alias to follow.
 */
function resolvePrimitiveSymbolTarget(
  builder: GraphBuilder,
  expression: Node,
):
  | {
      id: string;
      kind: 'depends-on' | 'calls';
      details?: Record<string, unknown>;
    }
  | undefined {
  const candidates: Node[] = [];
  if (Node.isCallExpression(expression)) {
    const callee = expression.getExpression();
    if (Node.isPropertyAccessExpression(callee)) {
      candidates.push(
        callee,
        ...descendantsOfKind(callee, SyntaxKind.PropertyAccessExpression),
      );
    } else {
      candidates.push(callee);
    }
  } else if (Node.isPropertyAccessExpression(expression)) {
    candidates.push(
      expression,
      ...descendantsOfKind(expression, SyntaxKind.PropertyAccessExpression),
    );
  } else {
    candidates.push(expression);
  }

  for (const candidate of candidates) {
    const symbol = candidate.getSymbol();
    const name = symbol?.getName();
    if (!symbol || !name) continue;
    const files = new Set<string>(
      symbol
        .getDeclarations()
        .map((declaration) => declaration.getSourceFile().getFilePath()),
    );
    // The name only narrows the search: the symbol must designate the
    // primitive, so that `(yield* draft()).text` (a field of a state's value)
    // is not taken for a read of `craftComputed('text')`.
    const matches = [...builder.nodes.values()].filter(
      (node) =>
        node.kind === 'primitive' &&
        files.has(node.filePath ?? '') &&
        (node.details?.['usage'] === name || node.details?.['name'] === name) &&
        symbolDesignatesPrimitive(builder, symbol, node, candidate),
    );
    if (matches.length !== 1) continue;
    return {
      id: matches[0].id,
      kind:
        Node.isCallExpression(expression) &&
        !(
          Node.isIdentifier(expression.getExpression()) &&
          ['state', 'craftComputed'].includes(
            String(matches[0].details?.['primitive']),
          )
        )
          ? 'calls'
          : 'depends-on',
      details: { path: name, symbolResolved: true },
    };
  }
  return undefined;
}

/**
 * Whether `symbol`, the symbol a read resolves to, designates `primitive`: the
 * variable or property that holds its factory call, or a member read on an
 * instance of the service that owns it. A field of a plain value, a parameter
 * or a local that only shares the primitive's name does not.
 */
function symbolDesignatesPrimitive(
  builder: GraphBuilder,
  symbol: import('./graph-ast.js').Symbol,
  primitive: DependencyGraphNode,
  candidate: Node | undefined,
  seen: Set<Node> = new Set(),
): boolean {
  const resolved = symbol.getAliasedSymbol() ?? symbol;
  for (const declaration of resolved.getDeclarations()) {
    if (seen.has(declaration)) continue;
    seen.add(declaration);
    if (
      Node.isVariableDeclaration(declaration) ||
      Node.isPropertyAssignment(declaration)
    ) {
      if (
        expressionDesignatesPrimitive(
          builder,
          declaration.getInitializer(),
          primitive,
          seen,
        )
      ) {
        return true;
      }
      continue;
    }
    if (Node.isShorthandPropertyAssignment(declaration)) {
      const value = declaration.getValueSymbol();
      if (
        value &&
        symbolDesignatesPrimitive(builder, value, primitive, undefined, seen)
      ) {
        return true;
      }
      continue;
    }
    if (
      Node.isBindingElement(declaration) &&
      bindingDesignatesPrimitive(builder, declaration, primitive, seen)
    ) {
      return true;
    }
  }
  // A member of a service's output type: `(yield* Search()).text`.
  return (
    candidate !== undefined &&
    Node.isPropertyAccessExpression(candidate) &&
    serviceMemberDesignatesPrimitive(
      builder,
      candidate.getExpression(),
      candidate.getName(),
      primitive,
    )
  );
}

/**
 * A destructured name designates the primitive when it is the insertion
 * context's own reader (`function* ({ state: showcase })` in
 * `state('showcase', …)`), a member of the service instance it is taken from
 * (`const { text } = yield* Search()`), or a property whose declaration does.
 */
function bindingDesignatesPrimitive(
  builder: GraphBuilder,
  element: import('./graph-ast.js').BindingElement,
  primitive: DependencyGraphNode,
  seen: Set<Node>,
): boolean {
  const pattern = element.getParent();
  if (!Node.isObjectBindingPattern(pattern)) return false;
  const property =
    element.getPropertyNameNode()?.getText() ?? element.getName();
  const owner = pattern.getParent();
  if (
    Node.isParameterDeclaration(owner) &&
    INSERTION_CONTEXT_NAMES.has(property)
  ) {
    const host = insertionContextHost(owner);
    if (host) return isPrimitiveCall(builder, primitive, host);
  }
  if (
    Node.isVariableDeclaration(owner) &&
    serviceMemberDesignatesPrimitive(
      builder,
      owner.getInitializer(),
      property,
      primitive,
    )
  ) {
    return true;
  }
  const member = pattern.getType().getProperty(property);
  return (
    member !== undefined &&
    symbolDesignatesPrimitive(builder, member, primitive, undefined, seen)
  );
}

/**
 * The primitive factory whose insertion callback declares `parameter`, as
 * `enclosingPrimitiveNode` finds it; undefined inside a computed, method or
 * effect body, whose parameters are not an insertion context.
 */
function insertionContextHost(parameter: Node): CallExpression | undefined {
  let current: Node | undefined = parameter.getParent();
  while (current) {
    if (Node.isCallExpression(current) && isPrimitiveFactory(current)) {
      const primitive = primitiveFactoryName(current);
      if (
        primitive === 'craftComputed' ||
        primitive === 'craftMethod' ||
        primitive === 'craftEffect'
      ) {
        return undefined;
      }
      return current;
    }
    current = current.getParent();
  }
  return undefined;
}

/** `(yield* Search()).text`: `text` is a primitive the service owns. */
function serviceMemberDesignatesPrimitive(
  builder: GraphBuilder,
  receiver: Node | undefined,
  member: string,
  primitive: DependencyGraphNode,
): boolean {
  if (
    primitive.details?.['usage'] !== member &&
    primitive.details?.['name'] !== member
  ) {
    return false;
  }
  const service = serviceInstanceOf(builder, receiver);
  return (
    service !== undefined && isOwnedBy(builder, primitive, service.node.id)
  );
}

/** Whether `call` is the factory call `primitive` was recorded from. */
function isPrimitiveCall(
  builder: GraphBuilder,
  primitive: DependencyGraphNode,
  call: CallExpression,
): boolean {
  const span = builder.spans.get(primitive.id);
  return (
    span !== undefined &&
    span.filePath === call.getSourceFile().getFilePath() &&
    span.start === call.getStart() &&
    span.end === call.getEnd()
  );
}

function expressionDesignatesPrimitive(
  builder: GraphBuilder,
  expression: Node | undefined,
  primitive: DependencyGraphNode,
  seen: Set<Node>,
): boolean {
  const current = unwrapValueExpression(expression);
  if (!current) return false;
  if (Node.isCallExpression(current)) {
    return isPrimitiveCall(builder, primitive, current);
  }
  if (Node.isIdentifier(current)) {
    const symbol = current.getSymbol();
    return (
      symbol !== undefined &&
      symbolDesignatesPrimitive(builder, symbol, primitive, undefined, seen)
    );
  }
  if (Node.isPropertyAccessExpression(current)) {
    // `const count = (yield* Counter()).count;`
    const symbol = current.getSymbol();
    return symbol !== undefined
      ? symbolDesignatesPrimitive(builder, symbol, primitive, current, seen)
      : serviceMemberDesignatesPrimitive(
          builder,
          current.getExpression(),
          current.getName(),
          primitive,
        );
  }
  return false;
}

/** Strips parentheses, `yield*`, `await`, type assertions and primitive relays. */
function unwrapValueExpression(node: Node | undefined): Node | undefined {
  let current = node;
  while (current) {
    if (
      Node.isParenthesizedExpression(current) ||
      Node.isYieldExpression(current) ||
      Node.isAwaitExpression(current) ||
      Node.isAsExpression(current) ||
      Node.isSatisfiesExpression(current) ||
      Node.isNonNullExpression(current)
    ) {
      current = current.getExpression();
      continue;
    }
    if (
      Node.isCallExpression(current) &&
      current.getArguments().length === 1 &&
      PRIMITIVE_RELAY_NAMES.has(current.getExpression().getText())
    ) {
      current = current.getArguments()[0];
      continue;
    }
    break;
  }
  return current;
}

/**
 * The service an expression evaluates to an instance of, resolved by symbol:
 * `yield* Search()`, or a local that holds it.
 */
function serviceInstanceOf(
  builder: GraphBuilder,
  expression: Node | undefined,
  depth = 0,
): ServiceInfo | undefined {
  const current = unwrapValueExpression(expression);
  if (!current || depth > 8) return undefined;
  if (Node.isCallExpression(current)) {
    const callee = current.getExpression();
    if (!Node.isIdentifier(callee)) return undefined;
    const key = symbolKey(callee.getSymbol());
    return key ? builder.serviceByHelperKey.get(key) : undefined;
  }
  if (Node.isIdentifier(current)) {
    const symbol = current.getSymbol();
    const resolved = symbol?.getAliasedSymbol() ?? symbol;
    for (const declaration of resolved?.getDeclarations() ?? []) {
      if (!Node.isVariableDeclaration(declaration)) continue;
      const service = serviceInstanceOf(
        builder,
        declaration.getInitializer(),
        depth + 1,
      );
      if (service) return service;
    }
  }
  return undefined;
}

/** Whether `ownerId` is the primitive's owner, directly or through its hosts. */
function isOwnedBy(
  builder: GraphBuilder,
  primitive: DependencyGraphNode,
  ownerId: string,
): boolean {
  const visited = new Set<string>();
  let current: DependencyGraphNode | undefined = primitive;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    const owner: unknown = current.details?.['ownerId'];
    if (owner === ownerId) return true;
    current = typeof owner === 'string' ? builder.nodes.get(owner) : undefined;
  }
  return false;
}

/**
 * The primitive a local only holds: `const draft = desk.productDraft`,
 * `const { productDraft: draft } = desk`, `const { productDraft } = desk` or
 * `const draft = productDraft`.
 * Followed by symbol, so a parameter or an inner local named like the alias is
 * not taken for it.
 */
function primitiveAliasTarget(
  builder: GraphBuilder,
  reference: Node | undefined,
  bindings: Map<string, ReactiveBinding>,
  depth = 0,
): DependencyGraphNode | undefined {
  if (!reference || depth > 8) return undefined;
  for (const declaration of reference.getSymbol()?.getDeclarations() ?? []) {
    if (Node.isBindingElement(declaration)) {
      const property =
        declaration.getPropertyNameNode()?.getText() ?? declaration.getName();
      const owner = declaration.getParent()?.getParent();
      if (!property || !Node.isVariableDeclaration(owner)) continue;
      const service = serviceInstanceOf(builder, owner.getInitializer());
      const primitive =
        service && findPrimitiveByName(builder, service.node.id, property);
      if (primitive) return primitive;
      continue;
    }
    if (!Node.isVariableDeclaration(declaration)) continue;
    const value = unwrapExpression(declaration.getInitializer());
    if (Node.isPropertyAccessExpression(value)) {
      const service = serviceInstanceOf(builder, value.getExpression());
      const primitive =
        service &&
        findPrimitiveByName(builder, service.node.id, value.getName());
      if (primitive) return primitive;
      continue;
    }
    if (!Node.isIdentifier(value)) continue;
    const binding = bindings.get(value.getText());
    if (
      binding?.bindingKey &&
      binding.bindingKey === symbolKey(value.getSymbol())
    ) {
      return builder.nodes.get(binding.primitiveId);
    }
    const target = primitiveAliasTarget(builder, value, bindings, depth + 1);
    if (target) return target;
  }
  return undefined;
}

function resolveReactiveChain(
  builder: GraphBuilder,
  chain: string[],
  node: Node,
  bindings: Map<string, ReactiveBinding>,
  component: ComponentInfo | undefined,
  aggregateOwnerId: string,
):
  | {
      id: string;
      kind: 'depends-on' | 'calls';
      details?: Record<string, unknown>;
    }
  | undefined {
  const [root, ...rest] = chain;
  if (!root) return undefined;
  if (INSERTION_CONTEXT_NAMES.has(root)) {
    const enclosing = enclosingPrimitiveNode(builder, node, aggregateOwnerId);
    if (enclosing) {
      if (rest.length === 0) {
        return {
          id: enclosing.id,
          kind: isLikelyMethod(rest, node, builder, enclosing.id)
            ? 'calls'
            : 'depends-on',
          details: { reader: root },
        };
      }
      const propertyNode = addPrimitiveMemberProperty(
        builder,
        enclosing.id,
        rest.join('.'),
        node,
      );
      return {
        id: propertyNode.id,
        kind: isLikelyMethod(rest, node, builder, enclosing.id)
          ? 'calls'
          : 'depends-on',
        details: { path: rest.join('.') },
      };
    }
  }
  const access = Node.isCallExpression(node) ? node.getExpression() : node;
  const reference =
    rootIdentifier(access) ?? yieldedServiceHelper(builder, access);
  const alias = primitiveAliasTarget(builder, reference, bindings);
  const binding: ReactiveBinding | undefined = alias
    ? { primitiveId: alias.id }
    : bindings.get(root);
  const referenceKey = reference ? symbolKey(reference.getSymbol()) : undefined;
  if (
    binding?.bindingKey &&
    referenceKey &&
    binding.bindingKey !== referenceKey
  ) {
    // A local value can shadow a primitive declared in the enclosing service.
    return undefined;
  }
  const service =
    binding?.service ??
    component?.bindings.get(root) ??
    (referenceKey ? builder.serviceByHelperKey.get(referenceKey) : undefined);
  const method = isLikelyMethod(rest, node, builder, binding?.primitiveId);

  if (binding?.primitiveId && builder.nodes.has(binding.primitiveId)) {
    if (rest.length === 0) {
      const primitive = builder.nodes.get(binding.primitiveId);
      const isMethod =
        method || primitive?.details?.['primitive'] === 'craftMethod';
      return {
        id: binding.primitiveId,
        kind: isMethod ? 'calls' : 'depends-on',
        details: { reader: root },
      };
    }
    const memberPrimitive = INSERTION_CONTEXT_NAMES.has(root)
      ? undefined
      : findMemberPrimitive(builder, binding.primitiveId, rest[0]);
    if (memberPrimitive) {
      if (rest.length === 1) {
        return {
          id: memberPrimitive.id,
          kind: method ? 'calls' : 'depends-on',
          details: { path: rest.join('.') },
        };
      }
      const propertyNode = addPrimitiveMemberProperty(
        builder,
        memberPrimitive.id,
        rest.slice(1).join('.'),
        node,
      );
      // `desk.productDraft.close()`: `close` is a method of the member, which
      // the service itself does not expose.
      const memberMethod =
        method ||
        isLikelyMethod(rest.slice(1), node, builder, memberPrimitive.id);
      return {
        id: propertyNode.id,
        kind: memberMethod ? 'calls' : 'depends-on',
        details: { path: rest.join('.') },
      };
    }
    const propertyNode = addPrimitiveMemberProperty(
      builder,
      binding.primitiveId,
      rest.join('.'),
      node,
    );
    return {
      id: propertyNode.id,
      kind: method ? 'calls' : 'depends-on',
      details: { path: rest.join('.') },
    };
  }

  if (service) {
    if (rest.length === 0) {
      const primitive = findPrimitiveByName(builder, service.node.id, root);
      if (primitive) {
        return { id: primitive.id, kind: method ? 'calls' : 'depends-on' };
      }
      const propertyNode = addServiceMemberProperty(
        builder,
        service,
        root,
        node,
      );
      return { id: propertyNode.id, kind: method ? 'calls' : 'depends-on' };
    }
    const outputPrimitive = findPrimitiveByName(
      builder,
      service.node.id,
      rest[0],
    );
    if (outputPrimitive) {
      if (rest.length === 1) {
        const isMethod =
          method || outputPrimitive.details?.['primitive'] === 'craftMethod';
        return {
          id: outputPrimitive.id,
          kind: isMethod ? 'calls' : 'depends-on',
          details: { path: rest.join('.') },
        };
      }
      const outputMethod = isLikelyMethod(
        rest.slice(1),
        node,
        builder,
        outputPrimitive.id,
      );
      // `View.machine.step`: `step` is itself a primitive of `machine`.
      const outputMember = findMemberPrimitive(
        builder,
        outputPrimitive.id,
        rest[1] ?? '',
      );
      if (outputMember && rest.length === 2) {
        return {
          id: outputMember.id,
          kind: outputMethod ? 'calls' : 'depends-on',
          details: { path: rest.join('.') },
        };
      }
      const nestedOutputProperty = addPrimitiveMemberProperty(
        builder,
        outputPrimitive.id,
        rest.slice(1).join('.'),
        node,
      );
      return {
        id: nestedOutputProperty.id,
        kind: outputMethod ? 'calls' : 'depends-on',
        details: { path: rest.join('.') },
      };
    }
    const rootPrimitive = findPrimitiveByName(builder, service.node.id, root);
    if (rootPrimitive) {
      const primitiveMethod = isLikelyMethod(
        rest,
        node,
        builder,
        rootPrimitive.id,
      );
      const memberPrimitive = findMemberPrimitive(
        builder,
        rootPrimitive.id,
        rest[0],
      );
      if (memberPrimitive) {
        if (rest.length === 1) {
          return {
            id: memberPrimitive.id,
            kind: primitiveMethod ? 'calls' : 'depends-on',
            details: { path: rest.join('.') },
          };
        }
        const nestedProperty = addPrimitiveMemberProperty(
          builder,
          memberPrimitive.id,
          rest.slice(1).join('.'),
          node,
        );
        return {
          id: nestedProperty.id,
          kind: primitiveMethod ? 'calls' : 'depends-on',
          details: { path: rest.join('.') },
        };
      }
      const propertyNode = addPrimitiveMemberProperty(
        builder,
        rootPrimitive.id,
        rest.join('.'),
        node,
      );
      return {
        id: propertyNode.id,
        kind: primitiveMethod ? 'calls' : 'depends-on',
        details: { path: rest.join('.') },
      };
    }
    const propertyNode = addServiceMemberProperty(
      builder,
      service,
      rest.join('.'),
      node,
    );
    return {
      id: propertyNode.id,
      kind: method ? 'calls' : 'depends-on',
      details: { path: rest.join('.') },
    };
  }

  return undefined;
}

function addPrimitiveMemberProperty(
  builder: GraphBuilder,
  primitiveId: string,
  memberPath: string,
  node: Node,
): DependencyGraphNode {
  const primitive = builder.nodes.get(primitiveId);
  const member = memberPath.split('.')[0] ?? memberPath;
  const exposedMethods = readStringArray(
    primitive?.details?.['exposedMethods'],
  );
  const propertyNode = addNode(
    builder,
    {
      id: `property:${primitiveId}:${memberPath}`,
      kind: 'property',
      label: `${primitive?.label ?? primitiveId}.${memberPath}`,
      filePath: node.getSourceFile().getFilePath(),
      line: node.getStartLineNumber(),
      details: {
        member: memberPath,
        ...(exposedMethods.includes(member) ? { exposedMethod: true } : {}),
      },
    },
    node,
  );
  addEdge(builder, primitiveId, propertyNode.id, 'contains', 'ast', {
    property: memberPath.split('.')[0],
  });
  return propertyNode;
}

function addServiceMemberProperty(
  builder: GraphBuilder,
  service: ServiceInfo,
  memberPath: string,
  node: Node,
): DependencyGraphNode {
  const propertyNode = addNode(
    builder,
    {
      id: `property:${service.node.id}:${memberPath}`,
      kind: 'property',
      label: `${service.node.label}.${memberPath}`,
      filePath: service.node.filePath,
      line: node.getStartLineNumber(),
      details: { member: memberPath },
    },
    node,
  );
  addEdge(builder, service.node.id, propertyNode.id, 'contains', 'type', {
    member: memberPath,
  });
  return propertyNode;
}

function enclosingPrimitiveNode(
  builder: GraphBuilder,
  node: Node,
  aggregateOwnerId: string,
): DependencyGraphNode | undefined {
  let current: Node | undefined = node.getParent();
  while (current) {
    if (Node.isCallExpression(current) && isPrimitiveFactory(current)) {
      const primitive = primitiveFactoryName(current);
      if (
        primitive &&
        primitive !== 'craftComputed' &&
        primitive !== 'craftMethod' &&
        primitive !== 'craftEffect'
      ) {
        return addPrimitiveNode(builder, current, primitive, aggregateOwnerId);
      }
    }
    current = current.getParent();
  }
  return undefined;
}

function findPrimitiveByName(
  builder: GraphBuilder,
  ownerId: string,
  name: string,
): DependencyGraphNode | undefined {
  return preferOwnerLevelPrimitive(
    builder,
    [...builder.nodes.values()].filter(
      (node) =>
        node.kind === 'primitive' &&
        node.details?.['ownerId'] === ownerId &&
        node.details?.['name'] === name,
    ),
  );
}

function findMemberPrimitive(
  builder: GraphBuilder,
  parentPrimitiveId: string,
  memberName: string,
): DependencyGraphNode | undefined {
  for (const edge of builder.edges.values()) {
    if (edge.kind !== 'contains' || edge.from !== parentPrimitiveId) continue;
    const child = builder.nodes.get(edge.to);
    if (
      child?.kind === 'primitive' &&
      (child.details?.['usage'] === memberName ||
        child.details?.['name'] === memberName)
    ) {
      return child;
    }
  }
  return undefined;
}

function isLikelyMethod(
  path: string[],
  node: Node,
  builder: GraphBuilder,
  primitiveId?: string,
): boolean {
  const leaf = path[path.length - 1];
  if (
    leaf === 'method' &&
    primitiveId &&
    ['mutation', 'asyncProcess'].includes(
      String(builder.nodes.get(primitiveId)?.details?.['primitive']),
    )
  ) {
    return true;
  }
  if (leaf && REACTIVE_METHOD_NAMES.has(leaf)) return true;
  if (leaf && REACTIVE_READER_NAMES.has(leaf)) return false;
  if (primitiveId) {
    if (
      leaf &&
      readStringArray(
        builder.nodes.get(primitiveId)?.details?.['exposedMethods'],
      ).includes(leaf)
    ) {
      return true;
    }
    const member = leaf
      ? findMemberPrimitive(builder, primitiveId, leaf)
      : undefined;
    if (member?.details?.['primitive'] === 'craftMethod') return true;
  }
  return (
    Node.isCallExpression(node) &&
    node.getArguments().length > 0 &&
    !REACTIVE_READER_NAMES.has(leaf ?? '')
  );
}

function isTrackedReactiveHost(call: CallExpression): boolean {
  const name = primitiveFactoryName(call);
  return (
    name === 'craftComputed' || name === 'craftMethod' || name === 'craftEffect'
  );
}

function reactiveHostBody(call: CallExpression): Node | undefined {
  return (
    call
      .getArguments()
      .find(
        (argument) =>
          argument.isKind(SyntaxKind.ArrowFunction) ||
          argument.isKind(SyntaxKind.FunctionExpression),
      ) ?? call.getArguments().at(-1)
  );
}

function initializerDeclaration(
  call: CallExpression,
): VariableDeclaration | undefined {
  const yieldExpression = call.getFirstAncestorByKind(
    SyntaxKind.YieldExpression,
  );
  const declaration = (yieldExpression ?? call).getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  if (!declaration) return undefined;
  const initializer = unwrapExpression(declaration.getInitializer());
  if (initializer === call) return declaration;
  if (
    initializer?.isKind(SyntaxKind.YieldExpression) &&
    unwrapExpression(initializer.getExpression()) === call
  ) {
    return declaration;
  }
  return undefined;
}

function initializerProperty(
  call: CallExpression,
): import('./graph-ast.js').PropertyAssignment | undefined {
  const property = call.getFirstAncestorByKind(SyntaxKind.PropertyAssignment);
  if (!property) return undefined;
  const initializer = unwrapExpression(property.getInitializer());
  return initializer === call ? property : undefined;
}

export function templateParameterNames(template: Node): Set<string> {
  if (
    !template.isKind(SyntaxKind.ArrowFunction) &&
    !template.isKind(SyntaxKind.FunctionExpression)
  ) {
    return new Set();
  }
  const parameter = template.getParameters()[0]?.getNameNode();
  const names = new Set(parameter ? getBindingNames(parameter) : []);
  // The template names its reactive surface twice: through its input parameter,
  // and through what it takes from its service — `const x = yield* …`.
  for (const declaration of descendantsOfKind(
    template,
    SyntaxKind.VariableDeclaration,
  )) {
    if (!declaration.getInitializer()?.isKind(SyntaxKind.YieldExpression))
      continue;
    for (const name of getBindingNames(declaration.getNameNode())) {
      names.add(name);
    }
  }
  return names;
}

export function isBindingName(
  identifier: import('./graph-ast.js').Identifier,
): boolean {
  const parent = identifier.getParent();
  return (
    parent?.isKind(SyntaxKind.BindingElement) === true ||
    parent?.isKind(SyntaxKind.Parameter) === true ||
    parent?.isKind(SyntaxKind.VariableDeclaration) === true
  );
}

/**
 * Wrappers that relay a primitive generator unchanged: `craftPrivate(x)` only
 * drops its exposure, `craftUse(x)` drives it outside a generator host.
 */
const PRIMITIVE_RELAY_NAMES = new Set(['craftPrivate', 'craftUse']);

function unwrapExpression(node: Node | undefined): Node | undefined {
  let current = node;
  while (current) {
    if (Node.isParenthesizedExpression(current)) {
      current = current.getExpression();
      continue;
    }
    if (
      Node.isCallExpression(current) &&
      current.getArguments().length === 1 &&
      PRIMITIVE_RELAY_NAMES.has(current.getExpression().getText())
    ) {
      current = current.getArguments()[0];
      continue;
    }
    break;
  }
  return current;
}

function addPrimitiveNode(
  builder: GraphBuilder,
  call: CallExpression,
  primitive: string,
  ownerId: string,
): DependencyGraphNode {
  const name = getStringArgument(call, 0) ?? primitive;
  const usage = primitiveUsageName(call);
  // `query('save', { method: … })` runs when it is called: a command the user
  // triggers, not a read. The behaviour catalog owes it a test.
  const options = unwrapExpression(call.getArguments()[1]);
  const triggeredByMethod =
    Node.isObjectLiteralExpression(options) &&
    options.getProperty('method') !== undefined;
  return addNode(
    builder,
    {
      id: stablePrimitiveId(call, primitive),
      kind: 'primitive',
      label: `${primitive}:${name}`,
      filePath: call.getSourceFile().getFilePath(),
      line: call.getStartLineNumber(),
      details: {
        primitive,
        name,
        ownerId,
        ...(usage ? { usage } : {}),
        ...(triggeredByMethod ? { triggeredByMethod: true } : {}),
      },
    },
    call,
  );
}

/** The services the headers of a named client read: its caller depends on them. */
function addHttpClientDependencies(
  builder: GraphBuilder,
  nodeId: string,
  { headers }: CraftHttpClientUsage,
): void {
  if (!headers) return;
  for (const call of descendantsOfKind(headers, SyntaxKind.CallExpression)) {
    const helper = findServiceForCall(builder, call);
    if (helper) addEdge(builder, nodeId, helper.node.id, 'depends-on', 'type');
  }
}

function addHttpClientUsage(
  builder: GraphBuilder,
  nodeId: string,
  { headers: _headers, ...usage }: CraftHttpClientUsage,
  edgeDetails: Record<string, unknown> = {},
): void {
  const node = builder.nodes.get(nodeId);
  if (!node) return;
  node.details = {
    ...(node.details ?? {}),
    craftHttpClient: true,
    httpEndpoints: mergeHttpEndpoints(node.details?.['httpEndpoints'], usage),
  };
  const endpointId = `http-endpoint:${usage.method}:${usage.url}`;
  const relativeFile = node.filePath
    ? relative(builder.rootDir, node.filePath).split('\\').join('/')
    : undefined;
  const endpoint = addNode(builder, {
    id: endpointId,
    kind: 'http-endpoint',
    label: `${usage.method} ${usage.url}`,
    filePath: node.filePath,
    line: usage.line,
    details: {
      method: usage.method,
      url: usage.url,
      ...(usage.exceptions ? { exceptions: usage.exceptions } : {}),
      ...(usage.unresolved ? { unresolved: usage.unresolved } : {}),
      callSites: [],
    },
  });
  const callSites = Array.isArray(endpoint.details?.['callSites'])
    ? [...(endpoint.details['callSites'] as DependencyGraphHttpCallSite[])]
    : [];
  if (
    !callSites.some(
      (site) => site.ownerId === nodeId && site.line === usage.line,
    )
  ) {
    callSites.push({
      ownerId: nodeId,
      line: usage.line,
      ...(relativeFile ? { filePath: relativeFile } : {}),
    });
  }
  endpoint.details = {
    ...(endpoint.details ?? {}),
    method: usage.method,
    url: usage.url,
    callSites,
    ...(usage.exceptions
      ? {
          exceptions: [
            ...new Set([
              ...((endpoint.details?.['exceptions'] as string[]) ?? []),
              ...usage.exceptions,
            ]),
          ],
        }
      : {}),
    ...(usage.unresolved ? { unresolved: usage.unresolved } : {}),
  };
  addEdge(builder, nodeId, endpoint.id, 'calls', 'ast', {
    http: true,
    method: usage.method,
    url: usage.url,
    line: usage.line,
    ...edgeDetails,
  });
}

/**
 * Returns the resource factory whose `loader` property contains a call.
 * Keeping this fact on the edge lets architecture rules distinguish a real
 * loader dependency from an HTTP call made by params or an insertion.
 */
function resourceLoaderFactory(call: Node): CallExpression | undefined {
  let current: Node | undefined = call;
  while (current) {
    if (Node.isPropertyAssignment(current) && current.getName() === 'loader') {
      let parent: Node | undefined = current.getParent();
      while (parent) {
        if (Node.isCallExpression(parent)) {
          const primitive = primitiveFactoryName(parent);
          if (primitive === 'query' || primitive === 'mutation') {
            return parent;
          }
        }
        parent = parent.getParent();
      }
    }
    current = current.getParent();
  }
  return undefined;
}

function addServerFunctionUsage(
  builder: GraphBuilder,
  call: CallExpression,
  aggregateOwnerId: string,
): void {
  const family = serverFunctionFamilyForCall(builder, call);
  if (!family) return;
  const owner = ownerNodeForCall(builder, call, aggregateOwnerId);
  addEdge(builder, owner.id, family.id, 'calls', 'type', {
    serverFunction: true,
    ...(resourceLoaderFactory(call) ? { resourceRole: 'loader' } : {}),
    line: call.getStartLineNumber(),
  });
}

function serverFunctionFamilyForCall(
  builder: GraphBuilder,
  call: CallExpression,
): DependencyGraphNode | undefined {
  const lookup = (builder.serverFunctionLookup ??=
    createServerFunctionLookup(builder));
  if (!lookup.hasFamilies) return undefined;

  const identifier = rootIdentifier(call.getExpression());
  const symbol = identifier?.getSymbol();
  const resolved = symbol?.getAliasedSymbol() ?? symbol;
  for (const declaration of resolved?.getDeclarations() ?? []) {
    const filePath = declaration.getSourceFile().getFilePath();
    if (filePath.endsWith('.fn-client.ts')) {
      const familyPath = filePath.slice(0, -'.fn-client.ts'.length);
      const family = builder.nodes.get(`server-function-family:${familyPath}`);
      if (family) return family;
    }
  }
  if (lookup.familyById.size === 0) return undefined;

  // Follow project-local wrappers such as api.signIn -> rawLogin ->
  // createServerFunctionClient(craftUnique('auth.login')). The
  // traversal is bounded by declaration identity so recursive helpers cannot
  // make graph construction loop forever.
  const visited = new Set<Node>();
  // Whether what is being followed gives the same answer from any call. It
  // does not once it meets a primitive, whose answer depends on the member
  // read, or a declaration still being followed.
  let reusable = true;
  const visit = (node: Node): DependencyGraphNode | undefined => {
    const family = firstUniqueFamilyWithin(lookup, node);
    if (family) return family;

    if (!Node.isCallExpression(node)) {
      for (const nestedCall of descendantsOfKind(
        node,
        SyntaxKind.CallExpression,
      )) {
        const found = visit(nestedCall);
        if (found) return found;
      }
    }

    const expression = Node.isCallExpression(node)
      ? node.getExpression()
      : Node.isIdentifier(node)
        ? node
        : undefined;
    const identifier = expression && rootIdentifier(expression);
    if (!identifier) return undefined;
    const resolved =
      identifier.getSymbol()?.getAliasedSymbol() ?? identifier.getSymbol();
    for (const declaration of resolved?.getDeclarations() ?? []) {
      if (lookup.withoutFamily.has(declaration)) continue;
      if (visited.has(declaration)) {
        reusable = false;
        continue;
      }
      visited.add(declaration);
      const reusableBefore = reusable;
      reusable = true;
      const found = visitDeclaration(declaration, expression);
      if (found) return found;
      if (reusable) lookup.withoutFamily.add(declaration);
      reusable &&= reusableBefore;
    }
    return undefined;
  };
  const visitDeclaration = (
    declaration: Node,
    expression: Node,
  ): DependencyGraphNode | undefined => {
    if (Node.isVariableDeclaration(declaration)) {
      const initializer = declaration.getInitializer();
      if (!initializer) return undefined;
      // Reading a primitive (`yield* cartLines()`) does not call the
      // server functions its methods use; `cartLines.add(...)` calls
      // only what `add` does.
      const primitive = primitiveFactoryOf(initializer);
      if (!primitive) return visit(initializer);
      reusable = false;
      const member = firstMemberName(expression);
      const definition = member
        ? primitiveMemberDefinition(primitive, member)
        : undefined;
      return definition && visit(definition);
    }
    return Node.isFunctionDeclaration(declaration) ||
      Node.isMethodDeclaration(declaration) ||
      Node.isFunctionExpression(declaration) ||
      Node.isArrowFunction(declaration)
      ? visit(declaration)
      : undefined;
  };

  return visit(call);
}

/** Built at the first lookup, once every server-function collector has run. */
function createServerFunctionLookup(
  builder: GraphBuilder,
): ServerFunctionLookup {
  const familyById = new Map<string, DependencyGraphNode>();
  let hasFamilies = false;
  for (const node of builder.nodes.values()) {
    if (node.kind !== 'server-function-family') continue;
    hasFamilies = true;
    const id = node.details?.['serverFunctionId'];
    if (typeof id === 'string' && !familyById.has(id)) familyById.set(id, node);
  }
  return {
    hasFamilies,
    familyById,
    uniqueFamilies: new Map(),
    withoutFamily: new Set(),
  };
}

/** The family of the first `craftUnique('<server function id>')` in `node`, itself included. */
function firstUniqueFamilyWithin(
  lookup: ServerFunctionLookup,
  node: Node,
): DependencyGraphNode | undefined {
  const sourceFile = node.getSourceFile();
  let uniqueFamilies = lookup.uniqueFamilies.get(sourceFile);
  if (!uniqueFamilies) {
    uniqueFamilies = [];
    if (sourceFile.getFullText().includes('craftUnique')) {
      for (const call of descendantsOfKind(
        sourceFile,
        SyntaxKind.CallExpression,
      )) {
        if (call.getExpression().getText() !== 'craftUnique') continue;
        const id = getStringArgument(call, 0);
        const family = id ? lookup.familyById.get(id) : undefined;
        if (family)
          uniqueFamilies.push({
            pos: call.getPos(),
            end: call.getEnd(),
            family,
          });
      }
    }
    lookup.uniqueFamilies.set(sourceFile, uniqueFamilies);
  }
  if (uniqueFamilies.length === 0) return undefined;
  const pos = node.getPos();
  const end = node.getEnd();
  return uniqueFamilies.find((call) => call.pos >= pos && call.end <= end)
    ?.family;
}

type DependencyGraphUniqueCallSite = {
  ownerId?: string;
  filePath: string;
  line: number;
};

function addCraftUniqueUsage(
  builder: GraphBuilder,
  call: CallExpression,
): void {
  const sourceFile = call.getSourceFile();
  const filePath = relative(builder.rootDir, sourceFile.getFilePath())
    .split('\\')
    .join('/');
  const line = call.getStartLineNumber();
  const ownerId = findCraftUniqueOwnerId(builder, call);
  const canonicalized = canonicalizeStaticValue(call.getArguments()[0]);
  const id = canonicalized.static
    ? `unique:${createHash('sha256').update(canonicalized.canonical).digest('hex').slice(0, 16)}`
    : stableNodeId('unique:non-static', 'unique', call);
  const label = canonicalized.static
    ? canonicalized.canonical
    : 'craftUnique(non-static)';
  const node = addNode(builder, {
    id,
    kind: 'unique',
    label,
    filePath: sourceFile.getFilePath(),
    line,
    details: {
      static: canonicalized.static,
      ...(canonicalized.static ? { canonical: canonicalized.canonical } : {}),
      callSites: [],
    },
  });
  const callSites = Array.isArray(node.details?.['callSites'])
    ? [...(node.details['callSites'] as DependencyGraphUniqueCallSite[])]
    : [];
  if (
    !callSites.some(
      (site) =>
        site.filePath === filePath &&
        site.line === line &&
        site.ownerId === ownerId,
    )
  ) {
    callSites.push({ filePath, line, ...(ownerId ? { ownerId } : {}) });
  }
  node.details = {
    ...(node.details ?? {}),
    static: canonicalized.static,
    ...(canonicalized.static ? { canonical: canonicalized.canonical } : {}),
    callSites,
  };
  if (ownerId) {
    addEdge(builder, ownerId, node.id, 'calls', 'ast', {
      unique: true,
      line,
    });
  }
}

function findCraftUniqueOwnerId(
  builder: GraphBuilder,
  call: CallExpression,
): string | undefined {
  const enclosing = nearestPrimitiveFactory(call);
  const primitive = enclosing && primitiveFactoryName(enclosing);
  if (enclosing && primitive) {
    const id = stablePrimitiveId(enclosing, primitive);
    if (builder.nodes.has(id)) return id;
  }
  let current: Node | undefined = call.getParent();
  while (current) {
    if (Node.isCallExpression(current)) {
      const service = builder.services.find((item) => item.call === current);
      if (service) return service.node.id;
      const component = builder.components.find(
        (item) => item.call === current,
      );
      if (component) return component.node.id;
    }
    current = current.getParent();
  }
  return undefined;
}

type CanonicalStaticValue =
  | { static: true; canonical: string }
  | { static: false };

function canonicalizeStaticValue(node: Node | undefined): CanonicalStaticValue {
  const value = staticLiteralValue(node);
  if (value === undefined) return { static: false };
  return { static: true, canonical: JSON.stringify(sortKeysDeep(value)) };
}

function staticLiteralValue(node: Node | undefined): unknown | undefined {
  const current = unwrapStaticExpression(node);
  if (!current) return undefined;
  if (
    Node.isStringLiteral(current) ||
    Node.isNoSubstitutionTemplateLiteral(current)
  ) {
    return current.getLiteralValue();
  }
  if (Node.isNumericLiteral(current)) {
    return Number(current.getLiteralValue());
  }
  if (current.getKind() === SyntaxKind.TrueKeyword) return true;
  if (current.getKind() === SyntaxKind.FalseKeyword) return false;
  if (current.getKind() === SyntaxKind.NullKeyword) return null;
  if (Node.isPrefixUnaryExpression(current)) {
    const operand = staticLiteralValue(current.getOperand());
    if (typeof operand !== 'number') return undefined;
    if (current.getOperatorToken() === SyntaxKind.MinusToken) return -operand;
    if (current.getOperatorToken() === SyntaxKind.PlusToken) return operand;
    return undefined;
  }
  if (Node.isArrayLiteralExpression(current)) {
    const items: unknown[] = [];
    for (const element of current.getElements()) {
      if (Node.isSpreadElement(element)) return undefined;
      const value = staticLiteralValue(element);
      if (value === undefined) return undefined;
      items.push(value);
    }
    return items;
  }
  if (Node.isObjectLiteralExpression(current)) {
    const record: Record<string, unknown> = {};
    for (const property of current.getProperties()) {
      if (!Node.isPropertyAssignment(property)) return undefined;
      const key = staticPropertyName(property);
      if (key === undefined) return undefined;
      const value = staticLiteralValue(property.getInitializer());
      if (value === undefined) return undefined;
      record[key] = value;
    }
    return record;
  }
  return undefined;
}

function staticPropertyName(
  property: import('./graph-ast.js').PropertyAssignment,
): string | undefined {
  const nameNode = property.getNameNode();
  if (Node.isIdentifier(nameNode)) return nameNode.getText();
  if (
    Node.isStringLiteral(nameNode) ||
    Node.isNoSubstitutionTemplateLiteral(nameNode)
  ) {
    return nameNode.getLiteralValue();
  }
  if (Node.isNumericLiteral(nameNode))
    return String(nameNode.getLiteralValue());
  if (Node.isComputedPropertyName(nameNode)) {
    const value = staticLiteralValue(nameNode.getExpression());
    if (typeof value === 'string' || typeof value === 'number')
      return String(value);
  }
  return undefined;
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortKeysDeep(record[key]);
    }
    return sorted;
  }
  return value;
}

function unwrapStaticExpression(node: Node | undefined): Node | undefined {
  let current = node;
  while (current) {
    if (Node.isParenthesizedExpression(current)) {
      current = current.getExpression();
      continue;
    }
    if (Node.isAsExpression(current) || Node.isSatisfiesExpression(current)) {
      current = current.getExpression();
      continue;
    }
    if (Node.isTypeAssertion(current)) {
      current = current.getExpression();
      continue;
    }
    break;
  }
  return current;
}

type DependencyGraphHttpCallSite = {
  ownerId: string;
  line: number;
  filePath?: string;
};

function addTemporalUsage(
  builder: GraphBuilder,
  nodeId: string,
  usage: CraftTemporalUsage,
): void {
  const node = builder.nodes.get(nodeId);
  if (!node) return;
  const previous = Array.isArray(node.details?.['temporalOperations'])
    ? node.details['temporalOperations'].filter(isTemporalOperation)
    : [];
  if (
    !previous.some(
      (operation) =>
        operation.operation === usage.operation &&
        operation.delay === usage.delay &&
        operation.line === usage.line,
    )
  ) {
    previous.push(usage);
  }
  node.details = {
    ...(node.details ?? {}),
    temporal: true,
    temporalOperations: previous.sort((left, right) => left.line - right.line),
  };
}

function mergeHttpEndpoints(
  previous: unknown,
  next: CraftHttpClientUsage,
): CraftHttpClientUsage[] {
  const endpoints = Array.isArray(previous)
    ? previous.filter(isHttpEndpoint)
    : [];
  if (
    !endpoints.some(
      (endpoint) =>
        endpoint.method === next.method &&
        endpoint.url === next.url &&
        endpoint.line === next.line,
    )
  ) {
    endpoints.push(next);
  }
  return endpoints.sort((left, right) => left.line - right.line);
}

function isHttpEndpoint(value: unknown): value is CraftHttpClientUsage {
  if (!value || typeof value !== 'object') return false;
  const endpoint = value as Record<string, unknown>;
  return (
    typeof endpoint['method'] === 'string' &&
    typeof endpoint['url'] === 'string' &&
    typeof endpoint['line'] === 'number'
  );
}

function isTemporalOperation(value: unknown): value is CraftTemporalUsage {
  if (!value || typeof value !== 'object') return false;
  const operation = value as Record<string, unknown>;
  return (
    typeof operation['operation'] === 'string' &&
    typeof operation['line'] === 'number' &&
    (operation['delay'] === undefined || typeof operation['delay'] === 'string')
  );
}

function findCraftTemporalUsage(
  call: CallExpression,
): CraftTemporalUsage | undefined {
  const expression = call.getExpression();
  const root = rootIdentifier(expression)?.getText();
  const methodName = Node.isPropertyAccessExpression(expression)
    ? expression.getName()
    : undefined;
  const operation =
    (root && CRAFT_TEMPORAL_FUNCTIONS.has(root) && root) ||
    (methodName &&
    CRAFT_TEMPORAL_RUNTIME_METHODS.has(methodName) &&
    /(?:temporal|scheduler|clock|timer)/i.test(root ?? '')
      ? methodName
      : undefined);
  if (!operation) return undefined;

  const delayArgument =
    operation === 'setTimeout' || operation === 'setInterval'
      ? call.getArguments()[1]
      : operation === 'craftSleep' || operation === 'sleep'
        ? call.getArguments()[0]
        : undefined;
  return {
    operation,
    ...(delayArgument ? { delay: delayArgument.getText() } : {}),
    line: call.getStartLineNumber(),
  };
}

/**
 * The `craftHttpClient({ name, baseUrl }, headers)` call a client is declared
 * with, followed through imports.
 */
function namedHttpClientDeclaration(
  identifier: Node | undefined,
): CallExpression | undefined {
  const symbol = identifier?.getSymbol();
  const binding = (symbol?.getAliasedSymbol() ?? symbol)
    ?.getDeclarations()
    .find(Node.isBindingElement);
  const call = binding
    ?.getFirstAncestorByKind(SyntaxKind.VariableDeclaration)
    ?.getInitializer()
    ?.asKind(SyntaxKind.CallExpression);
  const factory = call && rootIdentifier(call.getExpression());
  return factory &&
    (factory.getText() === 'craftHttpClient' ||
      factory.getSymbol()?.getAliasedSymbol()?.getName() === 'craftHttpClient')
    ? call
    : undefined;
}

/** The literal text of an expression, or of the literal type it has. */
function getLiteralText(expression: Node | undefined): string | undefined {
  const type = expression?.getType();
  return type?.isStringLiteral()
    ? (type.getLiteralValue() as string)
    : undefined;
}

function findCraftHttpClientUsage(
  call: CallExpression,
): CraftHttpClientUsage | undefined {
  const expression = call.getExpression();
  if (!Node.isPropertyAccessExpression(expression)) return undefined;
  const identifier = rootIdentifier(expression);
  const root = identifier?.getText();
  const symbol = identifier?.getSymbol();
  const resolvedName =
    symbol?.getAliasedSymbol()?.getName() ?? symbol?.getName();
  const methodName = expression.getName();
  if (!CRAFT_HTTP_CLIENT_METHODS.has(methodName)) return undefined;
  const namedClient = namedHttpClientDeclaration(identifier);
  if (
    !namedClient &&
    !CRAFT_HTTP_CLIENT_ROOTS.has(root ?? '') &&
    !CRAFT_HTTP_CLIENT_ROOTS.has(resolvedName ?? '')
  )
    return undefined;

  const config = getHttpClientConfig(call);
  const urlExpression = config
    ?.getProperty('url')
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializer();
  const urlType = urlExpression?.getType();
  const writtenUrl =
    urlExpression &&
    (Node.isStringLiteral(urlExpression) ||
      Node.isNoSubstitutionTemplateLiteral(urlExpression) ||
      Node.isTemplateExpression(urlExpression))
      ? getStaticExpressionText(urlExpression)
      : urlType?.isStringLiteral()
        ? (urlType.getLiteralValue() as string)
        : getStringArgument(call, 0);
  const baseUrlExpression = namedClient
    ?.getArguments()[0]
    ?.asKind(SyntaxKind.ObjectLiteralExpression)
    ?.getProperty('baseUrl')
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializer();
  const url =
    namedClient && writtenUrl?.startsWith('/')
      ? `${getLiteralText(baseUrlExpression) ?? getStaticExpressionText(baseUrlExpression) ?? ''}${writtenUrl}`
      : writtenUrl;
  const headers = namedClient?.getArguments()[1];
  const exceptionConfig = config?.getProperty('exceptions');
  const exceptions = new Set<string>();
  if (exceptionConfig) {
    for (const returned of descendantsOfKind(
      exceptionConfig,
      SyntaxKind.ReturnStatement,
    )) {
      const value = returned.getExpression();
      if (!value) continue;
      const type = value.getType();
      for (const candidate of type.isUnion() ? type.getUnionTypes() : [type]) {
        const tag = candidate.getProperty('_tag')?.getTypeAtLocation(value);
        const discriminant = tag?.getLiteralValue();
        if (typeof discriminant === 'string') exceptions.add(discriminant);
      }
    }
    // Imported rule arrays and aliases: inspect Generator<Yield, Return> types.
    const inspect = (type: import('./graph-ast.js').Type, depth = 0): void => {
      if (depth > 8) return;
      const tag = type.getProperty('_tag')?.getTypeAtLocation(exceptionConfig);
      const discriminant = tag?.getLiteralValue();
      if (typeof discriminant === 'string') exceptions.add(discriminant);
      for (const part of [
        ...type.getUnionTypes(),
        ...type.getTypeArguments(),
        ...type.getAliasTypeArguments(),
      ])
        inspect(part, depth + 1);
      const element = type.getArrayElementType();
      if (element) inspect(element, depth + 1);
      for (const signature of type.getCallSignatures())
        inspect(signature.getReturnType(), depth + 1);
    };
    const initializer = exceptionConfig
      .asKind(SyntaxKind.PropertyAssignment)
      ?.getInitializer();
    if (initializer) inspect(initializer.getType());
  }
  const unresolved = !url
    ? 'dynamic URL requires an explicit HTTP contract'
    : exceptionConfig &&
        !exceptions.size &&
        exceptionConfig.getText() !== 'exceptions: []'
      ? 'exception discriminants could not be resolved'
      : undefined;

  const configuredMethod = getStaticExpressionText(
    config
      ?.getProperty('method')
      ?.asKind(SyntaxKind.PropertyAssignment)
      ?.getInitializer(),
  );
  return {
    method: (
      configuredMethod ?? methodName.replace(/Binary$/, '')
    ).toUpperCase(),
    url:
      url ??
      `<unresolved:${call.getSourceFile().getBaseName()}:${call.getStartLineNumber()}>`,
    ...(exceptions.size ? { exceptions: [...exceptions] } : {}),
    ...(unresolved ? { unresolved } : {}),
    ...(headers ? { headers } : {}),
    line: call.getStartLineNumber(),
  };
}

function getHttpClientConfig(
  call: CallExpression,
): ObjectLiteralExpression | undefined {
  const firstArgument = call.getArguments()[0];
  const directConfig = firstArgument?.asKind(
    SyntaxKind.ObjectLiteralExpression,
  );
  if (directConfig) return directConfig;
  if (
    firstArgument?.isKind(SyntaxKind.ArrowFunction) ||
    firstArgument?.isKind(SyntaxKind.FunctionExpression)
  ) {
    let body = firstArgument.getBody();
    if (Node.isParenthesizedExpression(body)) body = body.getExpression();
    const returnedConfig = body.asKind(SyntaxKind.ObjectLiteralExpression);
    if (returnedConfig) return returnedConfig;
    return descendantsOfKind(body, SyntaxKind.ReturnStatement)
      .map((statement) =>
        statement.getExpression()?.asKind(SyntaxKind.ObjectLiteralExpression),
      )
      .find((value): value is ObjectLiteralExpression => value !== undefined);
  }
  return undefined;
}

function getStaticExpressionText(node: Node | undefined): string | undefined {
  if (!node) return undefined;
  if (Node.isStringLiteral(node)) return node.getLiteralValue();
  if (Node.isNoSubstitutionTemplateLiteral(node)) return node.getLiteralValue();
  if (Node.isTemplateExpression(node)) {
    return `${node.getHead().getLiteralText()}${node
      .getTemplateSpans()
      .map((span) => `*${span.getLiteral().getLiteralText()}`)
      .join('')}`;
  }
  const text = node.getText().trim();
  return text.length > 0 ? text : undefined;
}

function primitiveUsageName(call: CallExpression): string | undefined {
  const property = initializerProperty(call);
  if (property) return property.getName();

  const declaration = initializerDeclaration(call);
  const declarationName = declaration?.getNameNode();
  if (declarationName && Node.isIdentifier(declarationName)) {
    return declarationName.getText();
  }

  const callableProperty = call.getAncestors().find((ancestor) => {
    if (!Node.isPropertyAssignment(ancestor)) return false;
    const initializer = ancestor.getInitializer();
    return Boolean(
      initializer?.isKind(SyntaxKind.ArrowFunction) ||
        initializer?.isKind(SyntaxKind.FunctionExpression),
    );
  });
  if (callableProperty && Node.isPropertyAssignment(callableProperty)) {
    return callableProperty.getName();
  }

  return undefined;
}

function addServiceDependency(
  builder: GraphBuilder,
  aggregateOwnerId: string,
  service: ServiceInfo,
  call: CallExpression,
): void {
  const ownerPrimitive = nearestPrimitiveFactory(call);
  const ownerPrimitiveName =
    ownerPrimitive && primitiveFactoryName(ownerPrimitive);
  const ownerNode =
    ownerPrimitive && ownerPrimitiveName
      ? addPrimitiveNode(
          builder,
          ownerPrimitive,
          ownerPrimitiveName,
          aggregateOwnerId,
        )
      : undefined;
  const dependencyOwnerId = ownerNode?.id ?? aggregateOwnerId;
  const memberAccess = call
    .getExpression()
    .asKind(SyntaxKind.PropertyAccessExpression);
  const memberPath = memberAccess
    ? propertyAccessChain(memberAccess)?.slice(1).join('.')
    : undefined;
  if (memberAccess && memberPath) {
    const memberId = `property:${service.node.id}:${memberPath}`;
    // The first use describes the member: printing its type again is wasted.
    const memberNode =
      builder.nodes.get(memberId) ??
      addNode(builder, {
        id: memberId,
        kind: 'property',
        label: `${service.node.label}.${memberPath}`,
        filePath: service.node.filePath,
        line: service.node.line,
        details: {
          member: memberPath,
          access: 'call',
          usedAt: memberAccess.getSourceFile().getFilePath(),
          usedAtLine: memberAccess.getStartLineNumber(),
          type: memberAccess.getType().getText(memberAccess),
        },
      });
    addEdge(builder, service.node.id, memberNode.id, 'contains', 'type', {
      member: memberPath,
    });
    addEdge(builder, dependencyOwnerId, service.node.id, 'depends-on', 'type', {
      member: memberPath,
      access: 'call',
      ...(resourceLoaderFactory(call) ? { resourceRole: 'loader' } : {}),
    });
    addEdge(builder, dependencyOwnerId, memberNode.id, 'depends-on', 'type', {
      member: memberPath,
      access: 'call',
      ...(resourceLoaderFactory(call) ? { resourceRole: 'loader' } : {}),
    });
    return;
  }
  addEdge(builder, dependencyOwnerId, service.node.id, 'depends-on', 'type', {
    ...(resourceLoaderFactory(call) ? { resourceRole: 'loader' } : {}),
  });
}

function nearestPrimitiveFactory(node: Node): CallExpression | undefined {
  let current: Node | undefined = node.getParent();
  while (current) {
    if (Node.isCallExpression(current) && isPrimitiveFactory(current))
      return current;
    current = current.getParent();
  }
  return undefined;
}

function isPrimitiveFactory(call: CallExpression): boolean {
  return primitiveFactoryName(call) !== undefined;
}

function primitiveFactoryName(call: CallExpression): string | undefined {
  const name = call.getExpression().getText();
  if (!PRIMITIVES.has(name)) return undefined;
  if (
    name === 'craftComputed' ||
    name === 'craftEffect' ||
    name === 'craftMethod' ||
    name === 'insertSelect'
  ) {
    return name;
  }
  return call.getArguments().length > 0 ? name : undefined;
}

function primitiveName(call: CallExpression): string | undefined {
  const name = call.getExpression().getText();
  return PRIMITIVES.has(name) ? name : undefined;
}

function getServiceHelperOutputType(
  type: import('./graph-ast.js').Type | undefined,
) {
  const signature = type?.getCallSignatures()[0];
  const returnType = signature?.getReturnType();
  const typeArguments = returnType?.getTypeArguments();
  return typeArguments && typeArguments.length >= 2
    ? typeArguments[1]
    : undefined;
}

function findServiceForCall(
  builder: GraphBuilder,
  call: CallExpression,
): ServiceInfo | undefined {
  const expression = call.getExpression();
  const identifier = rootIdentifier(expression);
  const helperName = identifier?.getText() ?? expression.getText();
  const symbol = identifier?.getSymbol();
  const key = symbolKey(symbol);
  const bySymbol = key ? builder.serviceByHelperKey.get(key) : undefined;
  if (bySymbol) return bySymbol;
  const byName = builder.servicesByHelperName.get(helperName) ?? [];
  return byName.length === 1 ? byName[0] : undefined;
}

/** The primitive factory call an initializer evaluates to, through `yield*`, `await` and parentheses. */
function primitiveFactoryOf(node: Node): CallExpression | undefined {
  let current: Node = node;
  for (;;) {
    if (
      Node.isYieldExpression(current) ||
      Node.isAwaitExpression(current) ||
      Node.isParenthesizedExpression(current)
    ) {
      const inner = current.getExpression();
      if (!inner) return undefined;
      current = inner;
      continue;
    }
    break;
  }
  return Node.isCallExpression(current) && primitiveFactoryName(current)
    ? current
    : undefined;
}

/** `add` for `cartLines.add(...)`; undefined for `cartLines()`. */
function firstMemberName(expression: Node): string | undefined {
  let current = expression;
  let member: string | undefined;
  while (Node.isPropertyAccessExpression(current)) {
    member = current.getName();
    current = current.getExpression();
  }
  return member;
}

/** The body of a method a primitive exposes (`add: function* (...) {}`), searched in its factory. */
function primitiveMemberDefinition(
  primitive: CallExpression,
  member: string,
): Node | undefined {
  for (const candidate of primitive.getDescendants()) {
    if (Node.isMethodDeclaration(candidate) && candidate.getName() === member)
      return candidate;
    if (
      Node.isPropertyAssignment(candidate) &&
      candidate.getName() === member
    ) {
      return candidate.getInitializer();
    }
  }
  return undefined;
}

function rootIdentifier(
  node: Node,
): import('./graph-ast.js').Identifier | undefined {
  let current = node;
  while (Node.isPropertyAccessExpression(current)) {
    current = current.getExpression();
  }
  return Node.isIdentifier(current) ? current : undefined;
}

function findComponentForCall(
  builder: GraphBuilder,
  call: CallExpression,
): ComponentInfo | undefined {
  const expression = call.getExpression();
  if (!Node.isIdentifier(expression)) return undefined;
  const key = symbolKey(expression.getSymbol());
  if (key) return builder.componentByVariableKey.get(key);
  const byName =
    builder.componentsByVariableName.get(expression.getText()) ?? [];
  return byName.length === 1 ? byName[0] : undefined;
}

function findComponentForExpression(
  builder: GraphBuilder,
  node: Node | undefined,
): ComponentInfo | undefined {
  const expression = unwrapExpression(node);
  if (!expression || !Node.isIdentifier(expression)) return undefined;
  const key = symbolKey(expression.getSymbol());
  if (key) return builder.componentByVariableKey.get(key);
  const byName =
    builder.componentsByVariableName.get(expression.getText()) ?? [];
  return byName.length === 1 ? byName[0] : undefined;
}

function findComponentBoundService(
  component: ComponentInfo,
  call: CallExpression,
): ServiceInfo | undefined {
  const identifier = rootIdentifier(call.getExpression());
  return identifier ? component.bindings.get(identifier.getText()) : undefined;
}

function findBindingElement(
  node: Node | undefined,
  helperName: string,
): import('./graph-ast.js').BindingElement | undefined {
  if (!node || !Node.isObjectBindingPattern(node)) return undefined;
  return node.getElements().find((element) => {
    if (!Node.isBindingElement(element)) return false;
    return (
      element.getNameNode().getText() === helperName ||
      element.getPropertyNameNode()?.getText() === helperName
    );
  });
}

function findBindingNameNode(
  node: Node | undefined,
  name: string,
): Node | undefined {
  if (!node) return undefined;
  if (Node.isIdentifier(node))
    return node.getText() === name ? node : undefined;
  if (!Node.isObjectBindingPattern(node) && !Node.isArrayBindingPattern(node)) {
    return undefined;
  }
  for (const element of node.getElements()) {
    if (!Node.isBindingElement(element)) continue;
    const match = findBindingNameNode(element.getNameNode(), name);
    if (match) return match;
  }
  return undefined;
}

function symbolKey(
  symbol: import('./graph-ast.js').Symbol | undefined,
): string | undefined {
  if (!symbol) return undefined;
  const resolved = symbol.getAliasedSymbol() ?? symbol;
  const declaration =
    resolved.getDeclarations()[0] ?? symbol.getDeclarations()[0];
  return declaration
    ? `${declaration.getSourceFile().getFilePath()}:${declaration.getStart()}`
    : `symbol:${resolved.getFullyQualifiedName()}`;
}

function propertyAccessChain(
  access: PropertyAccessExpression,
): string[] | undefined {
  const parts: string[] = [access.getName()];
  let expression = access.getExpression();
  while (Node.isPropertyAccessExpression(expression)) {
    parts.unshift(expression.getName());
    expression = expression.getExpression();
  }
  return Node.isIdentifier(expression)
    ? [expression.getText(), ...parts]
    : undefined;
}

/**
 * The chain of a reactive read. `(yield* View()).machine.step` reads the same
 * member as `View.machine.step`, so both give `['View', 'machine', 'step']`.
 */
function reactiveAccessChain(
  builder: GraphBuilder,
  access: PropertyAccessExpression,
): string[] | undefined {
  const chain = propertyAccessChain(access);
  if (chain) return chain;
  const helper = yieldedServiceHelper(builder, access);
  if (!helper) return undefined;
  const members: string[] = [];
  let current: Node = access;
  while (Node.isPropertyAccessExpression(current)) {
    members.unshift(current.getName());
    current = current.getExpression();
  }
  return [helper.getText(), ...members];
}

/** `View` in `(yield* View()).machine.step`, when `View` reads a service. */
function yieldedServiceHelper(
  builder: GraphBuilder,
  access: Node,
): import('./graph-ast.js').Identifier | undefined {
  let current = access;
  while (Node.isPropertyAccessExpression(current)) {
    current = current.getExpression();
  }
  if (current === access || !Node.isParenthesizedExpression(current)) {
    return undefined;
  }
  const read = current.getExpression();
  if (!Node.isYieldExpression(read)) return undefined;
  const call = read.getExpression();
  if (!Node.isCallExpression(call)) return undefined;
  const helper = call.getExpression();
  if (!Node.isIdentifier(helper)) return undefined;
  const key = symbolKey(helper.getSymbol());
  return key && builder.serviceByHelperKey.has(key) ? helper : undefined;
}

function findDynamicImportSpecifiers(node: Node): string[] {
  return descendantsOfKind(node, SyntaxKind.CallExpression)
    .filter((call) => call.getExpression().getText() === 'import')
    .map((call) => getStringArgument(call, 0))
    .filter((value): value is string => value !== undefined);
}

function findDynamicImportExportNames(
  node: Node,
  specifier: string,
): string[] | undefined {
  const importCall = descendantsOfKind(node, SyntaxKind.CallExpression).find(
    (call) =>
      call.getExpression().getText() === 'import' &&
      getStringArgument(call, 0) === specifier,
  );
  if (!importCall) return undefined;

  let current: Node = importCall;
  for (let depth = 0; depth < 8; depth += 1) {
    const parent = current.getParent();
    if (!parent) return undefined;
    if (
      Node.isCallExpression(parent) &&
      parent.getExpression().getText() === 'withRetry'
    ) {
      current = parent;
      continue;
    }
    if (
      Node.isPropertyAccessExpression(parent) &&
      parent.getName() === 'then'
    ) {
      const thenCall = parent.getParent();
      return thenCall && Node.isCallExpression(thenCall)
        ? extractDynamicImportExportNames(thenCall)
        : undefined;
    }
    return undefined;
  }
  return undefined;
}

function extractDynamicImportExportNames(
  call: CallExpression,
): string[] | undefined {
  const callback = call.getArguments()[0];
  if (
    !callback ||
    (!Node.isArrowFunction(callback) && !Node.isFunctionExpression(callback))
  ) {
    return undefined;
  }
  const parameter = callback.getParameters()[0];
  const body = callback.getBody();
  if (!parameter || !body || !Node.isExpression(body)) return undefined;

  const bindingPattern = parameter.getNameNode();
  if (Node.isObjectBindingPattern(bindingPattern) && Node.isIdentifier(body)) {
    const binding = bindingPattern
      .getElements()
      .find(
        (element) =>
          Node.isBindingElement(element) &&
          element.getNameNode().getText() === body.getText(),
      );
    if (binding && Node.isBindingElement(binding)) {
      return [binding.getPropertyNameNode()?.getText() ?? body.getText()];
    }
  }

  if (Node.isPropertyAccessExpression(body)) {
    const root = rootIdentifier(body.getExpression());
    if (root && root.getText() === parameter.getName()) {
      return [body.getName()];
    }
  }
  return undefined;
}

function componentExportNames(component: ComponentInfo): string[] {
  const declaration = component.call.getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  if (!declaration) return [];
  return [...component.call.getSourceFile().getExportedDeclarations()]
    .filter(([, declarations]) =>
      declarations.some(
        (candidate) => candidate.getStart() === declaration.getStart(),
      ),
    )
    .map(([name]) => name);
}

function resolveImportedSource(
  sourceFile: SourceFile,
  specifier: string,
  project: Project,
): SourceFile | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const base = resolve(sourceFile.getDirectoryPath(), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
  ];
  return candidates
    .map((candidate) => project.getSourceFile(candidate))
    .find((candidate): candidate is SourceFile => candidate !== undefined);
}

/* -------------------------------------------------------------------------
 * Stable identity
 *
 * A node id used to end in the line its call sits on, so moving a block three
 * lines down renamed every node under it. Anything that keys off an id — an
 * attestation ledger above all — is worthless under that rule: every commit
 * would invalidate the whole register.
 *
 * The replacement is `file#owner/name/ordinal`. The owner is the chain of
 * declaration names the call is nested in, the name is what the call is
 * called, and the ordinal only ever separates two siblings that agree on both.
 * The line survives on the node as metadata, and is never hashed.
 * ------------------------------------------------------------------------- */

type StableFamily =
  | 'primitive'
  | 'source'
  | 'component'
  | 'template-element'
  | 'styled-element'
  | 'unique'
  | 'route-check';

/**
 * Per file, per family, the sorted start offsets of every call sharing a key.
 *
 * Built in one pass over the file the first time a family is asked for, so an
 * ordinal never depends on the order the graph happened to visit nodes in.
 */
const STABLE_INDEX = new WeakMap<
  SourceFile,
  Map<StableFamily, Map<string, number[]>>
>();

/** The chain of declaration names a node is nested in, outermost first. */
function stableOwnerPath(node: Node): string {
  const parts: string[] = [];
  let current: Node | undefined = node.getParent();
  while (current) {
    const segment = stableOwnerSegment(current);
    if (segment) parts.push(segment);
    current = current.getParent();
  }
  return parts.reverse().join('/');
}

function stableOwnerSegment(node: Node): string | undefined {
  if (Node.isVariableDeclaration(node)) {
    const name = node.getNameNode();
    return Node.isIdentifier(name) ? name.getText() : undefined;
  }
  if (Node.isFunctionDeclaration(node) || Node.isClassDeclaration(node)) {
    return node.getName();
  }
  if (
    Node.isMethodDeclaration(node) ||
    Node.isPropertyDeclaration(node) ||
    Node.isPropertyAssignment(node)
  ) {
    return node.getName();
  }
  if (Node.isCallExpression(node)) {
    const callee = node.getExpression();
    if (!Node.isIdentifier(callee)) return undefined;
    const label = getStringArgument(node, 0);
    // One segment for both factories: a component that gains a type parameter
    // keeps the ids of what it declares, and so its attestations.
    const factory = isComponentDeclarationCallee(callee.getText())
      ? 'craftComponent'
      : callee.getText();
    return label ? `${factory}(${label})` : `${factory}()`;
  }
  return undefined;
}

/**
 * The key two nodes must share before an ordinal is needed to tell them apart.
 *
 * Deliberately computed from the AST alone: the index pass and the lookup have
 * to agree, and the index pass knows nothing of what the caller intends to
 * label the node.
 */
function stableFamilyKey(
  family: StableFamily,
  call: CallExpression,
): string | undefined {
  const owner = stableOwnerPath(call);
  const callee = call.getExpression().getText();
  switch (family) {
    case 'primitive': {
      const primitive = primitiveFactoryName(call) ?? primitiveName(call);
      if (!primitive) return `${owner}/call:${callee}`;
      const name =
        getStringArgument(call, 0) ?? primitiveUsageName(call) ?? primitive;
      return `${owner}/${primitive}:${name}`;
    }
    case 'source': {
      const creator = sourceCreatorOf(call);
      if (!creator) return undefined;
      return `${owner}/${creator}:${getStringArgument(call, 0) ?? creator}`;
    }
    case 'component':
      return isComponentDeclarationCallee(callee)
        ? `${owner}/craftComponent`
        : undefined;
    case 'template-element': {
      const parsed = parseCraftHyperscript(call);
      if (!parsed || !isInteractiveElement(parsed)) return undefined;
      return `${owner}/${parsed.tag}:${parsed.name ?? '(unnamed)'}`;
    }
    // Its own family, and not a widening of the one above: the interactive
    // family must keep indexing only interactive calls, or every existing
    // `template-element` id would shift the moment a `div` is added beside it.
    case 'styled-element': {
      const parsed = parseCraftHyperscript(call);
      if (!parsed) return undefined;
      return `${owner}/${parsed.tag}:${parsed.name ?? '(unnamed)'}`;
    }
    case 'unique':
      return callee === 'craftUnique' ? `${owner}/craftUnique` : undefined;
    case 'route-check':
      return callee === 'assertExhaustiveRouteExceptions'
        ? `${owner}/assertExhaustiveRouteExceptions`
        : undefined;
  }
}

function stableOrdinal(
  family: StableFamily,
  call: CallExpression,
  key: string,
): number {
  const sourceFile = call.getSourceFile();
  let families = STABLE_INDEX.get(sourceFile);
  if (!families) {
    families = new Map();
    STABLE_INDEX.set(sourceFile, families);
  }
  let buckets = families.get(family);
  if (!buckets) {
    buckets = new Map<string, number[]>();
    for (const candidate of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      const candidateKey = stableFamilyKey(family, candidate);
      if (candidateKey === undefined) continue;
      const bucket = buckets.get(candidateKey);
      if (bucket) bucket.push(candidate.getStart());
      else buckets.set(candidateKey, [candidate.getStart()]);
    }
    for (const bucket of buckets.values()) {
      bucket.sort((left, right) => left - right);
    }
    families.set(family, buckets);
  }
  const index = buckets.get(key)?.indexOf(call.getStart()) ?? -1;
  return index < 0 ? 0 : index;
}

/** `file#owner/name/ordinal`, with the kind kept in front for readability. */
export function stableNodeId(
  kind: string,
  family: StableFamily,
  call: CallExpression,
  suffix?: string,
): string {
  const key = stableFamilyKey(family, call);
  const filePath = call.getSourceFile().getFilePath();
  const tail = suffix === undefined ? '' : `!${suffix}`;
  if (key === undefined) {
    // Nothing in the family recognises this call: fall back to the owner path,
    // which is still line-free.
    const callee = call.getExpression().getText();
    return `${kind}:${filePath}#${stableOwnerPath(call)}/${callee}/0${tail}`;
  }
  return `${kind}:${filePath}#${key}/${stableOrdinal(family, call, key)}${tail}`;
}

/**
 * The id of the primitive node a call stands for.
 *
 * `primitive` is threaded through because a few collectors label a call with a
 * primitive name the AST does not derive; the override lands in the id's tail
 * rather than in its key, so the ordinal is always read from an index entry
 * that exists.
 */
function stablePrimitiveId(call: CallExpression, primitive?: string): string {
  const derived = primitiveFactoryName(call) ?? primitiveName(call);
  const suffix =
    primitive !== undefined && primitive !== derived ? primitive : undefined;
  return stableNodeId('primitive', 'primitive', call, suffix);
}

/**
 * What names an anonymous `craftComponent` once its line is gone.
 *
 * The declaration it is assigned to when there is one — which is the name a
 * reader would use anyway — and the ordinal otherwise.
 */
function anonymousComponentSuffix(call: CallExpression): string {
  const owner = stableOwnerPath(call);
  if (owner) return owner;
  const key = stableFamilyKey('component', call);
  return `#${key === undefined ? 0 : stableOrdinal('component', call, key)}`;
}

/** Hash of a declaration's own text, leading trivia excluded. */
function hashSourceRange(node: Node): string {
  return createHash('sha256').update(node.getText()).digest('hex').slice(0, 16);
}

/**
 * Registers a node, optionally recording the source range it stands for.
 *
 * The range is attached here rather than at each collector so a node
 * discovered twice — once with its declaration in hand, once without — still
 * ends up carrying a hash.
 */
function addNode(
  builder: GraphBuilder,
  node: DependencyGraphNode,
  source?: Node,
): DependencyGraphNode {
  const span: Partial<DependencyGraphNode> = source
    ? {
        endLine: source.getEndLineNumber(),
        sourceHash: hashSourceRange(source),
      }
    : {};
  const existing = builder.nodes.get(node.id);
  if (existing) {
    if (existing.kind !== node.kind || existing.label !== node.label) {
      throw new Error(
        `Dependency graph node identity collision for "${node.id}": ${existing.kind}/${existing.label} versus ${node.kind}/${node.label}.`,
      );
    }
    if (existing.sourceHash === undefined && source) {
      Object.assign(existing, span);
      recordSourceSpan(builder, existing.id, source);
    }
    return existing;
  }
  const created = { ...node, ...span };
  builder.nodes.set(created.id, created);
  if (source) recordSourceSpan(builder, created.id, source);
  return created;
}

function recordSourceSpan(
  builder: GraphBuilder,
  id: string,
  source: Node,
): void {
  builder.spans.set(id, {
    filePath: source.getSourceFile().getFilePath(),
    start: source.getStart(),
    end: source.getEnd(),
    startLine: source.getStartLineNumber(),
    endLine: source.getEndLineNumber(),
  });
  builder.docSources.set(id, {
    ...declarationDocOf(source),
    filePath: source.getSourceFile().getFilePath(),
    end: source.getEnd(),
  });
}

function mergeCollectorContribution(
  builder: GraphBuilder,
  collectorName: string,
  contribution: DependencyGraphContribution,
): void {
  for (const node of contribution.nodes ?? []) {
    if (!node.id || !node.kind || !node.label) {
      throw new Error(
        `Dependency graph collector "${collectorName}" returned a node without id, kind, or label.`,
      );
    }
    const existing = builder.nodes.get(node.id);
    if (
      existing &&
      (existing.kind !== node.kind || existing.label !== node.label)
    ) {
      throw new Error(
        `Dependency graph collector "${collectorName}" redefined node "${node.id}" with a different identity.`,
      );
    }
    addNode(builder, node);
  }

  for (const edge of contribution.edges ?? []) {
    if (!edge.from || !edge.to || !edge.kind) {
      throw new Error(
        `Dependency graph collector "${collectorName}" returned a relation without from, to, or kind.`,
      );
    }
    if (!builder.nodes.has(edge.from) || !builder.nodes.has(edge.to)) {
      throw new Error(
        `Dependency graph collector "${collectorName}" returned relation "${edge.from} -[${edge.kind}]-> ${edge.to}" with an unknown endpoint.`,
      );
    }
    addEdge(
      builder,
      edge.from,
      edge.to,
      edge.kind,
      edge.evidence,
      edge.details,
      edge.proof,
    );
  }

  for (const diagnostic of contribution.diagnostics ?? []) {
    builder.diagnostics.push({
      ...diagnostic,
      code: `${collectorName}/${diagnostic.code}`,
    });
  }
}

// ---------------------------------------------------------------------------
// Fold the data-flow contribution into the graph.
// ---------------------------------------------------------------------------
function foldDataFlowGraph(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  const dataFlow = collectDataFlowGraph(sourceFiles);
  for (const node of dataFlow.nodes) addNode(builder, node);
  for (const edge of dataFlow.edges) {
    addEdge(
      builder,
      edge.from,
      edge.to,
      edge.kind,
      edge.evidence,
      edge.details,
      edge.proof,
    );
  }
}

type ServerFunctionPart = {
  readonly kind:
    | 'server-function-contract'
    | 'server-function-client'
    | 'server-function-server';
  readonly sourceFile: SourceFile;
  readonly family: string;
  readonly id?: string;
  readonly exposure?: string;
  readonly declaresClientContext?: boolean;
  readonly contractFamily?: string;
  readonly clientDefinitionFile?: string;
  readonly usesCraftUnique?: boolean;
  readonly clientIdentityStatic?: boolean;
  readonly runtimeServerImports?: readonly string[];
  readonly runtimeClientImports?: readonly string[];
  readonly runtimeMiddlewareImports?: readonly string[];
  readonly runtimeClientMiddlewareImports?: readonly string[];
  readonly importsServerOnly?: readonly string[];
  readonly middlewareUses?: readonly string[];
};

/**
 * Records server-function boundaries from source naming and the small public
 * API. This deliberately runs on source files, not emitted bundles: the
 * architecture check must be able to reject a bad boundary before production
 * build transforms anything.
 */
function collectServerFunctions(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  const parts: ServerFunctionPart[] = [];
  const byPath = new Map(sourceFiles.map((file) => [file.getFilePath(), file]));

  for (const sourceFile of sourceFiles) {
    const baseName = sourceFile.getBaseName();
    const suffix = serverFunctionSuffix(baseName);
    if (!suffix) continue;
    const family = sourceFile.getFilePath().slice(0, -suffix.length);
    const imports = serverFunctionImports(sourceFile, byPath);
    if (suffix === '.fn-contract.ts') {
      const contract = findServerFunctionContract(sourceFile);
      parts.push({
        kind: 'server-function-contract',
        sourceFile,
        family,
        id: contract?.id,
        exposure: contract?.exposure,
        importsServerOnly: imports.serverOnly,
      });
    } else if (suffix === '.fn-client.ts') {
      const clientContract = findClientContractFamily(sourceFile, byPath);
      parts.push({
        kind: 'server-function-client',
        sourceFile,
        family,
        id: clientContract?.id,
        contractFamily: clientContract?.family,
        clientDefinitionFile: clientContract?.definitionFile,
        usesCraftUnique: clientContract?.usesCraftUnique,
        clientIdentityStatic: clientContract?.identityStatic,
        runtimeServerImports: imports.server,
        runtimeClientImports: imports.client,
        runtimeMiddlewareImports: imports.middleware,
      });
    } else {
      const server = findServerFunction(sourceFile, byPath);
      parts.push({
        kind: 'server-function-server',
        sourceFile,
        family,
        id: server?.id,
        exposure: server?.exposure,
        declaresClientContext: server?.declaresClientContext,
        contractFamily: server?.contractFamily,
        runtimeClientImports: imports.client,
        runtimeClientMiddlewareImports: imports.clientMiddleware,
        middlewareUses: server?.middlewareUses,
      });
    }
  }

  const families = new Map<string, ServerFunctionPart[]>();
  for (const part of parts) {
    const entries = families.get(part.family) ?? [];
    entries.push(part);
    families.set(part.family, entries);
  }

  for (const [family, familyParts] of families) {
    const id = familyParts.find((part) => part.id)?.id;
    const familyNode = addNode(builder, {
      id: `server-function-family:${family}`,
      kind: 'server-function-family',
      label: id ?? relative(builder.rootDir, family),
      filePath: familyParts[0]?.sourceFile.getFilePath(),
      line: familyParts[0]?.sourceFile.getLineAndColumnAtPos(0).line,
      details: {
        family: relative(builder.rootDir, family),
        ...(id === undefined ? {} : { serverFunctionId: id }),
      },
    });

    for (const part of familyParts) {
      const node = addNode(
        builder,
        {
          id: `server-function-part:${part.kind}:${part.sourceFile.getFilePath()}`,
          kind: part.kind,
          label: id ?? part.id ?? relative(builder.rootDir, family),
          filePath: part.sourceFile.getFilePath(),
          line: part.sourceFile.getLineAndColumnAtPos(0).line,
          details: {
            family: relative(builder.rootDir, family),
            ...(part.id === undefined ? {} : { serverFunctionId: part.id }),
            ...(part.exposure === undefined ? {} : { exposure: part.exposure }),
            ...(part.declaresClientContext === undefined
              ? {}
              : { declaresClientContext: part.declaresClientContext }),
            ...(part.contractFamily === undefined
              ? {}
              : {
                  contractFamily: relative(
                    builder.rootDir,
                    part.contractFamily,
                  ),
                }),
            ...(part.clientDefinitionFile === undefined
              ? {}
              : {
                  clientDefinitionFile: relative(
                    builder.rootDir,
                    part.clientDefinitionFile,
                  ),
                }),
            ...(part.usesCraftUnique === undefined
              ? {}
              : { usesCraftUnique: part.usesCraftUnique }),
            ...(part.clientIdentityStatic === undefined
              ? {}
              : { clientIdentityStatic: part.clientIdentityStatic }),
            ...(part.runtimeServerImports?.length
              ? {
                  runtimeServerImports: part.runtimeServerImports.map((file) =>
                    relative(builder.rootDir, file),
                  ),
                }
              : {}),
            ...(part.runtimeClientImports?.length
              ? {
                  runtimeClientImports: part.runtimeClientImports.map((file) =>
                    relative(builder.rootDir, file),
                  ),
                }
              : {}),
            ...(part.importsServerOnly?.length
              ? {
                  importsServerOnly: part.importsServerOnly.map((file) =>
                    relative(builder.rootDir, file),
                  ),
                }
              : {}),
            ...(part.runtimeMiddlewareImports?.length
              ? {
                  runtimeMiddlewareImports: part.runtimeMiddlewareImports.map(
                    (file) => relative(builder.rootDir, file),
                  ),
                }
              : {}),
            ...(part.runtimeClientMiddlewareImports?.length
              ? {
                  runtimeClientMiddlewareImports:
                    part.runtimeClientMiddlewareImports.map((file) =>
                      relative(builder.rootDir, file),
                    ),
                }
              : {}),
            ...(part.middlewareUses?.length
              ? { middlewareUses: [...part.middlewareUses] }
              : {}),
          },
        },
        part.sourceFile,
      );
      addEdge(builder, familyNode.id, node.id, 'contains', 'ast');

      for (const imported of part.runtimeServerImports ?? []) {
        addEdge(
          builder,
          node.id,
          `server-function-part:server-function-server:${imported}`,
          'depends-on',
          'ast',
          {
            boundary: 'client-imports-server',
          },
        );
      }
      for (const imported of part.runtimeClientImports ?? []) {
        addEdge(
          builder,
          node.id,
          `server-function-part:server-function-client:${imported}`,
          'depends-on',
          'ast',
          {
            boundary: 'server-imports-client',
          },
        );
      }
    }
  }

  for (const sourceFile of sourceFiles) {
    if (serverFunctionSuffix(sourceFile.getBaseName())) continue;
    if (
      declaresApi(sourceFile, 'serverFunction') ||
      declaresApi(sourceFile, 'portableServerFunction')
    )
      continue;
    const declarations = descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    ).filter((call) => {
      const name = call.getExpression().getText();
      return name === 'serverFunction' || name === 'portableServerFunction';
    });
    const found = declarations.map((call) => {
      const id = call
        .getArguments()[0]
        ?.asKind(SyntaxKind.StringLiteral)
        ?.getLiteralValue();
      const options = call
        .getArguments()[2]
        ?.asKind(SyntaxKind.ObjectLiteralExpression);
      return {
        id,
        exposure: getStringProperty(options, 'exposure') ?? 'server',
        line: sourceFile.getLineAndColumnAtPos(call.getStart()).line,
      };
    });
    if (found.length === 0) {
      const single = findServerFunction(sourceFile, byPath);
      if (single)
        found.push({
          id: single.id,
          exposure: single.exposure ?? 'server',
          line: sourceFile.getLineAndColumnAtPos(0).line,
        });
    }
    for (const [index, boundary] of found.entries()) {
      addNode(builder, {
        id: `server-function-misnamed:${sourceFile.getFilePath()}:${boundary.line}:${index}`,
        kind: 'server-function-misnamed',
        label:
          boundary.id ?? relative(builder.rootDir, sourceFile.getFilePath()),
        filePath: sourceFile.getFilePath(),
        line: boundary.line,
        details: {
          ...(boundary.id === undefined
            ? {}
            : { serverFunctionId: boundary.id }),
          ...(boundary.exposure === undefined
            ? {}
            : { exposure: boundary.exposure }),
        },
      });
    }
  }
}

/**
 * Remonte une chaîne d'appels `a(...).b(...).c(...)` depuis l'appel racine et
 * renvoie les identifiants passés en premier argument à `.<method>(...)`.
 */
/**
 * Comme `chainedCallArguments`, mais pour un `.pipe(a, b, c)` : la composition
 * est variadique, et seuls les arguments nommés désignent une brique du graphe
 * — `mapContext(...)` ou `requireServerPermission(...)` n'en sont pas.
 */
function chainedCallIdentifierArguments(
  call: CallExpression,
  method: string,
): string[] {
  const names: string[] = [];
  let current: Node = call;
  for (;;) {
    const access = current.getParentIfKind(SyntaxKind.PropertyAccessExpression);
    if (!access) break;
    const outer = access.getParentIfKind(SyntaxKind.CallExpression);
    if (!outer) break;
    if (access.getName() === method) {
      for (const argument of outer.getArguments()) {
        const identifier = argument.asKind(SyntaxKind.Identifier);
        if (identifier) names.push(identifier.getText());
      }
    }
    current = outer;
  }
  return names;
}

function chainedCallArguments(call: CallExpression, method: string): string[] {
  const names: string[] = [];
  let current: Node = call;
  for (;;) {
    const access = current.getParentIfKind(SyntaxKind.PropertyAccessExpression);
    if (!access) break;
    const outer = access.getParentIfKind(SyntaxKind.CallExpression);
    if (!outer) break;
    if (access.getName() === method) {
      const argument = outer.getArguments()[0]?.asKind(SyntaxKind.Identifier);
      if (argument) names.push(argument.getText());
    }
    current = outer;
  }
  return names;
}

/**
 * Vrai quand le fichier *définit* l'API plutôt que de l'utiliser — le module du
 * framework lui-même. Sans ce garde-fou, une analyse dont le programme inclut
 * les sources de `@craft-ts/core` signalerait la définition de `serverFunction`
 * comme une server function mal nommée.
 */
function declaresApi(sourceFile: SourceFile, name: string): boolean {
  const declaration = sourceFile.getFunction(name);
  if (
    declaration &&
    !declaration.hasDeclareKeyword() &&
    declaration.isExported()
  ) {
    return true;
  }
  const variable = sourceFile.getVariableDeclaration(name);
  return (
    variable !== undefined &&
    variable.isExported() &&
    variable.getVariableStatement()?.hasDeclareKeyword() !== true
  );
}

/** Noms des méthodes chaînées après l'appel racine, dans l'ordre rencontré. */
function chainedCallMethods(call: CallExpression): string[] {
  const names: string[] = [];
  let current: Node = call;
  for (;;) {
    const access = current.getParentIfKind(SyntaxKind.PropertyAccessExpression);
    if (!access) break;
    const outer = access.getParentIfKind(SyntaxKind.CallExpression);
    if (!outer) break;
    names.push(access.getName());
    current = outer;
  }
  return names;
}

/**
 * Clés d'objet passées à `.<method>(...)`, à travers un éventuel
 * `Schema.Struct({ ... })`. Best-effort et assumé comme tel : c'est ce qui
 * alimente le diagnostic heuristique de contexte client inutilisé.
 */
function chainedCallObjectKeys(call: CallExpression, method: string): string[] {
  const keys: string[] = [];
  let current: Node = call;
  for (;;) {
    const access = current.getParentIfKind(SyntaxKind.PropertyAccessExpression);
    if (!access) break;
    const outer = access.getParentIfKind(SyntaxKind.CallExpression);
    if (!outer) break;
    if (access.getName() === method) {
      const argument = outer.getArguments()[0];
      const literals = [
        ...(argument?.asKind(SyntaxKind.ObjectLiteralExpression)
          ? [argument.asKindOrThrow(SyntaxKind.ObjectLiteralExpression)]
          : []),
        ...(argument
          ? descendantsOfKind(argument, SyntaxKind.ObjectLiteralExpression)
          : []),
      ];
      for (const literal of literals) {
        for (const property of literal.getProperties()) {
          const name = property
            .asKind(SyntaxKind.PropertyAssignment)
            ?.getName();
          if (name) keys.push(name.replace(/^['"]|['"]$/g, ''));
        }
      }
    }
    current = outer;
  }
  return keys;
}

type ServerFunctionMiddlewarePart = {
  readonly sourceFile: SourceFile;
  readonly variableName: string;
  readonly declaration: VariableDeclaration;
  readonly id?: string;
  readonly uses: readonly string[];
  readonly line: number;
  /** Terminal de la chaîne : `.server(...)`, `.client(...)`, ou aucun. */
  readonly terminal?: 'server' | 'client';
  /** Clés déclarées par `.provides(Schema.Struct({ ... }))`, best-effort. */
  readonly providesKeys: readonly string[];
  /** Comment cette brique se compose : `.use(...)` historique, ou `.pipe(...)`. */
  readonly composition?: 'use' | 'pipe';
};

/**
 * Records server-function middleware declared with `craftMiddleware(...)`,
 * `portableServerMiddleware(...)`, or `serverLayer(...)`, plus
 * the `.use(...)` edges between them and towards the server functions that
 * declare them. Like the server-function boundaries above, this reads source
 * files so a bad boundary fails before any bundle transform.
 */
function collectServerFunctionMiddlewares(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  const byPath = new Map(sourceFiles.map((file) => [file.getFilePath(), file]));
  const registry = new Map<string, ServerFunctionMiddlewarePart>();

  for (const sourceFile of sourceFiles) {
    if (
      declaresApi(sourceFile, 'craftMiddleware') ||
      declaresApi(sourceFile, 'portableServerMiddleware') ||
      declaresApi(sourceFile, 'serverLayer')
    )
      continue;
    const isMiddlewareFile = isServerMiddlewareFile(sourceFile.getBaseName());
    for (const part of findCraftMiddlewares(sourceFile)) {
      // Un `.client(...)` appartient à l'autre famille : il est modélisé par
      // `collectClientFunctionMiddlewares`, pas ici.
      if (part.terminal === 'client') continue;
      if (!isMiddlewareFile) {
        addNode(
          builder,
          {
            id: `server-function-middleware-misnamed:${sourceFile.getFilePath()}#${part.variableName}`,
            kind: 'server-function-middleware-misnamed',
            label: part.id ?? part.variableName,
            filePath: sourceFile.getFilePath(),
            line: part.line,
            details: {
              ...(part.id === undefined ? {} : { middlewareId: part.id }),
              middlewareName: part.variableName,
            },
          },
          part.declaration,
        );
        continue;
      }
      registry.set(
        middlewareKey(sourceFile.getFilePath(), part.variableName),
        part,
      );
    }
  }

  for (const part of registry.values()) {
    const clientMiddlewareImports = serverFunctionImports(
      part.sourceFile,
      byPath,
    ).clientMiddleware;
    addNode(
      builder,
      {
        id: middlewareNodeId(part.sourceFile.getFilePath(), part.variableName),
        kind: 'server-function-middleware',
        label: part.id ?? part.variableName,
        filePath: part.sourceFile.getFilePath(),
        line: part.line,
        details: {
          ...(part.id === undefined ? {} : { middlewareId: part.id }),
          middlewareName: part.variableName,
          composition: part.composition ?? 'use',
          ...(builder.middlewareCapabilities[part.id ?? part.variableName]
            ? {
                protects:
                  builder.middlewareCapabilities[part.id ?? part.variableName],
              }
            : {}),
          ...(clientMiddlewareImports.length
            ? {
                runtimeClientMiddlewareImports: clientMiddlewareImports.map(
                  (file) => relative(builder.rootDir, file),
                ),
              }
            : {}),
        },
      },
      part.declaration,
    );
  }

  for (const part of registry.values()) {
    for (const used of part.uses) {
      const target = resolveMiddlewareReference(
        part.sourceFile,
        used,
        byPath,
        registry,
      );
      if (!target) continue;
      addEdge(
        builder,
        middlewareNodeId(part.sourceFile.getFilePath(), part.variableName),
        middlewareNodeId(target.sourceFile.getFilePath(), target.variableName),
        'depends-on',
        'ast',
        { boundary: 'middleware-uses' },
      );
    }
  }

  for (const sourceFile of sourceFiles) {
    if (!sourceFile.getBaseName().endsWith('.fn-serveur.ts')) continue;
    const server = findServerFunction(sourceFile, byPath);
    // Les deux compositions produisent la même arête — c'est la même
    // dépendance — mais le graphe garde de laquelle il s'agit : c'est ce qui
    // permet de vérifier qu'un exemple migré ne passe plus par `.use(...)`.
    const composed: readonly (readonly [string, 'use' | 'pipe'])[] = [
      ...(server?.middlewareUses ?? []).map((used) => [used, 'use'] as const),
      ...(server?.layerPipes ?? []).map((used) => [used, 'pipe'] as const),
    ];
    for (const [used, composition] of composed) {
      const target = resolveMiddlewareReference(
        sourceFile,
        used,
        byPath,
        registry,
      );
      if (!target) continue;
      addEdge(
        builder,
        `server-function-part:server-function-server:${sourceFile.getFilePath()}`,
        middlewareNodeId(target.sourceFile.getFilePath(), target.variableName),
        'depends-on',
        'ast',
        { boundary: 'middleware-uses', composition },
      );
    }
  }

  // Apps may declare several server functions in a regular `functions.ts`
  // file instead of using the split *.fn-* convention. Preserve those
  // boundaries as family nodes too, keyed by the public server-function id.
  for (const sourceFile of sourceFiles) {
    if (serverFunctionSuffix(sourceFile.getBaseName())) continue;
    for (const call of descendantsOfKind(
      sourceFile,
      SyntaxKind.CallExpression,
    )) {
      const callee = call.getExpression().getText();
      if (callee !== 'serverFunction' && callee !== 'portableServerFunction')
        continue;
      const id = getStringArgument(call, 0);
      if (!id) continue;
      if (
        [...builder.nodes.values()].some(
          (node) =>
            node.kind === 'server-function-family' &&
            node.details?.['serverFunctionId'] === id,
        )
      )
        continue;
      const family = `${sourceFile.getFilePath()}#${id}`;
      addNode(
        builder,
        {
          id: `server-function-family:${family}`,
          kind: 'server-function-family',
          label: id,
          filePath: sourceFile.getFilePath(),
          line: call.getStartLineNumber(),
          details: {
            family: relative(builder.rootDir, sourceFile.getFilePath()),
            serverFunctionId: id,
            declarationStyle: 'inline',
          },
        },
        call,
      );
    }
  }
}

/**
 * Jumeau client de `collectServerFunctionMiddlewares` : modélise les
 * `craftMiddleware(...).client(...)`, leurs arêtes `.use(...)`, et les façades
 * `*.fn-client.ts` qui les attachent via `.pipe(craftClientMiddleware(...))`.
 *
 * La règle de frontière est l'inverse de celle du serveur : un middleware
 * client ne doit jamais être importé au runtime par un module serveur.
 */
function collectClientFunctionMiddlewares(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  const byPath = new Map(sourceFiles.map((file) => [file.getFilePath(), file]));
  const registry = new Map<string, ServerFunctionMiddlewarePart>();

  for (const sourceFile of sourceFiles) {
    if (
      declaresApi(sourceFile, 'craftMiddleware') ||
      declaresApi(sourceFile, 'portableServerMiddleware') ||
      declaresApi(sourceFile, 'serverLayer')
    )
      continue;
    const isClientFile = declaresClientMiddleware(sourceFile.getBaseName());
    for (const part of findCraftMiddlewares(sourceFile, byPath)) {
      if (part.terminal !== 'client') continue;
      if (!isClientFile) {
        addNode(
          builder,
          {
            id: `client-function-middleware-misnamed:${sourceFile.getFilePath()}#${part.variableName}`,
            kind: 'client-function-middleware-misnamed',
            label: part.id ?? part.variableName,
            filePath: sourceFile.getFilePath(),
            line: part.line,
            details: {
              ...(part.id === undefined ? {} : { middlewareId: part.id }),
              middlewareName: part.variableName,
            },
          },
          part.declaration,
        );
        continue;
      }
      registry.set(
        middlewareKey(sourceFile.getFilePath(), part.variableName),
        part,
      );
    }
  }

  const serverReads = collectClientContextReads(sourceFiles);

  for (const part of registry.values()) {
    const unused = part.providesKeys.filter((key) => !serverReads.has(key));
    addNode(
      builder,
      {
        id: clientMiddlewareNodeId(
          part.sourceFile.getFilePath(),
          part.variableName,
        ),
        kind: 'client-function-middleware',
        label: part.id ?? part.variableName,
        filePath: part.sourceFile.getFilePath(),
        line: part.line,
        details: {
          ...(part.id === undefined ? {} : { middlewareId: part.id }),
          middlewareName: part.variableName,
          composition: part.composition ?? 'use',
          ...(builder.middlewareCapabilities[part.id ?? part.variableName]
            ? {
                protects:
                  builder.middlewareCapabilities[part.id ?? part.variableName],
              }
            : {}),
          ...(part.providesKeys.length
            ? { providesKeys: [...part.providesKeys] }
            : {}),
          ...(part.providesKeys.length > 0 &&
          unused.length === part.providesKeys.length
            ? { unusedClientContextKeys: unused }
            : {}),
        },
      },
      part.declaration,
    );
  }

  for (const part of registry.values()) {
    for (const used of part.uses) {
      const target = resolveMiddlewareReference(
        part.sourceFile,
        used,
        byPath,
        registry,
      );
      if (!target) continue;
      addEdge(
        builder,
        clientMiddlewareNodeId(
          part.sourceFile.getFilePath(),
          part.variableName,
        ),
        clientMiddlewareNodeId(
          target.sourceFile.getFilePath(),
          target.variableName,
        ),
        'depends-on',
        'ast',
        { boundary: 'client-middleware-uses' },
      );
    }
  }

  for (const sourceFile of sourceFiles) {
    if (!sourceFile.getBaseName().endsWith('.fn-client.ts')) continue;
    for (const used of findClientContextAttachments(sourceFile)) {
      const target = resolveMiddlewareReference(
        sourceFile,
        used,
        byPath,
        registry,
      );
      if (!target) continue;
      addEdge(
        builder,
        `server-function-part:server-function-client:${sourceFile.getFilePath()}`,
        clientMiddlewareNodeId(
          target.sourceFile.getFilePath(),
          target.variableName,
        ),
        'depends-on',
        'ast',
        { boundary: 'client-middleware-attached' },
      );
    }
  }
}

type HandshakePart = {
  readonly sourceFile: SourceFile;
  readonly variableName: string;
  readonly declaration: VariableDeclaration;
  readonly name?: string;
  readonly line: number;
};

/**
 * Modélise les `craftHandshake(...)` et, pour chacun, les fichiers qui le
 * référencent — classés par côté de la frontière d'après leur suffixe.
 *
 * C'est tout ce dont la règle a besoin : un handshake est tenu quand au moins
 * un module serveur et au moins un module client le référencent. Le contrôle
 * est **exact**, puisqu'il compare des identifiants et non des noms de clés
 * devinés dans l'AST.
 */
function collectHandshakes(
  builder: GraphBuilder,
  sourceFiles: readonly SourceFile[],
): void {
  const byPath = new Map(sourceFiles.map((file) => [file.getFilePath(), file]));
  const registry = new Map<string, HandshakePart>();

  for (const sourceFile of sourceFiles) {
    if (declaresApi(sourceFile, 'craftHandshake')) continue;
    for (const declaration of sourceFile.getVariableDeclarations()) {
      const initializer = declaration.getInitializer();
      if (!initializer) continue;
      const call = [
        ...(Node.isCallExpression(initializer) ? [initializer] : []),
        ...descendantsOfKind(initializer, SyntaxKind.CallExpression),
      ].find(
        (candidate) => candidate.getExpression().getText() === 'craftHandshake',
      );
      if (!call) continue;
      const name = call
        .getArguments()[0]
        ?.asKind(SyntaxKind.StringLiteral)
        ?.getLiteralValue();
      registry.set(
        handshakeKey(sourceFile.getFilePath(), declaration.getName()),
        {
          sourceFile,
          variableName: declaration.getName(),
          declaration,
          ...(name === undefined ? {} : { name }),
          line: declaration.getStartLineNumber(),
        },
      );
    }
  }

  const sides = new Map<
    HandshakePart,
    { server: string[]; client: string[] }
  >();
  for (const part of registry.values()) {
    sides.set(part, { server: [], client: [] });
  }

  for (const sourceFile of sourceFiles) {
    const side = handshakeSide(sourceFile.getBaseName());
    if (!side) continue;
    for (const part of referencedHandshakes(sourceFile, byPath, registry)) {
      sides
        .get(part)
        ?.[side].push(relative(builder.rootDir, sourceFile.getFilePath()));
    }
  }

  for (const [part, reached] of sides) {
    addNode(
      builder,
      {
        id: handshakeNodeId(part.sourceFile.getFilePath(), part.variableName),
        kind: 'handshake',
        label: part.name ?? part.variableName,
        filePath: part.sourceFile.getFilePath(),
        line: part.line,
        details: {
          ...(part.name === undefined
            ? { static: false }
            : { handshakeName: part.name }),
          handshakeVariable: part.variableName,
          ...(reached.server.length ? { serverSites: reached.server } : {}),
          ...(reached.client.length ? { clientSites: reached.client } : {}),
        },
      },
      part.declaration,
    );
  }
}

/**
 * Résout un identifiant vers le nom du `craftHandshake(...)` qu'il désigne,
 * déclaré localement ou importé. Autonome à dessein : l'identité des server
 * functions est collectée avant les handshakes.
 */
function resolveHandshakeName(
  sourceFile: SourceFile,
  name: string,
  byPath: ReadonlyMap<string, SourceFile>,
): string | undefined {
  const local = handshakeNameOfDeclaration(sourceFile, name);
  if (local !== undefined) return local;

  for (const declaration of sourceFile.getImportDeclarations()) {
    if (declaration.isTypeOnly()) continue;
    const named = declaration
      .getNamedImports()
      .find(
        (candidate) =>
          (candidate.getAliasNode()?.getText() ?? candidate.getName()) === name,
      );
    if (!named || named.isTypeOnly()) continue;
    const imported = resolveImportedSource(
      sourceFile,
      declaration.getModuleSpecifierValue(),
      sourceFile.getProject(),
    );
    if (!imported || !byPath.has(imported.getFilePath())) continue;
    const resolved = handshakeNameOfDeclaration(imported, named.getName());
    if (resolved !== undefined) return resolved;
  }
  return undefined;
}

function handshakeNameOfDeclaration(
  sourceFile: SourceFile,
  variableName: string,
): string | undefined {
  const initializer = sourceFile
    .getVariableDeclaration(variableName)
    ?.getInitializer();
  if (!initializer) return undefined;
  const call = [
    ...(Node.isCallExpression(initializer) ? [initializer] : []),
    ...descendantsOfKind(initializer, SyntaxKind.CallExpression),
  ].find(
    (candidate) => candidate.getExpression().getText() === 'craftHandshake',
  );
  return call
    ?.getArguments()[0]
    ?.asKind(SyntaxKind.StringLiteral)
    ?.getLiteralValue();
}

function handshakeKey(filePath: string, variableName: string): string {
  return `${filePath}#${variableName}`;
}

function handshakeNodeId(filePath: string, variableName: string): string {
  return `handshake:${handshakeKey(filePath, variableName)}`;
}

/** De quel côté de la frontière un fichier parle, d'après sa convention de nom. */
function handshakeSide(baseName: string): 'server' | 'client' | undefined {
  if (baseName.endsWith('.fn-serveur.ts') || isServerMiddlewareFile(baseName)) {
    return 'server';
  }
  if (baseName.endsWith('.fn-client.ts') || isClientMiddlewareFile(baseName)) {
    return 'client';
  }
  return undefined;
}

/** Les handshakes qu'un fichier référence, déclarés localement ou importés. */
function referencedHandshakes(
  sourceFile: SourceFile,
  byPath: ReadonlyMap<string, SourceFile>,
  registry: ReadonlyMap<string, HandshakePart>,
): HandshakePart[] {
  const found = new Set<HandshakePart>();

  for (const identifier of descendantsOfKind(
    sourceFile,
    SyntaxKind.Identifier,
  )) {
    const local = registry.get(
      handshakeKey(sourceFile.getFilePath(), identifier.getText()),
    );
    if (
      local &&
      identifier.getParent()?.getKind() !== SyntaxKind.VariableDeclaration
    ) {
      found.add(local);
    }
  }

  for (const declaration of sourceFile.getImportDeclarations()) {
    if (declaration.isTypeOnly()) continue;
    const imported = resolveImportedSource(
      sourceFile,
      declaration.getModuleSpecifierValue(),
      sourceFile.getProject(),
    );
    if (!imported || !byPath.has(imported.getFilePath())) continue;
    for (const named of declaration.getNamedImports()) {
      if (named.isTypeOnly()) continue;
      const part = registry.get(
        handshakeKey(imported.getFilePath(), named.getName()),
      );
      if (part) found.add(part);
    }
  }

  return [...found];
}

function clientMiddlewareNodeId(
  filePath: string,
  variableName: string,
): string {
  return `client-function-middleware:${middlewareKey(filePath, variableName)}`;
}

/**
 * Identifiants passés à `craftClientMiddleware(...)` dans une façade client.
 * Les arguments doivent être des identifiants statiques : une valeur construite
 * dynamiquement échappe au graphe, comme partout ailleurs dans cette analyse.
 */
function findClientContextAttachments(sourceFile: SourceFile): string[] {
  const names: string[] = [];
  for (const call of descendantsOfKind(sourceFile, SyntaxKind.CallExpression)) {
    if (call.getExpression().getText() !== 'craftClientMiddleware') continue;
    for (const argument of call.getArguments()) {
      const identifier = argument.asKind(SyntaxKind.Identifier);
      if (identifier) names.push(identifier.getText());
    }
  }
  return names;
}

/**
 * Clés du contexte client réellement lues côté serveur
 * (`context.clientContext.<clé>`), tous fichiers serveur confondus.
 *
 * Heuristique assumée : une lecture indirecte (déstructuration réexportée,
 * accès par variable) n'est pas vue. Le diagnostic qui s'en sert le dit.
 */
function collectClientContextReads(
  sourceFiles: readonly SourceFile[],
): Set<string> {
  const reads = new Set<string>();
  for (const sourceFile of sourceFiles) {
    const baseName = sourceFile.getBaseName();
    if (
      !baseName.endsWith('.fn-serveur.ts') &&
      !isServerMiddlewareFile(baseName)
    ) {
      continue;
    }
    for (const access of descendantsOfKind(
      sourceFile,
      SyntaxKind.PropertyAccessExpression,
    )) {
      if (!access.getExpression().getText().endsWith('clientContext')) continue;
      reads.add(access.getName());
    }
    for (const pattern of descendantsOfKind(
      sourceFile,
      SyntaxKind.ObjectBindingPattern,
    )) {
      const initializer = pattern
        .getParentIfKind(SyntaxKind.VariableDeclaration)
        ?.getInitializer();
      if (initializer?.getText().endsWith('clientContext') !== true) continue;
      for (const element of pattern.getElements()) {
        reads.add(
          element.getPropertyNameNode()?.getText() ?? element.getName(),
        );
      }
    }
  }
  return reads;
}

function middlewareKey(filePath: string, variableName: string): string {
  return `${filePath}#${variableName}`;
}

function middlewareNodeId(filePath: string, variableName: string): string {
  return `server-function-middleware:${middlewareKey(filePath, variableName)}`;
}

function findCraftMiddlewares(
  sourceFile: SourceFile,
  byPath?: ReadonlyMap<string, SourceFile>,
): ServerFunctionMiddlewarePart[] {
  const parts: ServerFunctionMiddlewarePart[] = [];
  for (const declaration of sourceFile.getVariableDeclarations()) {
    const initializer = declaration.getInitializer();
    if (!initializer) continue;
    const candidates = [
      ...(Node.isCallExpression(initializer) ? [initializer] : []),
      ...descendantsOfKind(initializer, SyntaxKind.CallExpression),
    ];
    // `craftHandshakeMiddleware(handshake, run)` est un middleware client
    // complet en une déclaration : son id et son schéma viennent du handshake.
    const handshakeCall = candidates.find(
      (candidate) =>
        candidate.getExpression().getText() === 'craftHandshakeMiddleware',
    );
    if (handshakeCall && byPath) {
      const reference = handshakeCall
        .getArguments()[0]
        ?.asKind(SyntaxKind.Identifier);
      const name = reference
        ? resolveHandshakeName(sourceFile, reference.getText(), byPath)
        : undefined;
      parts.push({
        sourceFile,
        variableName: declaration.getName(),
        declaration,
        ...(name === undefined ? {} : { id: name }),
        uses: [],
        line: declaration.getStartLineNumber(),
        terminal: 'client',
        providesKeys: [],
      });
      continue;
    }

    // `serverLayer(...)` compose un programme plutôt qu'un Effect, mais c'est
    // la même famille pour le graphe : mêmes règles d'id, de nommage de
    // fichier et de frontière client/serveur.
    const layerCall = candidates.find((candidate) =>
      ['serverLayer', 'serverLayerReading'].includes(
        candidate.getExpression().getText(),
      ),
    );
    if (layerCall) {
      // `serverLayerReading<Ctx>()('id', run)` : l'identifiant est porté par
      // l'appel extérieur, celui qui suit la curryfication.
      const idCall =
        layerCall.getExpression().getText() === 'serverLayerReading'
          ? layerCall.getParentIfKind(SyntaxKind.CallExpression)
          : layerCall;
      const layerId = idCall
        ?.getArguments()[0]
        ?.asKind(SyntaxKind.StringLiteral)
        ?.getLiteralValue();
      parts.push({
        sourceFile,
        variableName: declaration.getName(),
        declaration,
        ...(layerId === undefined ? {} : { id: layerId }),
        uses: [],
        line: declaration.getStartLineNumber(),
        terminal: 'server',
        providesKeys: [],
        composition: 'pipe',
      });
      continue;
    }

    const call = candidates.find((candidate) =>
      ['craftMiddleware', 'portableServerMiddleware'].includes(
        candidate.getExpression().getText(),
      ),
    );
    if (!call) continue;
    const id = call
      .getArguments()[0]
      ?.asKind(SyntaxKind.StringLiteral)
      ?.getLiteralValue();
    const methods = chainedCallMethods(call);
    const constructor = call.getExpression().getText();
    const terminal =
      constructor === 'portableServerMiddleware'
        ? ('server' as const)
        : methods.includes('client')
          ? ('client' as const)
          : methods.includes('server')
            ? ('server' as const)
            : undefined;
    parts.push({
      sourceFile,
      variableName: declaration.getName(),
      declaration,
      ...(id === undefined ? {} : { id }),
      uses: [
        ...chainedCallArguments(call, 'use'),
        ...chainedCallIdentifierArguments(call, 'pipe'),
      ],
      line: declaration.getStartLineNumber(),
      ...(terminal === undefined ? {} : { terminal }),
      providesKeys: chainedCallObjectKeys(call, 'provides'),
      composition: chainedCallIdentifierArguments(call, 'pipe').length
        ? 'pipe'
        : 'use',
    });
  }
  return parts;
}

/** Résout un identifiant de middleware, déclaré localement ou importé. */
function resolveMiddlewareReference(
  sourceFile: SourceFile,
  name: string,
  byPath: ReadonlyMap<string, SourceFile>,
  registry: ReadonlyMap<string, ServerFunctionMiddlewarePart>,
): ServerFunctionMiddlewarePart | undefined {
  const local = registry.get(middlewareKey(sourceFile.getFilePath(), name));
  if (local) return local;

  for (const declaration of sourceFile.getImportDeclarations()) {
    const named = declaration
      .getNamedImports()
      .find(
        (candidate) =>
          (candidate.getAliasNode()?.getText() ?? candidate.getName()) === name,
      );
    if (!named) continue;
    const imported = resolveImportedSource(
      sourceFile,
      declaration.getModuleSpecifierValue(),
      sourceFile.getProject(),
    );
    if (!imported || !byPath.has(imported.getFilePath())) continue;
    return registry.get(middlewareKey(imported.getFilePath(), named.getName()));
  }
  return undefined;
}

function serverFunctionSuffix(
  baseName: string,
): '.fn-contract.ts' | '.fn-client.ts' | '.fn-serveur.ts' | undefined {
  if (baseName.endsWith('.fn-contract.ts')) return '.fn-contract.ts';
  if (baseName.endsWith('.fn-client.ts')) return '.fn-client.ts';
  if (baseName.endsWith('.fn-serveur.ts')) return '.fn-serveur.ts';
  return undefined;
}

function serverFunctionImports(
  sourceFile: SourceFile,
  byPath: ReadonlyMap<string, SourceFile>,
): {
  server: string[];
  client: string[];
  serverOnly: string[];
  middleware: string[];
  clientMiddleware: string[];
} {
  const server: string[] = [];
  const client: string[] = [];
  const serverOnly: string[] = [];
  const middleware: string[] = [];
  const clientMiddleware: string[] = [];
  for (const declaration of sourceFile.getImportDeclarations()) {
    if (declaration.isTypeOnly()) continue;
    const imported = resolveImportedSource(
      sourceFile,
      declaration.getModuleSpecifierValue(),
      sourceFile.getProject(),
    );
    if (!imported || !byPath.has(imported.getFilePath())) continue;
    const suffix = serverFunctionSuffix(imported.getBaseName());
    if (suffix === '.fn-serveur.ts') server.push(imported.getFilePath());
    if (suffix === '.fn-client.ts') client.push(imported.getFilePath());
    if (imported.getBaseName().includes('.server.')) {
      serverOnly.push(imported.getFilePath());
    }
    if (isServerMiddlewareFile(imported.getBaseName())) {
      middleware.push(imported.getFilePath());
    }
    if (isClientMiddlewareFile(imported.getBaseName())) {
      clientMiddleware.push(imported.getFilePath());
    }
  }
  return { server, client, serverOnly, middleware, clientMiddleware };
}

function isServerMiddlewareFile(baseName: string): boolean {
  return baseName.endsWith('.mw-serveur.ts');
}

function isClientMiddlewareFile(baseName: string): boolean {
  return baseName.endsWith('.mw-client.ts');
}

/**
 * Où un `craftMiddleware(...).client(...)` a le droit de vivre.
 *
 * `*.mw-client.ts` pour ce qui est réutilisable, mais aussi `*.fn-client.ts` :
 * une façade est déjà un module purement navigateur, déjà tenue à l'écart du
 * bundle serveur par les règles de famille, et c'est là que le contexte
 * d'injection est disponible sans cérémonie. Interdire un middleware d'un seul
 * usage à côté de la façade qui l'utilise coûterait un fichier pour rien.
 */
function declaresClientMiddleware(baseName: string): boolean {
  return isClientMiddlewareFile(baseName) || baseName.endsWith('.fn-client.ts');
}

function findServerFunctionContract(
  sourceFile: SourceFile,
): { id?: string; exposure?: string } | undefined {
  const call = descendantsOfKind(sourceFile, SyntaxKind.CallExpression).find(
    (candidate) =>
      candidate.getExpression().getText() === 'serverFunctionContract',
  );
  const object = call
    ?.getArguments()[0]
    ?.asKind(SyntaxKind.ObjectLiteralExpression);
  if (!object) return undefined;
  return {
    id: getStringProperty(object, 'id'),
    exposure: getStringProperty(object, 'exposure'),
  };
}

function findServerFunction(
  sourceFile: SourceFile,
  byPath: ReadonlyMap<string, SourceFile>,
):
  | {
      id?: string;
      exposure?: string;
      declaresClientContext: boolean;
      contractFamily?: string;
      middlewareUses: readonly string[];
      /** Briques nommées passées à `.pipe(...)`, dans l'ordre déclaré. */
      layerPipes: readonly string[];
    }
  | undefined {
  const calls = descendantsOfKind(sourceFile, SyntaxKind.CallExpression);
  const serverCall = calls.find((candidate) => {
    const expression = candidate.getExpression().getText();
    return (
      expression === 'serverFunction' || expression === 'portableServerFunction'
    );
  });
  if (!serverCall) return undefined;
  const first = serverCall.getArguments()[0];
  const directId = first?.asKind(SyntaxKind.StringLiteral)?.getLiteralValue();
  const firstIdentifier = first?.asKind(SyntaxKind.Identifier);
  const handshakeId = firstIdentifier
    ? resolveHandshakeName(sourceFile, firstIdentifier.getText(), byPath)
    : undefined;
  // Un handshake porte l'id ; seul un identifiant qui n'en est pas un désigne
  // un contrat importé d'un `*.fn-contract.ts`.
  const contractIdentifier =
    handshakeId === undefined ? firstIdentifier : undefined;
  let contractFamily: string | undefined;
  let id = directId ?? handshakeId;
  if (contractIdentifier) {
    const importDeclaration = sourceFile
      .getImportDeclarations()
      .find((declaration) =>
        declaration
          .getNamedImports()
          .some(
            (named) =>
              named.getAliasNode()?.getText() ===
                contractIdentifier.getText() ||
              named.getName() === contractIdentifier.getText(),
          ),
      );
    const imported = importDeclaration
      ? resolveImportedSource(
          sourceFile,
          importDeclaration.getModuleSpecifierValue(),
          sourceFile.getProject(),
        )
      : undefined;
    if (imported && byPath.has(imported.getFilePath())) {
      contractFamily = imported.getFilePath().replace(/\.fn-contract\.ts$/, '');
      const contract = findServerFunctionContract(imported);
      id = contract?.id;
    }
  }
  const options = serverCall
    .getArguments()[2]
    ?.asKind(SyntaxKind.ObjectLiteralExpression);
  // Une fonction qui déclare attendre un contexte du navigateur n'a de sens
  // que si un navigateur peut l'appeler.
  const declaresClientContext =
    options?.getProperty('clientContext') !== undefined;
  const middlewareUses = chainedCallArguments(serverCall, 'use');
  const layerPipes = chainedCallIdentifierArguments(serverCall, 'pipe');
  return {
    id,
    middlewareUses,
    layerPipes,
    exposure:
      contractIdentifier === undefined
        ? (getStringProperty(options, 'exposure') ?? 'server')
        : 'client',
    declaresClientContext,
    ...(contractFamily === undefined ? {} : { contractFamily }),
  };
}

function findClientContractFamily(
  sourceFile: SourceFile,
  byPath: ReadonlyMap<string, SourceFile>,
):
  | {
      id?: string;
      family?: string;
      definitionFile?: string;
      usesCraftUnique?: boolean;
      identityStatic?: boolean;
    }
  | undefined {
  const call = descendantsOfKind(sourceFile, SyntaxKind.CallExpression).find(
    (candidate) =>
      candidate.getExpression().getText() === 'createServerFunctionClient',
  );
  if (!call) return undefined;

  const identity = findClientIdentity(call, byPath);
  const serverDefinition = findClientServerDefinition(sourceFile, call, byPath);

  if (serverDefinition) {
    return {
      id: identity.id ?? serverDefinition.id,
      family: sourceFile.getFilePath().replace(/\.fn-client\.ts$/, ''),
      definitionFile: serverDefinition.filePath,
      ...(identity.usesCraftUnique === undefined
        ? {}
        : { usesCraftUnique: identity.usesCraftUnique }),
      ...(identity.identityStatic === undefined
        ? {}
        : { identityStatic: identity.identityStatic }),
    };
  }

  const identifier = call?.getArguments()[0]?.asKind(SyntaxKind.Identifier);
  const directId = call
    ?.getArguments()[0]
    ?.asKind(SyntaxKind.StringLiteral)
    ?.getLiteralValue();
  const declaration = identifier
    ? sourceFile
        .getImportDeclarations()
        .find((candidate) =>
          candidate
            .getNamedImports()
            .some(
              (named) =>
                named.getName() === identifier.getText() ||
                named.getAliasNode()?.getText() === identifier.getText(),
            ),
        )
    : undefined;
  const imported = declaration
    ? resolveImportedSource(
        sourceFile,
        declaration.getModuleSpecifierValue(),
        sourceFile.getProject(),
      )
    : undefined;
  if (imported && byPath.has(imported.getFilePath())) {
    const contract = findServerFunctionContract(imported);
    return {
      id: identity.id ?? contract?.id,
      family: sourceFile.getFilePath().replace(/\.fn-client\.ts$/, ''),
      ...(identity.usesCraftUnique === undefined
        ? {}
        : { usesCraftUnique: identity.usesCraftUnique }),
      ...(identity.identityStatic === undefined
        ? {}
        : { identityStatic: identity.identityStatic }),
    };
  }

  const serverImport = sourceFile.getImportDeclarations().find((candidate) => {
    const resolved = resolveImportedSource(
      sourceFile,
      candidate.getModuleSpecifierValue(),
      sourceFile.getProject(),
    );
    return resolved?.getBaseName().endsWith('.fn-serveur.ts') === true;
  });
  const server = serverImport
    ? resolveImportedSource(
        sourceFile,
        serverImport.getModuleSpecifierValue(),
        sourceFile.getProject(),
      )
    : undefined;
  if (!server || !byPath.has(server.getFilePath())) return undefined;
  const serverFunction = findServerFunction(server, byPath);
  return {
    id: identity.id ?? directId ?? serverFunction?.id,
    family: sourceFile.getFilePath().replace(/\.fn-client\.ts$/, ''),
    definitionFile: server.getFilePath(),
    ...(identity.usesCraftUnique === undefined
      ? {}
      : { usesCraftUnique: identity.usesCraftUnique }),
    ...(identity.identityStatic === undefined
      ? {}
      : { identityStatic: identity.identityStatic }),
  };
}

function findClientIdentity(
  call: CallExpression,
  byPath: ReadonlyMap<string, SourceFile>,
): {
  id?: string;
  usesCraftUnique?: boolean;
  identityStatic?: boolean;
  usesHandshake?: boolean;
} {
  const argument = call.getArguments()[0];
  const identifier = argument?.asKind(SyntaxKind.Identifier);
  if (identifier) {
    // Un handshake référencé vaut identité partagée : les deux côtés passent la
    // même valeur, donc l'égalité des ids est déjà tenue par TypeScript.
    const handshake = resolveHandshakeName(
      call.getSourceFile(),
      identifier.getText(),
      byPath,
    );
    if (handshake !== undefined) {
      return {
        id: handshake,
        usesHandshake: true,
        usesCraftUnique: true,
        identityStatic: true,
      };
    }
  }
  if (!argument?.isKind(SyntaxKind.CallExpression)) {
    return {};
  }
  if (argument.getExpression().getText() !== 'craftUnique') {
    return { usesCraftUnique: false };
  }
  const value = argument.getArguments()[0];
  if (
    !value ||
    (!value.isKind(SyntaxKind.StringLiteral) &&
      !value.isKind(SyntaxKind.NoSubstitutionTemplateLiteral))
  ) {
    return { usesCraftUnique: true, identityStatic: false };
  }
  return {
    id: value.getLiteralValue(),
    usesCraftUnique: true,
    identityStatic: true,
  };
}

function findClientServerDefinition(
  sourceFile: SourceFile,
  call: CallExpression,
  byPath: ReadonlyMap<string, SourceFile>,
): { filePath: string; id?: string } | undefined {
  const typeArgument = call.getTypeArguments()[0];
  const match = /^typeof\s+([A-Za-z_$][\w$]*)$/.exec(
    typeArgument?.getText() ?? '',
  );
  if (!match) return undefined;
  const importedName = match[1];
  const importDeclaration = sourceFile
    .getImportDeclarations()
    .find((declaration) =>
      declaration
        .getNamedImports()
        .some(
          (specifier) =>
            (specifier.getAliasNode()?.getText() ?? specifier.getName()) ===
            importedName,
        ),
    );
  if (!importDeclaration) return undefined;
  const imported = resolveImportedSource(
    sourceFile,
    importDeclaration.getModuleSpecifierValue(),
    sourceFile.getProject(),
  );
  if (!imported || !byPath.has(imported.getFilePath())) return undefined;
  if (!imported.getBaseName().endsWith('.fn-serveur.ts')) return undefined;
  const server = findServerFunction(imported, byPath);
  return {
    filePath: imported.getFilePath(),
    id: server?.id,
  };
}

function addEdge(
  builder: GraphBuilder,
  from: string,
  to: string,
  kind: DependencyGraphEdgeKind,
  evidence: 'ast' | 'type',
  details?: Record<string, unknown>,
  proof?: DependencyGraphProof,
): void {
  if (from === to) return;
  const key = `${from}:${kind}:${to}`;
  const existing = builder.edges.get(key);
  if (existing) {
    if (details) {
      const previousUsage = existing.details?.['usage'];
      const previousContexts = Array.isArray(
        existing.details?.['templateContexts'],
      )
        ? (existing.details?.['templateContexts'] as unknown[])
        : [];
      const addedContexts = Array.isArray(details['templateContexts'])
        ? (details['templateContexts'] as unknown[])
        : [];
      const templateContexts = [...previousContexts, ...addedContexts].filter(
        (context, index, contexts) =>
          contexts.findIndex(
            (candidate) =>
              JSON.stringify(candidate) === JSON.stringify(context),
          ) === index,
      );
      const previousMembers = Array.isArray(existing.details?.['members'])
        ? (existing.details?.['members'] as unknown[])
        : [];
      existing.details = { ...(existing.details ?? {}), ...details };
      if (Array.isArray(details['members'])) {
        existing.details['members'] = [
          ...new Set([...previousMembers, ...details['members']]),
        ];
      }
      if (templateContexts.length > 0) {
        existing.details['templateContexts'] = templateContexts;
      }
      if (previousUsage && details['usage']) {
        existing.details['usage'] = mergeUsageValues(
          previousUsage,
          details['usage'],
        );
      }
      if (kind === 'calls' && details['callSite']) {
        const callSites = [
          ...readCallSites(existing.details?.['callSites']),
          { ...readCallSite(details['callSite']), ownerId: from },
        ].filter(isCallSite);
        existing.details['callSites'] = uniqueCallSites(callSites);
      }
    }
    if (proof && !existing.proof) existing.proof = proof;
    return;
  }
  const initialDetails =
    kind === 'calls' && details?.['callSite']
      ? {
          ...details,
          callSites: [
            { ...readCallSite(details['callSite']), ownerId: from },
          ].filter(isCallSite),
        }
      : details;
  builder.edges.set(key, {
    from,
    to,
    kind,
    evidence,
    details: initialDetails,
    proof,
  });
}

type GraphCallSite = {
  ownerId?: string;
  filePath?: string;
  line?: number;
  offset?: number;
};

function readCallSite(value: unknown): GraphCallSite {
  if (!value || typeof value !== 'object') return {};
  const site = value as Record<string, unknown>;
  return {
    ...(typeof site['ownerId'] === 'string'
      ? { ownerId: site['ownerId'] }
      : {}),
    ...(typeof site['filePath'] === 'string'
      ? { filePath: site['filePath'] }
      : {}),
    ...(typeof site['line'] === 'number' ? { line: site['line'] } : {}),
    ...(typeof site['offset'] === 'number' ? { offset: site['offset'] } : {}),
  };
}

function readCallSites(value: unknown): GraphCallSite[] {
  return Array.isArray(value) ? value.map(readCallSite).filter(isCallSite) : [];
}

function isCallSite(value: GraphCallSite): boolean {
  return (
    typeof value.filePath === 'string' &&
    typeof value.line === 'number' &&
    typeof value.offset === 'number'
  );
}

function uniqueCallSites(sites: readonly GraphCallSite[]): GraphCallSite[] {
  const seen = new Set<string>();
  return sites.filter((site) => {
    const key = `${site.ownerId ?? ''}:${site.filePath}:${site.offset}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function mergeUsageDetail(
  node: DependencyGraphNode,
  key: string,
  usage: string,
): void {
  if (!node.details) node.details = {};
  const previous = node.details[key];
  node.details[key] = previous ? mergeUsageValues(previous, usage) : usage;
}

function mergeUsageValues(previous: unknown, next: unknown): string {
  return [
    ...new Set(
      [String(previous), String(next)].flatMap((value) => value.split('+')),
    ),
  ]
    .sort()
    .join('+');
}

function getStringArgument(
  call: CallExpression,
  index: number,
): string | undefined {
  return call
    .getArguments()
    [index]?.asKind(SyntaxKind.StringLiteral)
    ?.getLiteralValue();
}

function getStringProperty(
  object: ObjectLiteralExpression | undefined,
  name: string,
): string | undefined {
  return object
    ?.getProperty(name)
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializer()
    ?.asKind(SyntaxKind.StringLiteral)
    ?.getLiteralValue();
}

function getBooleanProperty(
  object: ObjectLiteralExpression | undefined,
  name: string,
): boolean | undefined {
  const initializer = object
    ?.getProperty(name)
    ?.asKind(SyntaxKind.PropertyAssignment)
    ?.getInitializer();
  if (!initializer) return undefined;
  if (initializer.getKind() === SyntaxKind.TrueKeyword) return true;
  if (initializer.getKind() === SyntaxKind.FalseKeyword) return false;
  return undefined;
}

function addBindingNames(node: Node, target: Set<string>): void {
  for (const name of getBindingNames(node)) target.add(name);
}

function getBindingNames(node: Node): string[] {
  if (Node.isIdentifier(node)) return [node.getText()];
  if (Node.isObjectBindingPattern(node)) {
    return node.getElements().flatMap((element) => {
      if (!Node.isBindingElement(element)) return [];
      return getBindingNames(element.getNameNode());
    });
  }
  if (Node.isArrayBindingPattern(node)) {
    return node
      .getElements()
      .flatMap((element) =>
        Node.isBindingElement(element)
          ? getBindingNames(element.getNameNode())
          : [],
      );
  }
  return [];
}

function inferNameFromServiceDeclaration(
  call: CallExpression,
): string | undefined {
  const declaration = call.getFirstAncestorByKind(
    SyntaxKind.VariableDeclaration,
  );
  const name = declaration?.getNameNode();
  return name && Node.isIdentifier(name) ? name.getText() : undefined;
}

function detectTsConfig(rootDir: string): string {
  for (const candidate of ['tsconfig.app.json', 'tsconfig.json']) {
    const path = resolve(rootDir, candidate);
    if (existsSync(path)) return candidate;
  }
  return 'tsconfig.json';
}

function escapeMermaid(value: string): string {
  return value
    .split('"')
    .join('\\"')
    .split('|')
    .join('/')
    .split('\n')
    .join(' ');
}
