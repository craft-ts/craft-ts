import ts from 'typescript';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { STYLE_ARCHITECTURE_RULES } from './architecture-style-rules.ts';
import { SERVICE_ARCHITECTURE_RULES } from './architecture-service-rules.ts';
import { STABILITY_ARCHITECTURE_RULES } from './architecture-stability-rules.ts';
import { FOLDER_LAYOUT_ARCHITECTURE_RULES } from './folder-layout-rule.ts';
import { clientStorageWriteOwnershipFindings } from './architecture-client-storage.js';
import { stateAxisSchemaBindingFindings } from './schema-axis-graph.ts';
import {
  applyArchitectureWaivers,
  type ArchitectureRuleName,
  type ArchitectureWaiver,
  type WaivableFinding,
} from './architecture-waivers.ts';
import type {
  DependencyGraph,
  DependencyGraphEdge,
  DependencyGraphEdgeFor,
  DependencyGraphEdgeKind,
  DependencyGraphNode,
  DependencyGraphNodeKind,
  DependencyGraphNodeRegistry,
  DependencyGraphProof,
} from './dependency-graph.js';

export type ArchitectureProvidedOn = {
  kind: DependencyGraphNodeKind;
  name: string;
  file?: string;
};

export type ArchitectureCatalog = {
  version: 1;
  graphHash: string;
  routes: readonly string[];
  services: readonly string[];
  components: readonly string[];
  primitives: readonly string[];
  sources: readonly string[];
  serverFunctionFamilies: readonly string[];
  httpEndpoints: readonly { method: string; url: string }[];
  uniques: readonly string[];
  providers: readonly string[];
  routeProviders: Readonly<Record<string, readonly string[]>>;
  componentProviders: Readonly<Record<string, readonly string[]>>;
  providedOn: Readonly<Record<string, readonly ArchitectureProvidedOn[]>>;
  collisions: {
    services: Readonly<Record<string, readonly string[]>>;
    components: Readonly<Record<string, readonly string[]>>;
    routes: Readonly<Record<string, readonly string[]>>;
  };
  browserBoundaryServices: readonly string[];
  scopes: Readonly<Record<string, string>>;
};

export type ArchitectureNodeView<
  C extends ArchitectureCatalog = ArchitectureCatalog,
  K extends DependencyGraphNodeKind = DependencyGraphNodeKind,
> = {
  id: string;
  kind: K;
  label: string;
  filePath?: string;
  line?: number;
  details?: DependencyGraphNodeRegistry[K];
  provider(name: CatalogProviders<C>): ArchitectureNodeView<C>;
  providers(): ArchitectureNodeView<C>[];
  outgoing(kind?: DependencyGraphEdgeKind): DependencyGraphEdge[];
  incoming(kind?: DependencyGraphEdgeKind): DependencyGraphEdge[];
  httpEndpoints(): { method: string; url: string }[];
};

export type ArchitectureServiceFilter = {
  browserBoundary?: boolean;
  scope?: string;
};

export type ArchitectureGraphView<
  C extends ArchitectureCatalog = ArchitectureCatalog,
> = {
  graph: DependencyGraph;
  catalog: C;
  nodes<K extends DependencyGraphNodeKind>(
    kind: K,
  ): ArchitectureNodeView<C, K>[];
  edges<K extends DependencyGraphEdgeKind>(
    kind: K,
  ): DependencyGraphEdgeFor<K>[];
  pathsBetween(
    fromId: string,
    toId: string,
    maxDepth?: number,
  ): ArchitectureGraphPath[];
  proofs(edge: DependencyGraphEdge): DependencyGraphProof[];
  route(path: CatalogRoutes<C>, file?: string): ArchitectureNodeView<C>;
  service(name: CatalogServices<C>, file?: string): ArchitectureNodeView<C>;
  component(name: CatalogComponents<C>, file?: string): ArchitectureNodeView<C>;
  craftMethod(name: string, file?: string): ArchitectureNodeView<C>;
  httpEndpoint(
    method: CatalogHttp<C>['method'],
    url: CatalogHttp<C>['url'],
  ): ArchitectureNodeView<C>;
  providedOn(name: CatalogProviders<C>): ArchitectureNodeView<C>[];
  services(filter?: ArchitectureServiceFilter): ArchitectureNodeView<C>[];
  usingHttp(): ArchitectureNodeView<C>[];
  usingTemporal(): ArchitectureNodeView<C>[];
  dependingOnBrowserBoundary(): ArchitectureNodeView<C>[];
  craftMethods(): ArchitectureNodeView<C>[];
  primitives(primitive?: string): ArchitectureNodeView<C>[];
  sources(): ArchitectureNodeView<C>[];
  serverFunctionFamilies(): ArchitectureNodeView<C>[];
  serverFunctionMiddlewares(): ArchitectureNodeView<C>[];
  clientFunctionMiddlewares(): ArchitectureNodeView<C>[];
  handshakes(): ArchitectureNodeView<C>[];
  serverFunctionFamily(id: string): ArchitectureNodeView<C>;
  httpEndpoints(): ArchitectureNodeView<C>[];
  unique(value: CatalogUniques<C>): ArchitectureNodeView<C, 'unique'>;
  uniques(): ArchitectureNodeView<C, 'unique'>[];
};

export type ArchitectureGraphPath = {
  readonly nodes: DependencyGraphNode[];
  readonly edges: DependencyGraphEdge[];
  readonly proofs: DependencyGraphProof[];
};

export type ExclusiveLinkViolation = {
  from: string;
  to: string;
  kind: DependencyGraphEdgeKind;
};

export type SensitiveOutputProtectionOptions = {
  readonly categories?: readonly string[];
  readonly allowUnknown?: boolean;
};

export type SensitiveOutputProtectionViolation = {
  readonly code:
    | 'SENSITIVE_OUTPUT_UNPROTECTED'
    | 'SENSITIVE_OUTPUT_UNKNOWN_PROTECTION';
  readonly classification: string;
  readonly outputId: string;
  readonly message: string;
  readonly path: readonly string[];
  readonly proofs: readonly DependencyGraphProof[];
};

type CatalogRoutes<C extends ArchitectureCatalog> = C['routes'][number];
type CatalogServices<C extends ArchitectureCatalog> = C['services'][number];
type CatalogComponents<C extends ArchitectureCatalog> = C['components'][number];
type CatalogProviders<C extends ArchitectureCatalog> = C['providers'][number];
type CatalogHttp<C extends ArchitectureCatalog> = C['httpEndpoints'][number];
type CatalogUniques<C extends ArchitectureCatalog> = C['uniques'][number];

const graphByNode = new WeakMap<
  ArchitectureNodeView<ArchitectureCatalog>,
  DependencyGraph
>();

/**
 * Ids hold absolute file paths: the checkout directory is left out, so that the
 * same code has the same hash on every machine.
 */
export function graphHash(graph: DependencyGraph): string {
  const root = `${graph.rootDir.split('\\').join('/').replace(/\/+$/, '')}/`;
  const portable = (id: string) => id.replaceAll(root, '');
  return createHash('sha256')
    .update(
      JSON.stringify({
        nodes: graph.nodes.map((node) => portable(node.id)),
        edges: graph.edges.map(
          (edge) => `${portable(edge.from)}:${edge.kind}:${portable(edge.to)}`,
        ),
      }),
    )
    .digest('hex')
    .slice(0, 16);
}

export function relativeGraphPath(
  graph: DependencyGraph,
  filePath: string | undefined,
): string | undefined {
  if (!filePath) return undefined;
  return relative(graph.rootDir, filePath).split('\\').join('/');
}

export function buildArchitectureCatalog(
  graph: DependencyGraph,
): ArchitectureCatalog {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const collisionsFor = (
    kind: DependencyGraphNodeKind,
    names: readonly string[],
  ) => {
    const collisions: Record<string, string[]> = {};
    for (const name of names) {
      const matches = graph.nodes.filter((node) =>
        nodeMatches(graph, node, kind, name),
      );
      if (matches.length > 1) {
        collisions[name] = matches
          .map((node) => relativeGraphPath(graph, node.filePath) ?? node.id)
          .sort();
      }
    }
    return collisions;
  };

  const routes = uniqueSorted(
    graph.nodes.filter((node) => node.kind === 'route').map(routePath),
  );
  const services = uniqueSorted(
    graph.nodes
      .filter((node) => node.kind === 'service')
      .map((node) => node.label),
  );
  const components = uniqueSorted(
    graph.nodes
      .filter((node) => node.kind === 'component')
      .map((node) => node.label),
  );
  const primitives = catalogPrimitiveNames(graph);
  const sources = uniqueSorted(
    graph.nodes
      .filter((node) => node.kind === 'source')
      .map((node) => node.label),
  );
  const serverFunctionFamilies = uniqueSorted(
    graph.nodes
      .filter((node) => node.kind === 'server-function-family')
      .map((node) => node.label),
  );
  const httpEndpoints = graph.nodes
    .filter((node) => node.kind === 'http-endpoint')
    .map((node) => ({
      method: String(node.details?.['method'] ?? ''),
      url: String(node.details?.['url'] ?? ''),
    }))
    .sort((left, right) =>
      `${left.method}:${left.url}`.localeCompare(
        `${right.method}:${right.url}`,
      ),
    );
  const uniques = uniqueSorted(
    graph.nodes
      .filter((node) => node.kind === 'unique')
      .map((node) => String(node.details?.['canonical'] ?? node.label)),
  );
  const provisionEdges = graph.edges.filter((edge) => edge.kind === 'provides');
  const provisions = indexEdges(provisionEdges, 'from');
  const providedNames = uniqueSorted(
    provisionEdges
      .map((edge) => nodesById.get(edge.to)?.label)
      .filter((label): label is string => Boolean(label)),
  );

  const routeProviders: Record<string, string[]> = {};
  const componentProviders: Record<string, string[]> = {};
  const providedOn: Record<string, ArchitectureProvidedOn[]> = {};
  const scopes: Record<string, string> = {};
  const browserBoundaryServices: string[] = [];

  for (const node of graph.nodes) {
    if (node.kind === 'service') {
      const scope = node.details?.['scope'];
      if (typeof scope === 'string') scopes[node.label] = scope;
      if (node.details?.['browserBoundary'] === true) {
        browserBoundaryServices.push(node.label);
      }
    }
    const provided = providedLabels(provisions, nodesById, node.id);
    if (provided.length === 0) continue;
    if (node.kind === 'route')
      routeProviders[routePath(node)] = uniqueSorted(provided);
    if (node.kind === 'component') {
      componentProviders[node.label] = uniqueSorted(provided);
    }
    for (const name of provided) {
      const entries = providedOn[name] ?? [];
      entries.push({
        kind: node.kind,
        name: node.kind === 'route' ? routePath(node) : node.label,
        file: relativeGraphPath(graph, node.filePath),
      });
      providedOn[name] = entries;
    }
  }

  return {
    version: 1,
    graphHash: graphHash(graph),
    routes,
    services,
    components,
    primitives,
    sources,
    serverFunctionFamilies,
    httpEndpoints,
    uniques,
    providers: providedNames,
    routeProviders,
    componentProviders,
    providedOn,
    collisions: {
      services: collisionsFor('service', services),
      components: collisionsFor('component', components),
      routes: collisionsFor('route', routes),
    },
    browserBoundaryServices: uniqueSorted(browserBoundaryServices),
    scopes,
  };
}

export function architectureCatalogToTypeScript(
  catalog: ArchitectureCatalog,
): string {
  return `export const architectureCatalog = ${JSON.stringify(catalog, null, 2)} as const;\nexport type ArchitectureCatalog = typeof architectureCatalog;\n`;
}

export function createArchitectureGraph<
  C extends ArchitectureCatalog = ArchitectureCatalog,
>(graph: DependencyGraph, catalog?: C): ArchitectureGraphView<C> {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));

  const wrap = (node: DependencyGraphNode): ArchitectureNodeView<C> => {
    const view: ArchitectureNodeView<C> = {
      id: node.id,
      kind: node.kind,
      label: node.label,
      filePath: node.filePath,
      line: node.line,
      details: node.details,
      provider(name: string) {
        return uniqueNode(
          view.providers().filter((provider) => provider.label === name),
          'provider',
          name,
        );
      },
      providers() {
        return outgoingOf(graph, node.id, 'provides')
          .map((edge) => nodesById.get(edge.to))
          .filter((target): target is DependencyGraphNode => Boolean(target))
          .map(wrap);
      },
      outgoing(kind?: DependencyGraphEdgeKind) {
        return outgoingOf(graph, node.id, kind);
      },
      incoming(kind?: DependencyGraphEdgeKind) {
        return graph.edges.filter(
          (edge) =>
            edge.to === node.id && (kind === undefined || edge.kind === kind),
        );
      },
      httpEndpoints() {
        if (node.kind === 'http-endpoint') {
          return [
            {
              method: String(node.details?.['method'] ?? ''),
              url: String(node.details?.['url'] ?? ''),
            },
          ];
        }
        return outgoingOf(graph, node.id, 'calls')
          .map((edge) => nodesById.get(edge.to))
          .filter(
            (target): target is DependencyGraphNode =>
              target?.kind === 'http-endpoint',
          )
          .map((target) => ({
            method: String(target.details?.['method'] ?? ''),
            url: String(target.details?.['url'] ?? ''),
          }));
      },
    };
    graphByNode.set(view, graph);
    return view;
  };

  function lookup(
    kind: DependencyGraphNodeKind,
    name: string,
    file?: string,
    predicate?: (node: DependencyGraphNode) => boolean,
  ): ArchitectureNodeView {
    const matches = graph.nodes.filter((node) => {
      if (node.kind !== kind) return false;
      if (predicate && !predicate(node)) return false;
      if (!nodeMatches(graph, node, kind, name)) return false;
      return fileMatches(graph, node, file);
    });
    return uniqueNode(matches.map(wrap), kind, name, file);
  }

  return {
    graph,
    catalog: (catalog ?? buildArchitectureCatalog(graph)) as C,
    nodes(kind) {
      return graph.nodes
        .filter((node) => node.kind === kind)
        .map(wrap) as ArchitectureNodeView<C, typeof kind>[];
    },
    edges(kind) {
      return graph.edges.filter(
        (edge) => edge.kind === kind,
      ) as DependencyGraphEdgeFor<typeof kind>[];
    },
    pathsBetween(fromId, toId, maxDepth) {
      return dependencyGraphPathsBetween(graph, fromId, toId, maxDepth);
    },
    proofs(edge) {
      return edge.proof ? [edge.proof] : [];
    },
    route(path, file) {
      return lookup('route', path, file);
    },
    service(name, file) {
      return lookup('service', name, file);
    },
    component(name, file) {
      return lookup('component', name, file);
    },
    craftMethod(name, file) {
      return lookup(
        'primitive',
        name,
        file,
        (node) => node.details?.['primitive'] === 'craftMethod',
      );
    },
    httpEndpoint(method, url) {
      const matches = graph.nodes.filter(
        (node) =>
          node.kind === 'http-endpoint' &&
          node.details?.['method'] === method &&
          node.details?.['url'] === url,
      );
      return uniqueNode(matches.map(wrap), 'http-endpoint', `${method} ${url}`);
    },
    providedOn(name) {
      return graph.edges
        .filter((edge) => {
          if (edge.kind !== 'provides') return false;
          return nodesById.get(edge.to)?.label === name;
        })
        .map((edge) => nodesById.get(edge.from))
        .filter((node): node is DependencyGraphNode => Boolean(node))
        .map(wrap);
    },
    services(filter) {
      return graph.nodes
        .filter((node) => node.kind === 'service')
        .filter((node) => {
          if (
            filter?.browserBoundary !== undefined &&
            node.details?.['browserBoundary'] !== filter.browserBoundary
          ) {
            return false;
          }
          if (
            filter?.scope !== undefined &&
            node.details?.['scope'] !== filter.scope
          ) {
            return false;
          }
          return true;
        })
        .map(wrap);
    },
    usingHttp() {
      const calls = indexEdges(
        graph.edges.filter((edge) => edge.kind === 'calls'),
        'from',
      );
      return graph.nodes
        .filter(
          (node) =>
            node.details?.['craftHttpClient'] === true ||
            calls
              .get(node.id)
              ?.some(
                (edge) => nodesById.get(edge.to)?.kind === 'http-endpoint',
              ),
        )
        .map(wrap);
    },
    usingTemporal() {
      return graph.nodes
        .filter((node) => node.details?.['temporal'] === true)
        .map(wrap);
    },
    dependingOnBrowserBoundary() {
      const boundaryIds = new Set(
        graph.nodes
          .filter(
            (node) =>
              node.kind === 'service' &&
              node.details?.['browserBoundary'] === true,
          )
          .map((node) => node.id),
      );
      const dependents = new Set(
        graph.edges
          .filter(
            (edge) => edge.kind === 'depends-on' && boundaryIds.has(edge.to),
          )
          .map((edge) => edge.from),
      );
      return graph.nodes.filter((node) => dependents.has(node.id)).map(wrap);
    },
    craftMethods() {
      return graph.nodes
        .filter(
          (node) =>
            node.kind === 'primitive' &&
            node.details?.['primitive'] === 'craftMethod',
        )
        .map(wrap);
    },
    primitives(primitive) {
      return graph.nodes
        .filter((node) => {
          if (node.kind !== 'primitive') return false;
          if (primitive === undefined) return true;
          return node.details?.['primitive'] === primitive;
        })
        .map(wrap);
    },
    sources() {
      return graph.nodes.filter((node) => node.kind === 'source').map(wrap);
    },
    serverFunctionFamilies() {
      return graph.nodes
        .filter((node) => node.kind === 'server-function-family')
        .map(wrap);
    },
    serverFunctionMiddlewares() {
      return graph.nodes
        .filter((node) => node.kind === 'server-function-middleware')
        .map(wrap);
    },
    clientFunctionMiddlewares() {
      return graph.nodes
        .filter((node) => node.kind === 'client-function-middleware')
        .map(wrap);
    },
    handshakes() {
      return graph.nodes.filter((node) => node.kind === 'handshake').map(wrap);
    },
    serverFunctionFamily(id) {
      return lookup(
        'server-function-family',
        id,
        undefined,
        (node) =>
          node.label === id || node.details?.['serverFunctionId'] === id,
      );
    },
    httpEndpoints() {
      return graph.nodes
        .filter((node) => node.kind === 'http-endpoint')
        .map(wrap);
    },
    unique(value) {
      return lookup(
        'unique',
        value,
        undefined,
        (node) => node.label === value || node.details?.['canonical'] === value,
      ) as ArchitectureNodeView<C, 'unique'>;
    },
    uniques() {
      return graph.nodes
        .filter((node) => node.kind === 'unique')
        .map(wrap) as ArchitectureNodeView<C, 'unique'>[];
    },
  };
}

/**
 * Enumerates short, explainable paths without imposing a domain-specific
 * notion of what a backend node means. Rules can first select typed nodes and
 * then ask this generic primitive for paths between their ids.
 */
export function dependencyGraphPathsBetween(
  graph: DependencyGraph,
  fromId: string,
  toId: string,
  maxDepth = 32,
): ArchitectureGraphPath[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  if (!nodesById.has(fromId) || !nodesById.has(toId)) return [];
  if (fromId === toId) {
    const node = nodesById.get(fromId);
    return node ? [{ nodes: [node], edges: [], proofs: [] }] : [];
  }

  const outgoing = new Map<string, DependencyGraphEdge[]>();
  for (const edge of graph.edges) {
    const edges = outgoing.get(edge.from) ?? [];
    edges.push(edge);
    outgoing.set(edge.from, edges);
  }
  const paths: ArchitectureGraphPath[] = [];
  const visit = (
    nodeId: string,
    nodePath: DependencyGraphNode[],
    edgePath: DependencyGraphEdge[],
    visited: Set<string>,
  ): void => {
    if (edgePath.length >= maxDepth) return;
    for (const edge of outgoing.get(nodeId) ?? []) {
      const target = nodesById.get(edge.to);
      if (!target || visited.has(target.id)) continue;
      const nextNodes = [...nodePath, target];
      const nextEdges = [...edgePath, edge];
      if (target.id === toId) {
        paths.push({
          nodes: nextNodes,
          edges: nextEdges,
          proofs: nextEdges.flatMap((candidate) =>
            candidate.proof ? [candidate.proof] : [],
          ),
        });
        continue;
      }
      visit(target.id, nextNodes, nextEdges, new Set([...visited, target.id]));
    }
  };
  const start = nodesById.get(fromId);
  if (start) visit(fromId, [start], [], new Set([fromId]));
  return paths;
}

/**
 * Checks the first conservative security policy for classified server
 * responses. Capabilities are repository-declared on middleware nodes through
 * `analyzeDependencyGraph({ middlewareCapabilities })`.
 */
export function sensitiveOutputProtectionViolations(
  graph: DependencyGraph,
  options: SensitiveOutputProtectionOptions = {},
): SensitiveOutputProtectionViolation[] {
  const allowed = options.categories ? new Set(options.categories) : undefined;
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const violations: SensitiveOutputProtectionViolation[] = [];

  for (const exposure of graph.edges.filter(
    (edge) => edge.kind === 'exposes-data',
  )) {
    const classification = String(
      exposure.details?.['classification'] ?? 'unknown',
    );
    if (allowed && !allowed.has(classification)) continue;
    const output = nodesById.get(exposure.to);
    if (!output || output.kind !== 'external-output') continue;
    const serverFunctionId = output.details?.['serverFunctionId'];
    const serverParts = graph.nodes.filter(
      (node) =>
        node.kind === 'server-function-server' &&
        (node.details?.['serverFunctionId'] === serverFunctionId ||
          node.filePath === output.filePath),
    );
    const middleware = serverParts.flatMap((part) =>
      graph.edges
        .filter((edge) => edge.from === part.id && edge.kind === 'depends-on')
        .map((edge) => nodesById.get(edge.to))
        .filter(
          (node): node is DependencyGraphNode =>
            node?.kind === 'server-function-middleware',
        ),
    );
    const capable = middleware.some((node) => {
      const protects = node.details?.['protects'];
      return Array.isArray(protects) && protects.includes(classification);
    });
    const unknown = middleware.some(
      (node) => node.details?.['protectionUnknown'] === true,
    );
    if (capable || (unknown && options.allowUnknown)) continue;
    const proofs = exposure.proof ? [exposure.proof] : [];
    const code = unknown
      ? 'SENSITIVE_OUTPUT_UNKNOWN_PROTECTION'
      : 'SENSITIVE_OUTPUT_UNPROTECTED';
    violations.push({
      code,
      classification,
      outputId: output.id,
      path: [exposure.from, output.id],
      proofs,
      message: `${code}: ${output.label} exposes ${classification} without a middleware capability protecting ${classification}.`,
    });
  }
  return violations;
}

export function assertSensitiveOutputsProtected(
  graph: DependencyGraph,
  options: SensitiveOutputProtectionOptions = {},
): void {
  const violations = sensitiveOutputProtectionViolations(graph, options);
  if (violations.length === 0) return;
  throw new Error(violations.map((violation) => violation.message).join('\n'));
}

export function exclusiveLinkViolations(
  left: ArchitectureNodeView<ArchitectureCatalog>,
  right: ArchitectureNodeView<ArchitectureCatalog>,
): ExclusiveLinkViolation[] {
  const graph = graphOf(left);
  const ownership = assignBranchOwnership(graph, [left.id, right.id]);
  const exclusiveLeft = exclusiveIds(ownership, left.id);
  const exclusiveRight = exclusiveIds(ownership, right.id);
  const violations: ExclusiveLinkViolation[] = [];
  for (const edge of graph.edges) {
    const fromLeft =
      exclusiveLeft.has(edge.from) && exclusiveRight.has(edge.to);
    const fromRight =
      exclusiveRight.has(edge.from) && exclusiveLeft.has(edge.to);
    if (fromLeft || fromRight) {
      violations.push({ from: edge.from, to: edge.to, kind: edge.kind });
    }
  }
  return violations;
}

export function noExclusiveLink(
  left: ArchitectureNodeView<ArchitectureCatalog>,
  right: ArchitectureNodeView<ArchitectureCatalog>,
): void {
  const violations = exclusiveLinkViolations(left, right);
  if (violations.length === 0) return;
  const graph = graphOf(left);
  const labels = (id: string) =>
    graph.nodes.find((node) => node.id === id)?.label ?? id;
  throw new Error(
    `Exclusive architecture link between ${left.label} and ${right.label}: ${violations
      .map(
        (violation) =>
          `${labels(violation.from)} -[${violation.kind}]-> ${labels(violation.to)}`,
      )
      .join(', ')}`,
  );
}

export type CraftUniqueViolation = {
  kind: 'duplicate' | 'non-static';
  id: string;
  label: string;
  callSites: readonly { filePath?: string; line?: number; ownerId?: string }[];
};

export function craftUniqueViolations(
  graph: DependencyGraph,
): CraftUniqueViolation[] {
  return graph.nodes
    .filter((node) => node.kind === 'unique')
    .flatMap((node): CraftUniqueViolation[] => {
      const callSites = Array.isArray(node.details?.['callSites'])
        ? (node.details['callSites'] as CraftUniqueViolation['callSites'])
        : [];
      if (node.details?.['static'] === false) {
        return [
          {
            kind: 'non-static' as const,
            id: node.id,
            label: node.label,
            callSites,
          },
        ];
      }
      if (callSites.length > 1) {
        return [
          {
            kind: 'duplicate' as const,
            id: node.id,
            label: node.label,
            callSites,
          },
        ];
      }
      return [];
    });
}

export function assertCraftUnique(graph: DependencyGraph): void {
  const violations = craftUniqueViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const sites = violation.callSites
          .map((site) => [site.filePath, site.line].filter(Boolean).join(':'))
          .filter(Boolean)
          .join(', ');
        if (violation.kind === 'non-static') {
          return `Non-static craftUnique argument cannot be verified${sites ? ` (${sites})` : ''}.`;
        }
        return `Duplicate craftUnique ${violation.label} used twice${sites ? ` (${sites})` : ''}.`;
      })
      .join('\n'),
  );
}

export type RuntimeEntityNameViolation = {
  name: string;
  /** The owner of duplicated primitives; services have none. */
  owner?: string;
  entities: readonly {
    kind: 'service' | 'primitive';
    primitive?: string;
    filePath?: string;
    line?: number;
  }[];
};

/**
 * What an insertion yields (`yield* craftMethod('increment', …)`) is a member of
 * its primitive, named through it (`state:counter.increment`), as an object key
 * is: two states may each have their `increment`.
 */
function insertionMemberIds(graph: DependencyGraph): ReadonlySet<string> {
  const primitiveIds = new Set(
    graph.nodes
      .filter((node) => node.kind === 'primitive')
      .map((node) => node.id),
  );
  return new Set(
    graph.edges
      .filter(
        (edge) =>
          edge.kind === 'contains' &&
          primitiveIds.has(edge.from) &&
          primitiveIds.has(edge.to),
      )
      .map((edge) => edge.to),
  );
}

/** The service, component or route a primitive belongs to, by its name. */
function primitiveOwnerName(
  nodesById: ReadonlyMap<string, DependencyGraphNode>,
  node: DependencyGraphNode,
): string | undefined {
  const ownerId = node.details?.['ownerId'];
  return typeof ownerId === 'string'
    ? nodesById.get(ownerId)?.label
    : undefined;
}

/**
 * Primitive names as the catalog lists them: bare, and qualified with their
 * owner (`Users.rows`) only when several owners declare the same one.
 */
function catalogPrimitiveNames(graph: DependencyGraph): string[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const insertionMembers = insertionMemberIds(graph);
  const primitives = graph.nodes
    .filter((node) => node.kind === 'primitive')
    .map((node) => ({
      name: String(node.details?.['name'] ?? node.label),
      owner: insertionMembers.has(node.id)
        ? undefined
        : primitiveOwnerName(nodesById, node),
    }));
  const owners = new Map<string, Set<string>>();
  for (const { name, owner } of primitives) {
    if (owner === undefined) continue;
    owners.set(name, (owners.get(name) ?? new Set()).add(owner));
  }
  return uniqueSorted(
    primitives.map(({ name, owner }) =>
      owner !== undefined && (owners.get(name)?.size ?? 0) > 1
        ? `${owner}.${name}`
        : name,
    ),
  );
}

/**
 * Finds services that share a name, and primitives of one owner that share one.
 */
export function runtimeEntityNameViolations(
  graph: DependencyGraph,
): RuntimeEntityNameViolation[] {
  const byIdentity = new Map<
    string,
    {
      name: string;
      owner?: string;
      entities: RuntimeEntityNameViolation['entities'][number][];
    }
  >();
  const insertionMembers = insertionMemberIds(graph);
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const node of graph.nodes) {
    if (node.kind !== 'service' && node.kind !== 'primitive') {
      continue;
    }
    if (insertionMembers.has(node.id)) continue;
    const name =
      node.kind === 'service'
        ? node.label
        : typeof node.details?.['name'] === 'string'
          ? node.details['name']
          : undefined;
    if (!name) continue;
    const owner =
      node.kind === 'primitive'
        ? primitiveOwnerName(nodesById, node)
        : undefined;
    const identity = JSON.stringify([node.kind, owner ?? '', name]);
    const group = byIdentity.get(identity) ?? {
      name,
      ...(owner === undefined ? {} : { owner }),
      entities: [],
    };
    group.entities.push({
      kind: node.kind,
      ...(node.kind === 'primitive' &&
      typeof node.details?.['primitive'] === 'string'
        ? { primitive: node.details['primitive'] }
        : {}),
      ...(node.filePath ? { filePath: node.filePath } : {}),
      ...(node.line ? { line: node.line } : {}),
    });
    byIdentity.set(identity, group);
  }
  return [...byIdentity.values()]
    .filter(({ entities }) => entities.length > 1)
    .sort((left, right) =>
      `${left.name}:${left.owner ?? ''}`.localeCompare(
        `${right.name}:${right.owner ?? ''}`,
      ),
    )
    .map(({ entities, ...group }) => ({
      ...group,
      entities: entities.sort((left, right) =>
        `${left.filePath}:${left.line}:${left.kind}:${left.primitive ?? ''}`.localeCompare(
          `${right.filePath}:${right.line}:${right.kind}:${right.primitive ?? ''}`,
        ),
      ),
    }));
}

/**
 * Requires every Craft service to have a project-wide name, and every primitive
 * a name of its own in its service or component.
 */
export function assertRuntimeEntityNamesUnique(graph: DependencyGraph): void {
  const violations = runtimeEntityNameViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map(({ name, owner, entities }) => {
        const sites = entities.map((entity) => {
          const type =
            entity.kind === 'service'
              ? 'service'
              : `primitive ${entity.primitive ?? ''}`.trim();
          const location = [entity.filePath, entity.line]
            .filter(Boolean)
            .join(':');
          return `${type}${location ? ` at ${location}` : ''}`;
        });
        const where = owner === undefined ? '' : ` in "${owner}"`;
        return `Duplicate runtime entity name "${name}"${where}: ${sites.join(', ')}. Give each service, and each primitive of one owner, a distinct name.`;
      })
      .join('\n'),
  );
}

export type CraftHandshakeDiagnosticCode =
  | 'CRAFT_HANDSHAKE_MISSING_COUNTERPART'
  | 'CRAFT_HANDSHAKE_NOT_STATIC'
  | 'CRAFT_HANDSHAKE_DUPLICATE_NAME';

export type CraftHandshakeViolation = {
  readonly code: CraftHandshakeDiagnosticCode;
  readonly message: string;
  readonly name: string;
  readonly filePath?: string;
  readonly line?: number;
};

/**
 * Vérifie qu'un `craftHandshake(...)` est bien tenu des deux côtés.
 *
 * C'est le pendant exact de `assertCraftUnique`, avec le prédicat inverse :
 * `craftUnique` exige un seul site, un handshake en exige **un de chaque
 * côté**. Le contrôle compare des identifiants, pas des noms de clés devinés
 * dans l'AST : il n'a rien d'heuristique.
 */
export function craftHandshakeViolations(
  graph: DependencyGraph,
): CraftHandshakeViolation[] {
  const handshakes = graph.nodes.filter((node) => node.kind === 'handshake');
  const violations: CraftHandshakeViolation[] = [];

  for (const node of handshakes) {
    if (node.details?.['static'] === false) {
      violations.push({
        code: 'CRAFT_HANDSHAKE_NOT_STATIC',
        message: `CRAFT_HANDSHAKE_NOT_STATIC: craftHandshake(...) must name a static string literal; "${node.label}" cannot be matched across the boundary otherwise.`,
        name: String(node.label),
        filePath: relativeGraphPath(graph, node.filePath),
        line: node.line,
      });
      continue;
    }

    const server = node.details?.['serverSites'];
    const client = node.details?.['clientSites'];
    const hasServer = Array.isArray(server) && server.length > 0;
    const hasClient = Array.isArray(client) && client.length > 0;
    if (hasServer && hasClient) continue;

    const missing = hasServer ? 'client' : 'server';
    const reached = hasServer ? server : hasClient ? client : [];
    violations.push({
      code: 'CRAFT_HANDSHAKE_MISSING_COUNTERPART',
      message: `CRAFT_HANDSHAKE_MISSING_COUNTERPART: handshake "${node.label}" has no ${missing} counterpart${
        reached.length
          ? ` (only ${reached.join(', ')})`
          : ' (nothing references it)'
      }. A handshake exists to be honoured on both sides; one side alone means the other silently sends, or expects, nothing.`,
      name: String(node.label),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  const byName = new Map<string, DependencyGraphNode[]>();
  for (const node of handshakes) {
    const name = node.details?.['handshakeName'];
    if (typeof name !== 'string') continue;
    byName.set(name, [...(byName.get(name) ?? []), node]);
  }
  for (const [name, nodes] of byName) {
    if (nodes.length < 2) continue;
    const node = nodes[0];
    if (!node) continue;
    violations.push({
      code: 'CRAFT_HANDSHAKE_DUPLICATE_NAME',
      message: `CRAFT_HANDSHAKE_DUPLICATE_NAME: handshake "${name}" is declared ${nodes.length} times (${nodes
        .map((candidate) => relativeGraphPath(graph, candidate.filePath) ?? '?')
        .sort()
        .join(
          ', ',
        )}). A handshake is declared once and referenced from both sides; two declarations mean the two sides can agree on a name while sharing nothing.`,
      name,
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  return violations;
}

export function assertCraftHandshake(graph: DependencyGraph): void {
  const violations = craftHandshakeViolations(graph);
  if (violations.length === 0) return;
  throw new Error(violations.map((violation) => violation.message).join('\n'));
}

export type RouteDiProofViolationKind =
  | 'missing-di-proof'
  | 'unarmed-mapper'
  | 'missing-pending-proof'
  | 'missing-error-proof'
  | 'missing-exception-assert'
  | 'missing-global-error-proof'
  | 'missing-route-load-error-proof';

export type RouteDiProofViolation = {
  kind: RouteDiProofViolationKind;
  label: string;
  filePath?: string;
  line?: number;
};

export function routeDiProofViolations(
  graph: DependencyGraph,
): RouteDiProofViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const incomingChecks = new Map<string, DependencyGraphEdge[]>();
  const incomingContains = new Map<string, DependencyGraphEdge[]>();
  for (const edge of graph.edges) {
    if (edge.kind === 'checks') {
      const list = incomingChecks.get(edge.to) ?? [];
      list.push(edge);
      incomingChecks.set(edge.to, list);
    }
    if (edge.kind === 'contains') {
      const list = incomingContains.get(edge.to) ?? [];
      list.push(edge);
      incomingContains.set(edge.to, list);
    }
  }

  const isArmedMapper = (mapperId: string): boolean => {
    return (incomingContains.get(mapperId) ?? []).some(
      (edge) => nodesById.get(edge.from)?.details?.['mechanism'] === 'CanRun',
    );
  };

  const location = (node: DependencyGraphNode) => ({
    filePath: relativeGraphPath(graph, node.filePath),
    line: node.line,
  });

  const violations: RouteDiProofViolation[] = [];
  for (const node of graph.nodes) {
    if (node.kind !== 'route') continue;
    const checks = incomingChecks.get(node.id) ?? [];
    const diChecks = checks.filter((edge) => {
      const mechanism = nodesById.get(edge.from)?.details?.['mechanism'];
      return (
        mechanism === 'ValidateCascadeRoutesFile' ||
        mechanism === 'RouteCheckedDI' ||
        mechanism === 'RouteExceptionComponentCheckedDI'
      );
    });
    const componentChecks = diChecks.filter(
      (edge) =>
        edge.details?.['target'] !== 'pending' &&
        edge.details?.['target'] !== 'error',
    );
    if (node.details?.['hasComponent']) {
      if (componentChecks.length === 0) {
        violations.push({
          kind: 'missing-di-proof',
          label: String(node.details['path'] ?? node.label),
          ...location(node),
        });
      } else if (!componentChecks.some((edge) => isArmedMapper(edge.from))) {
        violations.push({
          kind: 'unarmed-mapper',
          label: String(node.details['path'] ?? node.label),
          ...location(node),
        });
      }
    }
    if (node.details?.['hasPendingComponent']) {
      const pendingChecks = diChecks.filter(
        (edge) => edge.details?.['target'] === 'pending',
      );
      if (
        pendingChecks.length === 0 ||
        !pendingChecks.some((edge) => isArmedMapper(edge.from))
      ) {
        violations.push({
          kind: 'missing-pending-proof',
          label: String(node.details['path'] ?? node.label),
          ...location(node),
        });
      }
    }
    if (node.details?.['hasErrorComponent']) {
      const errorChecks = diChecks.filter(
        (edge) => edge.details?.['target'] === 'error',
      );
      if (
        errorChecks.length === 0 ||
        !errorChecks.some((edge) => isArmedMapper(edge.from))
      ) {
        violations.push({
          kind: 'missing-error-proof',
          label: String(node.details['path'] ?? node.label),
          ...location(node),
        });
      }
    }
  }

  const collections = new Map<string, DependencyGraphNode[]>();
  for (const node of graph.nodes) {
    if (node.kind !== 'route') continue;
    const key = `${node.filePath ?? ''}::${String(node.details?.['routesName'] ?? '')}`;
    const list = collections.get(key) ?? [];
    list.push(node);
    collections.set(key, list);
  }
  for (const [, routes] of collections) {
    const representative = routes[0];
    if (!representative) continue;
    const hasAssert = routes.some((route) =>
      (incomingChecks.get(route.id) ?? []).some(
        (edge) =>
          nodesById.get(edge.from)?.details?.['mechanism'] ===
          'assertExhaustiveRouteExceptions',
      ),
    );
    if (!hasAssert) {
      violations.push({
        kind: 'missing-exception-assert',
        label: String(
          representative.details?.['routesName'] ?? representative.label,
        ),
        ...location(representative),
      });
    }
  }

  for (const node of graph.nodes) {
    if (node.kind !== 'app-config') continue;
    const checks = incomingChecks.get(node.id) ?? [];
    const armedTarget = (target: string) =>
      checks.some(
        (edge) =>
          edge.details?.['target'] === target &&
          nodesById.get(edge.from)?.details?.['mechanism'] ===
            'RouteExceptionComponentCheckedDI' &&
          isArmedMapper(edge.from),
      );
    if (node.details?.['hasGlobalError'] && !armedTarget('global-error')) {
      violations.push({
        kind: 'missing-global-error-proof',
        label: String(node.details['globalErrorComponent'] ?? node.label),
        ...location(node),
      });
    }
    if (
      node.details?.['hasRouteLoadError'] &&
      !armedTarget('route-load-error')
    ) {
      violations.push({
        kind: 'missing-route-load-error-proof',
        label: String(node.details['routeLoadErrorComponent'] ?? node.label),
        ...location(node),
      });
    }
  }

  return violations;
}

export function assertRouteDiProofs(graph: DependencyGraph): void {
  const violations = routeDiProofViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        const suffix = at ? ` (${at})` : '';
        switch (violation.kind) {
          case 'missing-di-proof':
            return `Route ${JSON.stringify(violation.label)} is missing its DI proof.${suffix}`;
          case 'unarmed-mapper':
            return `Route ${JSON.stringify(violation.label)} has a DI mapper that is not armed with CanRun.${suffix}`;
          case 'missing-pending-proof':
            return `Route ${JSON.stringify(violation.label)} is missing its pending-component DI proof.${suffix}`;
          case 'missing-error-proof':
            return `Route ${JSON.stringify(violation.label)} is missing its error-component DI proof.${suffix}`;
          case 'missing-exception-assert':
            return `Route collection ${violation.label} is missing assertExhaustiveRouteExceptions.${suffix}`;
          case 'missing-global-error-proof':
            return `App config is missing an armed DI proof for its global error component ${violation.label}.${suffix}`;
          case 'missing-route-load-error-proof':
            return `App config is missing an armed DI proof for its route-load error component ${violation.label}.${suffix}`;
        }
      })
      .join('\n'),
  );
}

export type RouteComponentFileViolation = {
  kind: 'route-and-component-same-file' | 'components-share-file';
  route: string;
  component: string;
  components: readonly string[];
  routeFile: string;
  componentFile: string;
};

export function routeComponentFileViolations(
  graph: DependencyGraph,
): RouteComponentFileViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const routedComponents = graph.edges.flatMap((edge) => {
    if (edge.kind !== 'loads') return [];
    const route = nodesById.get(edge.from);
    const component = nodesById.get(edge.to);
    if (
      !route ||
      route.kind !== 'route' ||
      !component ||
      component.kind !== 'component' ||
      !route.filePath ||
      !component.filePath
    ) {
      return [];
    }
    return [
      {
        componentId: component.id,
        route: String(route.details?.['path'] ?? route.label),
        component: component.label,
        routeFile: relativeGraphPath(graph, route.filePath) ?? route.filePath,
        componentFile:
          relativeGraphPath(graph, component.filePath) ?? component.filePath,
      },
    ];
  });

  const routeAndComponentViolations = routedComponents
    .filter((candidate) => candidate.routeFile === candidate.componentFile)
    .map(
      (candidate): RouteComponentFileViolation => ({
        kind: 'route-and-component-same-file',
        route: candidate.route,
        component: candidate.component,
        components: [candidate.component],
        routeFile: candidate.routeFile,
        componentFile: candidate.componentFile,
      }),
    );

  const componentsByFile = new Map<string, typeof routedComponents>();
  for (const candidate of routedComponents) {
    const candidates = componentsByFile.get(candidate.componentFile) ?? [];
    candidates.push(candidate);
    componentsByFile.set(candidate.componentFile, candidates);
  }

  const sharedFileViolations: RouteComponentFileViolation[] = [];
  for (const candidates of componentsByFile.values()) {
    const uniqueComponents = [
      ...new Map(
        candidates.map((candidate) => [candidate.componentId, candidate]),
      ).values(),
    ];
    if (uniqueComponents.length < 2) continue;
    const first = uniqueComponents[0];
    if (!first) continue;
    sharedFileViolations.push({
      kind: 'components-share-file',
      route: uniqueComponents.map((candidate) => candidate.route).join(', '),
      component: uniqueComponents
        .map((candidate) => candidate.component)
        .join(', '),
      components: uniqueComponents.map((candidate) => candidate.component),
      routeFile: first.routeFile,
      componentFile: first.componentFile,
    });
  }

  return [...routeAndComponentViolations, ...sharedFileViolations];
}

export function assertRouteComponentsInSeparateFiles(
  graph: DependencyGraph,
): void {
  const violations = routeComponentFileViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) =>
        violation.kind === 'components-share-file'
          ? `Routes ${JSON.stringify(violation.route)} load multiple page components (${JSON.stringify(violation.component)}) from the same component file ${violation.componentFile}. Each routed page component must have its own file.`
          : `Route ${JSON.stringify(violation.route)} loads component ${JSON.stringify(violation.component)} from the same file ${violation.routeFile}. Route definitions and page components must be in separate files.`,
      )
      .join('\n'),
  );
}

export type LazyRouteImportOptions = {
  /** Application source entry points, relative to `graph.rootDir` or absolute. */
  readonly entryPoints: readonly string[];
};

export type LazyRouteImportViolation = {
  readonly lazyTarget: string;
  readonly lazyRoute: string;
  readonly importPath: readonly string[];
};

/**
 * Finds modules loaded by route-level dynamic imports, then makes sure neither
 * the application entry points nor another lazy route target statically
 * imports them. This is a source-graph guarantee; bundler chunk configuration
 * can still affect the emitted files.
 */
export function lazyRouteImportViolations(
  graph: DependencyGraph,
  options: LazyRouteImportOptions,
): LazyRouteImportViolation[] {
  const configFile = ts.readConfigFile(graph.tsConfigFilePath, ts.sys.readFile);
  if (configFile.error) {
    throw new Error(
      `Could not read TypeScript config ${graph.tsConfigFilePath}: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n')}`,
    );
  }
  const parsedConfig = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    dirname(graph.tsConfigFilePath),
    undefined,
    graph.tsConfigFilePath,
  );
  if (parsedConfig.errors.length > 0) {
    throw new Error(
      `Could not parse TypeScript config ${graph.tsConfigFilePath}: ${parsedConfig.errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('; ')}`,
    );
  }

  const program = ts.createProgram({
    rootNames: parsedConfig.fileNames,
    options: parsedConfig.options,
  });
  const sourceFiles = new Map(
    program
      .getSourceFiles()
      .filter((sourceFile) => !sourceFile.isDeclarationFile)
      .map((sourceFile) => [resolve(sourceFile.fileName), sourceFile]),
  );
  const resolveModule = (
    specifier: string,
    containingFile: string,
  ): string | undefined => {
    const result = ts.resolveModuleName(
      specifier,
      containingFile,
      parsedConfig.options,
      ts.sys,
    ).resolvedModule;
    if (!result) return undefined;
    const target = resolve(result.resolvedFileName);
    return sourceFiles.has(target) ? target : undefined;
  };
  const moduleSpecifier = (
    node: ts.Expression | undefined,
  ): string | undefined =>
    node && ts.isStringLiteralLike(node) ? node.text : undefined;

  const staticImportCache = new Map<string, string[]>();
  const staticImports = (sourceFile: ts.SourceFile): string[] => {
    const cached = staticImportCache.get(sourceFile.fileName);
    if (cached) return cached;
    const targets = new Set<string>();
    for (const statement of sourceFile.statements) {
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        const onlyTypes = Boolean(
          clause &&
            (clause.isTypeOnly ||
              (!clause.name &&
                clause.namedBindings &&
                ts.isNamedImports(clause.namedBindings) &&
                clause.namedBindings.elements.length > 0 &&
                clause.namedBindings.elements.every(
                  (element) => element.isTypeOnly,
                ))),
        );
        if (onlyTypes) continue;
        const specifier = moduleSpecifier(statement.moduleSpecifier);
        const target =
          specifier && resolveModule(specifier, sourceFile.fileName);
        if (target) targets.add(target);
      } else if (ts.isExportDeclaration(statement)) {
        const onlyTypes =
          statement.isTypeOnly ||
          (statement.exportClause &&
            ts.isNamedExports(statement.exportClause) &&
            statement.exportClause.elements.length > 0 &&
            statement.exportClause.elements.every(
              (element) => element.isTypeOnly,
            ));
        if (onlyTypes) continue;
        const specifier = moduleSpecifier(statement.moduleSpecifier);
        const target =
          specifier && resolveModule(specifier, sourceFile.fileName);
        if (target) targets.add(target);
      } else if (
        ts.isImportEqualsDeclaration(statement) &&
        !statement.isTypeOnly &&
        ts.isExternalModuleReference(statement.moduleReference)
      ) {
        const specifier = moduleSpecifier(statement.moduleReference.expression);
        const target =
          specifier && resolveModule(specifier, sourceFile.fileName);
        if (target) targets.add(target);
      }
    }
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        node.arguments.length === 1
      ) {
        const specifier = moduleSpecifier(node.arguments[0]);
        const target =
          specifier && resolveModule(specifier, sourceFile.fileName);
        if (target) targets.add(target);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    const resolved = [...targets].sort();
    staticImportCache.set(sourceFile.fileName, resolved);
    return resolved;
  };

  const lazyTargets = new Map<string, Set<string>>();
  for (const route of graph.nodes.filter((node) => node.kind === 'route')) {
    if (!route.filePath) continue;
    const routeFile = sourceFiles.get(resolve(route.filePath));
    if (!routeFile) continue;
    const routeStartLine = route.line;
    const routeObject =
      routeStartLine === undefined
        ? undefined
        : findRouteObject(
            routeFile,
            routeStartLine,
            String(route.details?.['path'] ?? ''),
          );
    if (!routeObject) continue;
    for (const specifier of dynamicImportSpecifiers(routeObject)) {
      const target = resolveModule(specifier, routeFile.fileName);
      if (target) {
        const routes = lazyTargets.get(target) ?? new Set<string>();
        routes.add(
          `${route.label} (${relativeGraphPath(graph, route.filePath) ?? route.filePath})`,
        );
        lazyTargets.set(target, routes);
      }
    }
  }

  const entryFiles = options.entryPoints.map((entryPoint) => {
    const candidate = resolve(graph.rootDir, entryPoint);
    const sourceFile = sourceFiles.get(candidate);
    if (!sourceFile) {
      throw new Error(
        `Lazy route import check entry point ${entryPoint} is not in ${graph.tsConfigFilePath}.`,
      );
    }
    return candidate;
  });
  const violations = new Map<string, LazyRouteImportViolation>();
  const inspectFrom = (start: string, allowSelfTarget: boolean): void => {
    const parents = new Map<string, string | undefined>([[start, undefined]]);
    const queue = [start];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      if (!current) continue;
      const lazyTarget = lazyTargets.get(current);
      if (lazyTarget && !(allowSelfTarget && current === start)) {
        const importPath: string[] = [];
        let pathNode: string | undefined = current;
        while (pathNode) {
          importPath.unshift(relativeGraphPath(graph, pathNode) ?? pathNode);
          pathNode = parents.get(pathNode);
        }
        const key = `${start}:${current}`;
        violations.set(key, {
          lazyTarget: relativeGraphPath(graph, current) ?? current,
          lazyRoute: [...lazyTarget].sort().join(', '),
          importPath,
        });
      }
      const sourceFile = sourceFiles.get(current);
      if (!sourceFile) continue;
      for (const target of staticImports(sourceFile)) {
        if (parents.has(target)) continue;
        parents.set(target, current);
        queue.push(target);
      }
    }
  };

  for (const entryFile of entryFiles) inspectFrom(entryFile, false);
  for (const lazyTarget of lazyTargets.keys()) inspectFrom(lazyTarget, true);
  return [...violations.values()].sort((left, right) =>
    `${left.lazyRoute}:${left.importPath.join(' -> ')}`.localeCompare(
      `${right.lazyRoute}:${right.importPath.join(' -> ')}`,
    ),
  );
}

export function assertLazyRouteTargetsStayLazy(
  graph: DependencyGraph,
  options: LazyRouteImportOptions,
): void {
  const violations = lazyRouteImportViolations(graph, options);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map(
        ({ lazyRoute, lazyTarget, importPath }) =>
          `Lazy route ${JSON.stringify(lazyRoute)} targets ${lazyTarget}, but that module is statically reachable through ${importPath.join(' -> ')}. Remove the value import/re-export that crosses the lazy boundary, or keep the dependency behind a dynamic route import.`,
      )
      .join('\n'),
  );
}

function findRouteObject(
  sourceFile: ts.SourceFile,
  startLine: number,
  routePath: string,
): ts.ObjectLiteralExpression | undefined {
  const candidates: ts.ObjectLiteralExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isObjectLiteralExpression(node) &&
      sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line +
        1 ===
        startLine
    ) {
      candidates.push(node);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return (
    candidates.find((candidate) => routeObjectPath(candidate) === routePath) ??
    candidates[0]
  );
}

function routeObjectPath(
  object: ts.ObjectLiteralExpression,
): string | undefined {
  const pathProperty = object.properties.find(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      property.name.text === 'path',
  );
  if (pathProperty && ts.isStringLiteralLike(pathProperty.initializer)) {
    return pathProperty.initializer.text;
  }
  const parent = object.parent;
  if (
    parent &&
    ts.isCallExpression(parent) &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === 'craftRoute' &&
    parent.arguments[0] &&
    ts.isStringLiteralLike(parent.arguments[0])
  ) {
    return parent.arguments[0].text;
  }
  return undefined;
}

function dynamicImportSpecifiers(node: ts.Node): string[] {
  const specifiers = new Set<string>();
  const visit = (current: ts.Node): void => {
    const argument =
      ts.isCallExpression(current) && current.arguments.length === 1
        ? current.arguments[0]
        : undefined;
    if (
      ts.isCallExpression(current) &&
      current.expression.kind === ts.SyntaxKind.ImportKeyword &&
      argument &&
      ts.isStringLiteralLike(argument)
    ) {
      specifiers.add(argument.text);
    }
    ts.forEachChild(current, visit);
  };
  visit(node);
  return [...specifiers].sort();
}

export type HttpEndpointUniqueViolation = {
  id: string;
  label: string;
  method: string;
  url: string;
  callSites: readonly { ownerId?: string; filePath?: string; line?: number }[];
};

export function httpEndpointUniqueViolations(
  graph: DependencyGraph,
): HttpEndpointUniqueViolation[] {
  return graph.nodes
    .filter((node) => node.kind === 'http-endpoint')
    .flatMap((node): HttpEndpointUniqueViolation[] => {
      const callSites = Array.isArray(node.details?.['callSites'])
        ? (node.details[
            'callSites'
          ] as HttpEndpointUniqueViolation['callSites'])
        : [];
      if (callSites.length <= 1) return [];
      return [
        {
          id: node.id,
          label: node.label,
          method: String(node.details?.['method'] ?? ''),
          url: String(node.details?.['url'] ?? ''),
          callSites,
        },
      ];
    });
}

type ArchitectureMockEndpoint = {
  readonly method: string;
  readonly url: string;
  readonly mode: string;
  readonly response?: { readonly kind?: string; readonly exception?: string };
  readonly sequence?: readonly {
    readonly kind?: string;
    readonly exception?: string;
  }[];
};
type ArchitectureMocks = {
  readonly source?: string;
  readonly sources?: readonly string[];
  readonly endpoints: readonly ArchitectureMockEndpoint[];
};
export type VisualHappyPathArchitectureConfig = {
  readonly httpContracts?: Readonly<
    Record<
      string,
      {
        readonly method: string;
        readonly url: string;
        readonly exceptions: readonly string[];
      }
    >
  >;
  readonly viewports: Readonly<
    Record<string, { readonly width: number; readonly height: number }>
  >;
  readonly pages: readonly {
    readonly id: string;
    readonly route: string;
    readonly url: string;
    readonly component: string;
    readonly dependencies?: readonly string[];
    readonly mocks?: ArchitectureMocks;
    readonly scenarios?: readonly {
      readonly id: string;
      readonly category: string;
      readonly mocks: ArchitectureMocks;
      readonly steps: readonly {
        readonly action: string;
        readonly id?: string;
        readonly modal?: string;
      }[];
      readonly modals?: readonly {
        readonly id: string;
        readonly component: string;
      }[];
      readonly exception?: {
        readonly endpoint: string;
        readonly discriminant: string;
      };
    }[];
  }[];
};

export type VisualHappyPathArchitectureViolation = {
  readonly kind:
    | 'missing-scenario'
    | 'missing-capture'
    | 'missing-exception'
    | 'unresolved-http'
    | 'duplicate-scenario'
    | 'duplicate-capture'
    | 'missing-viewport'
    | 'invalid-viewport'
    | 'duplicate-page'
    | 'unknown-component'
    | 'missing-page'
    | 'fixture-file'
    | 'missing-http-mock'
    | 'non-happy-http-mock';
  readonly message: string;
};

const normalizedRoutePath = (path: string): string =>
  path === '/' ? '' : path.replace(/^\//, '').replace(/\/$/, '');

const configuredComponentExists = (
  graph: DependencyGraph,
  component: string,
): boolean =>
  graph.nodes.some((node) => {
    if (node.kind !== 'component') return false;
    if (node.id === component) return true;
    const relativeFile = relativeGraphPath(graph, node.filePath);
    return (
      relativeFile !== undefined &&
      component === `component:${relativeFile}:${node.label}`
    );
  });

const fixtureUsageCache = new WeakMap<DependencyGraph, Map<string, boolean>>();
function fixtureExportIsUsed(
  graph: DependencyGraph,
  source: string,
  scenarioId: string,
): boolean {
  const cache = fixtureUsageCache.get(graph) ?? new Map<string, boolean>();
  fixtureUsageCache.set(graph, cache);
  const cacheKey = `${source}#${scenarioId}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey)!;
  const configPath = resolve(graph.rootDir, graph.tsConfigFilePath);
  const raw = ts.readConfigFile(configPath, ts.sys.readFile);
  if (raw.error) return false;
  const parsed = ts.parseJsonConfigFileContent(
    raw.config,
    ts.sys,
    dirname(configPath),
  );
  const file = resolve(graph.rootDir, source);
  const configCandidates = [
    resolve(dirname(configPath), 'review-attest.config.ts'),
    resolve(graph.rootDir, 'review-attest.config.ts'),
  ].filter((path) => existsSync(path));
  const program = ts.createProgram(
    [...parsed.fileNames, ...configCandidates, file],
    parsed.options,
  );
  const checker = program.getTypeChecker();
  const fixture = program.getSourceFile(file);
  const module = fixture && checker.getSymbolAtLocation(fixture);
  if (!module) return false;
  const exports = new Set(
    checker
      .getExportsOfModule(module)
      .map((s) =>
        s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s,
      ),
  );
  let used = false;
  const resolvesToFixture = (
    node: ts.Node,
    seen = new Set<ts.Node>(),
  ): boolean => {
    if (seen.has(node) || seen.size > 2000 || ts.isTypeNode(node)) return false;
    seen.add(node);
    if (ts.isIdentifier(node)) {
      let symbol = checker.getSymbolAtLocation(node);
      if (symbol?.flags && symbol.flags & ts.SymbolFlags.Alias)
        symbol = checker.getAliasedSymbol(symbol);
      if (symbol && exports.has(symbol)) return true;
      for (const declaration of symbol?.declarations ?? []) {
        if (
          ts.isVariableDeclaration(declaration) &&
          declaration.initializer &&
          resolvesToFixture(declaration.initializer, seen)
        )
          return true;
        if (
          ts.isFunctionDeclaration(declaration) &&
          declaration.body &&
          resolvesToFixture(declaration.body, seen)
        )
          return true;
      }
    }
    let found = false;
    ts.forEachChild(node, (child) => {
      if (!found && resolvesToFixture(child, seen)) found = true;
    });
    return found;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const property = (name: string) =>
        node.properties.find(
          (p) =>
            ts.isPropertyAssignment(p) &&
            p.name.getText().replace(/['"]/g, '') === name,
        ) as ts.PropertyAssignment | undefined;
      const id = property('id')?.initializer;
      const category = property('category');
      const mocks =
        property('mocks')?.initializer ??
        node.properties.find(
          (p) => ts.isShorthandPropertyAssignment(p) && p.name.text === 'mocks',
        );
      if (
        id &&
        category &&
        mocks &&
        checker.getTypeAtLocation(id).isStringLiteral() &&
        (checker.getTypeAtLocation(id) as ts.StringLiteralType).value ===
          scenarioId
      )
        used ||= resolvesToFixture(mocks);
    }
    if (!ts.isTypeNode(node)) ts.forEachChild(node, visit);
  };
  for (const candidate of program.getSourceFiles())
    if (
      !candidate.isDeclarationFile &&
      !candidate.fileName.includes('/node_modules/')
    )
      visit(candidate);
  cache.set(cacheKey, used);
  return used;
}

/**
 * Checks the application-level contract behind the visual review overview.
 *
 * This intentionally consumes a plain structural value: dev-tools must not
 * depend on style-testing, because style-testing already uses dev-tools for
 * its review model.
 */
export function visualHappyPathArchitectureViolations(
  graph: DependencyGraph,
  config: VisualHappyPathArchitectureConfig,
): VisualHappyPathArchitectureViolation[] {
  const violations: VisualHappyPathArchitectureViolation[] = [];
  const endpointContract = (endpoint: DependencyGraphNode) => {
    const explicit =
      config.httpContracts?.[
        `${relativeGraphPath(graph, endpoint.filePath)}:${endpoint.line}`
      ];
    return (
      explicit ?? {
        method: String(endpoint.details?.['method'] ?? ''),
        url: String(endpoint.details?.['url'] ?? ''),
        exceptions:
          (endpoint.details?.['exceptions'] as readonly string[] | undefined) ??
          [],
      }
    );
  };

  if (!Object.keys(config.viewports).length)
    violations.push({
      kind: 'missing-viewport',
      message: 'Application viewports must not be empty.',
    });
  for (const [name, viewport] of Object.entries(config.viewports)) {
    if (
      !name.trim() ||
      !Number.isInteger(viewport.width) ||
      viewport.width < 1 ||
      !Number.isInteger(viewport.height) ||
      viewport.height < 1
    ) {
      violations.push({
        kind: 'invalid-viewport',
        message: `Visual viewport '${name}' needs positive integer dimensions.`,
      });
    }
  }
  const pageIds = new Set<string>();
  const coveredRoutes = new Set<string>();
  const mockedEndpoints = new Set<string>();
  const requiredEndpointIds = new Set<string>();
  for (const page of config.pages) {
    if (pageIds.has(page.id)) {
      violations.push({
        kind: 'duplicate-page',
        message: `Visual happy-path page id '${page.id}' is declared more than once.`,
      });
    }
    pageIds.add(page.id);
    coveredRoutes.add(normalizedRoutePath(page.route));
    if (page.scenarios) {
      if (!page.scenarios.some((s) => s.category === 'happy-path'))
        violations.push({
          kind: 'missing-scenario',
          message: `Page '${page.id}' needs a happy path.`,
        });
      const ids = new Set<string>();
      for (const scenario of page.scenarios) {
        const where = `${page.id}/${scenario.id}`;
        if (!scenario.id.trim() || ids.has(scenario.id))
          violations.push({
            kind: 'duplicate-scenario',
            message: `Ambiguous scenario '${where}'.`,
          });
        ids.add(scenario.id);
        const captures = scenario.steps.filter((s) => s.action === 'capture');
        if (!captures.length)
          violations.push({
            kind: 'missing-capture',
            message: `Scenario '${where}' needs a capture.`,
          });
        const captureIds = new Set<string>();
        for (const capture of captures) {
          if (!capture.id?.trim() || captureIds.has(capture.id))
            violations.push({
              kind: 'duplicate-capture',
              message: `Ambiguous capture in '${where}'.`,
            });
          captureIds.add(capture.id ?? '');
        }
        const roots = [
          page.component,
          ...(page.dependencies ?? []),
          ...(scenario.modals ?? []).map((m) => m.component),
        ];
        for (const modal of scenario.modals ?? [])
          if (!captures.some((c) => c.modal === modal.id))
            violations.push({
              kind: 'missing-capture',
              message: `Modal '${modal.id}' in '${where}' needs a capture.`,
            });
        const reachable = new Set<string>();
        const visit = (id: string): void => {
          if (reachable.has(id)) return;
          reachable.add(id);
          for (const edge of graph.edges)
            if (edge.from === id && edge.kind !== 'provides') visit(edge.to);
        };
        for (const root of roots) {
          const node = graph.nodes.find(
            (n) =>
              n.id === root ||
              root ===
                `component:${relativeGraphPath(graph, n.filePath)}:${n.label}`,
          );
          if (node) visit(node.id);
          else
            violations.push({
              kind: 'unknown-component',
              message: `Unknown component '${root}' in '${where}'.`,
            });
        }
        const sources =
          scenario.mocks.sources ??
          (scenario.mocks.source ? [scenario.mocks.source] : []);
        if (!sources.length)
          violations.push({
            kind: 'fixture-file',
            message: `Scenario '${where}' needs imported fixtures.`,
          });
        for (const source of sources) {
          if (
            !/\.(mocks|happy-path)\.ts$/.test(source) ||
            !existsSync(resolve(graph.rootDir, source)) ||
            !fixtureExportIsUsed(graph, source, scenario.id)
          ) {
            violations.push({
              kind: 'fixture-file',
              message: `Fixture '${source}' for '${where}' must exist and its exports must be used through imports.`,
            });
          }
        }
        for (const endpoint of scenario.mocks.endpoints) {
          const responses =
            endpoint.sequence ?? (endpoint.response ? [endpoint.response] : []);
          if (responses.some((r) => r.kind === 'success'))
            mockedEndpoints.add(
              `${endpoint.method.toUpperCase()} ${endpoint.url}`,
            );
        }
        for (const endpoint of graph.nodes.filter(
          (n) => n.kind === 'http-endpoint' && reachable.has(n.id),
        )) {
          requiredEndpointIds.add(endpoint.id);
          const contract = endpointContract(endpoint);
          const key = `${contract.method.toUpperCase()} ${contract.url}`;
          const treatments = scenario.mocks.endpoints.filter(
            (e) => `${e.method.toUpperCase()} ${e.url}` === key,
          );
          if (!treatments.length)
            violations.push({
              kind: 'missing-http-mock',
              message: `Scenario '${where}' must mock or explicitly mark unused '${key}'.`,
            });
          if (
            endpoint.details?.['unresolved'] &&
            !config.httpContracts?.[
              `${relativeGraphPath(graph, endpoint.filePath)}:${endpoint.line}`
            ]
          )
            violations.push({
              kind: 'unresolved-http',
              message: `Cannot analyze '${key}' in '${where}'; declare an explicit HTTP contract.`,
            });
          for (const exception of contract.exceptions) {
            const covered = page.scenarios.some(
              (s) =>
                s.category === 'exception' &&
                s.exception?.endpoint === key &&
                s.exception.discriminant === exception &&
                s.mocks.endpoints.some(
                  (e) =>
                    `${e.method.toUpperCase()} ${e.url}` === key &&
                    (e.sequence ?? (e.response ? [e.response] : [])).some(
                      (r) =>
                        r.kind === 'exception' && r.exception === exception,
                    ),
                ),
            );
            if (!covered)
              violations.push({
                kind: 'missing-exception',
                message: `Page '${page.id}' needs mock and scenario coverage for '${key}' exception '${exception}'.`,
              });
          }
        }
      }
    }

    if (!configuredComponentExists(graph, page.component)) {
      violations.push({
        kind: 'unknown-component',
        message: `Visual happy-path page '${page.id}' points at unknown component '${page.component}'.`,
      });
    }
    if (page.mocks && !page.mocks.source?.endsWith('.happy-path.ts')) {
      violations.push({
        kind: 'fixture-file',
        message: `Visual happy-path page '${page.id}' must keep its API dataset in a dedicated *.happy-path.ts file; received '${page.mocks.source}'.`,
      });
    }
    for (const endpoint of page.mocks?.endpoints ?? []) {
      const key = `${endpoint.method.toUpperCase()} ${endpoint.url}`;
      mockedEndpoints.add(key);
      if (endpoint.mode !== 'mock' || endpoint.response?.kind !== 'success') {
        violations.push({
          kind: 'non-happy-http-mock',
          message: `Visual happy-path page '${page.id}' must provide a successful mock for '${key}'.`,
        });
      }
    }
  }

  for (const route of graph.nodes.filter(
    (node) => node.kind === 'route' && node.details?.['hasComponent'] === true,
  )) {
    const path = normalizedRoutePath(String(route.details?.['path'] ?? ''));
    if (!coveredRoutes.has(path)) {
      violations.push({
        kind: 'missing-page',
        message: `Routed page '${path || '/'}' has no configured visual happy path.`,
      });
    }
  }

  for (const endpoint of graph.nodes.filter(
    (node) =>
      node.kind === 'http-endpoint' &&
      (config.pages.some((p) => !p.scenarios) ||
        requiredEndpointIds.has(node.id)),
  )) {
    const contract = endpointContract(endpoint);
    const key = `${contract.method.toUpperCase()} ${contract.url}`;
    if (
      endpoint.details?.['unresolved'] &&
      config.pages.some((p) => p.scenarios) &&
      !config.httpContracts?.[
        `${relativeGraphPath(graph, endpoint.filePath)}:${endpoint.line}`
      ]
    )
      violations.push({
        kind: 'unresolved-http',
        message: `HTTP call at ${relativeGraphPath(graph, endpoint.filePath)}:${endpoint.line} needs an explicit visual.app.httpContracts entry.`,
      });
    if (!mockedEndpoints.has(key)) {
      violations.push({
        kind: 'missing-http-mock',
        message: `Craft HTTP endpoint '${key}' has no visual happy-path dataset.`,
      });
    }
  }

  return violations;
}

export function assertVisualHappyPathArchitecture(
  graph: DependencyGraph,
  config: VisualHappyPathArchitectureConfig,
): void {
  const violations = visualHappyPathArchitectureViolations(graph, config);
  if (violations.length === 0) return;
  throw new Error(violations.map((violation) => violation.message).join('\n'));
}

export function assertHttpEndpointUnique(graph: DependencyGraph): void {
  const violations = httpEndpointUniqueViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const sites = violation.callSites
          .map((site) => [site.filePath, site.line].filter(Boolean).join(':'))
          .filter(Boolean)
          .join(', ');
        return `Duplicate HTTP ${violation.label} used twice${sites ? ` (${sites})` : ''}.`;
      })
      .join('\n'),
  );
}

export type CraftComputedPureViolation = {
  kind: 'calls' | 'writes';
  id: string;
  label: string;
  targetId: string;
  targetLabel: string;
  filePath?: string;
  line?: number;
};

export function craftComputedPureViolations(
  graph: DependencyGraph,
): CraftComputedPureViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const outgoing = indexEdges(graph.edges, 'from');
  return graph.nodes
    .filter(
      (node) =>
        node.kind === 'primitive' &&
        node.details?.['primitive'] === 'craftComputed',
    )
    .flatMap((node) =>
      (outgoing.get(node.id) ?? [])
        .filter((edge) => edge.kind === 'calls' || edge.kind === 'writes')
        .map((edge) => {
          const target = nodesById.get(edge.to);
          const name =
            typeof node.details?.['name'] === 'string'
              ? node.details['name']
              : node.label.replace(/^craftComputed:/, '');
          return {
            kind: edge.kind as 'calls' | 'writes',
            id: node.id,
            label: name,
            targetId: edge.to,
            targetLabel: target?.label ?? edge.to,
            filePath: node.filePath,
            line: node.line,
          };
        }),
    );
}

export function assertCraftComputedPure(graph: DependencyGraph): void {
  const violations = craftComputedPureViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const site = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        const action = violation.kind === 'writes' ? 'writes' : 'calls';
        return `craftComputed ${violation.label} ${action} ${violation.targetLabel}${site ? ` (${site})` : ''}.`;
      })
      .join('\n'),
  );
}

export type SourceTriggerOwnershipViolation = {
  sourceId: string;
  sourceLabel: string;
  writerId: string;
  writerLabel: string;
  filePath?: string;
  line?: number;
};

/** A source event must enter the app through a template event action. */
export function sourceTriggerOwnershipViolations(
  graph: DependencyGraph,
): SourceTriggerOwnershipViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const sources = new Set(
    graph.nodes.filter((node) => node.kind === 'source').map((node) => node.id),
  );

  const outgoing = indexEdges(graph.edges, 'from');
  const incoming = indexEdges(graph.edges, 'to');
  const templateEventTargets = graph.edges
    .filter(
      (edge) =>
        (edge.kind === 'calls' || edge.kind === 'uses-property') &&
        nodesById.get(edge.from)?.kind === 'component' &&
        edge.details?.['usage'] === 'template' &&
        typeof edge.details?.['templateEventHandlerId'] === 'string',
    )
    .map((edge) => edge.to);

  const reachesWriter = (
    from: string,
    writer: DependencyGraphNode,
    visited = new Set<string>(),
  ): boolean => {
    if (from === writer.id) return true;
    if (visited.has(from)) return false;
    visited.add(from);
    const target = nodesById.get(from);
    const methodName = writer.details?.['name'];
    if (target?.kind === 'property' && typeof methodName === 'string') {
      const owner = incoming
        .get(target.id)
        ?.find((edge) => edge.kind === 'contains');
      const member =
        target.details?.['member'] ?? target.label.split('.').at(-1);
      if (member === methodName && owner?.from === writer.details?.['ownerId'])
        return true;
    }
    return (outgoing.get(from) ?? []).some(
      (edge) =>
        edge.kind === 'calls' &&
        (edge.details?.['forwardedAlias'] === true ||
          (nodesById.get(from)?.kind === 'primitive' &&
            nodesById.get(from)?.details?.['primitive'] === 'craftMethod')) &&
        reachesWriter(edge.to, writer, visited),
    );
  };
  return graph.edges.flatMap((edge) => {
    if (edge.kind !== 'writes' || !sources.has(edge.to)) return [];
    const writer = nodesById.get(edge.from);
    const source = nodesById.get(edge.to);
    if (!writer || !source) return [];

    const directTemplateAction =
      edge.details?.['usage'] === 'template' &&
      typeof edge.details?.['templateEventHandlerId'] === 'string';
    const methodUsedByTemplate =
      writer.kind === 'primitive' &&
      templateEventTargets.some((target) => reachesWriter(target, writer));
    if (directTemplateAction || methodUsedByTemplate) return [];

    const callSite = edge.details?.['callSite'];
    const location =
      callSite && typeof callSite === 'object'
        ? (callSite as Record<string, unknown>)
        : undefined;
    const filePath =
      typeof location?.['filePath'] === 'string'
        ? relativeGraphPath(graph, location['filePath'])
        : relativeGraphPath(graph, writer.filePath);
    const line =
      typeof location?.['line'] === 'number' ? location['line'] : writer.line;

    return [
      {
        sourceId: source.id,
        sourceLabel: source.label,
        writerId: writer.id,
        writerLabel: writer.label,
        ...(filePath ? { filePath } : {}),
        ...(line !== undefined ? { line } : {}),
      },
    ];
  });
}

export function assertSourceTriggerOwnership(graph: DependencyGraph): void {
  const violations = sourceTriggerOwnershipViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        return `Source ${violation.sourceLabel} is emitted from ${violation.writerLabel}${at ? ` (${at})` : ''} without a template event owner. Emit it from a template event handler or from a method bound to that event.`;
      })
      .join('\n'),
  );
}

export type PrimitiveMethodUsageSite = {
  ownerId: string;
  filePath: string;
  line: number;
  offset?: number;
};

export type PrimitiveMethodUsageViolation = {
  primitiveId: string;
  primitiveLabel: string;
  method: string;
  callSites: readonly PrimitiveMethodUsageSite[];
};

/**
 * The nodes a call to a primitive's method can resolve to: its property, and,
 * when an insertion yields it (`yield* craftMethod('increment', …)`), the
 * craftMethod primitive its owner contains.
 */
function primitiveMethodNodeIds(
  outgoing: ReadonlyMap<string, readonly DependencyGraphEdge[]>,
  nodesById: ReadonlyMap<string, DependencyGraphNode>,
  propertyId: string,
  primitiveId: string,
  method: string,
): ReadonlySet<string> {
  return new Set([
    propertyId,
    ...(outgoing.get(primitiveId) ?? [])
      .filter(
        (edge) =>
          edge.kind === 'contains' &&
          nodesById.get(edge.to)?.details?.['primitive'] === 'craftMethod' &&
          nodesById.get(edge.to)?.details?.['name'] === method,
      )
      .map((edge) => edge.to),
  ]);
}

export function primitiveMethodUsageViolations(
  graph: DependencyGraph,
): PrimitiveMethodUsageViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const methodProperties = new Map<
    string,
    { primitive: DependencyGraphNode; method: string }
  >();
  const outgoing = indexEdges(graph.edges, 'from');
  const incoming = indexEdges(graph.edges, 'to');
  // Call sites are reported in graph order, across all targets of a method.
  const calls = graph.edges.filter((edge) => edge.kind === 'calls');
  const callRank = new Map(calls.map((edge, rank) => [edge, rank]));
  const callsTo = indexEdges(calls, 'to');

  for (const property of graph.nodes) {
    if (
      property.kind !== 'property' ||
      property.details?.['exposedMethod'] !== true
    ) {
      continue;
    }
    const ownerEdge = incoming
      .get(property.id)
      ?.find((edge) => edge.kind === 'contains');
    const primitive = ownerEdge ? nodesById.get(ownerEdge.from) : undefined;
    if (!primitive || primitive.kind !== 'primitive') continue;
    const method = property.details?.['member'];
    if (typeof method !== 'string' || method.includes('.')) continue;
    methodProperties.set(property.id, { primitive, method });
  }

  return [...methodProperties.entries()].flatMap(
    ([propertyId, { primitive, method }]) => {
      const targets = primitiveMethodNodeIds(
        outgoing,
        nodesById,
        propertyId,
        primitive.id,
        method,
      );
      const callSites = [...targets]
        .flatMap((target) => callsTo.get(target) ?? [])
        .filter(
          (edge) =>
            // `craftExpose('push', toasts.push)` names the method, it does not
            // call it.
            edge.details?.['forwardedAlias'] !== true,
        )
        .sort(
          (left, right) =>
            (callRank.get(left) ?? 0) - (callRank.get(right) ?? 0),
        )
        .flatMap((edge) => {
          const detailedSites = readPrimitiveMethodCallSites(
            edge.details?.['callSites'],
          );
          if (detailedSites.length > 0) {
            return detailedSites.map((site) => ({
              ...site,
              filePath:
                relativeGraphPath(graph, site.filePath) ?? site.filePath,
              ownerId: site.ownerId ?? edge.from,
            }));
          }
          const owner = nodesById.get(edge.from);
          return owner?.filePath && owner.line !== undefined
            ? [
                {
                  ownerId: edge.from,
                  filePath:
                    relativeGraphPath(graph, owner.filePath) ?? owner.filePath,
                  line: owner.line,
                },
              ]
            : [];
        });
      const uniqueSites = uniquePrimitiveMethodCallSites(callSites);
      return uniqueSites.length > 1
        ? [
            {
              primitiveId: primitive.id,
              primitiveLabel: primitive.label,
              method,
              callSites: uniqueSites,
            },
          ]
        : [];
    },
  );
}

export function assertPrimitiveMethodsUsedOnce(graph: DependencyGraph): void {
  const violations = primitiveMethodUsageViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const sites = violation.callSites
          .map((site) => `${site.filePath}:${site.line}`)
          .join(', ');
        return `Primitive method ${violation.primitiveLabel}.${violation.method} is reused at multiple call sites (directly or through an alias/template context) (${sites}). Create one context-specific insertion method per call site.`;
      })
      .join('\n'),
  );
}

export type UnusedPrimitiveMethodViolation = {
  primitiveId: string;
  primitiveLabel: string;
  method: string;
  filePath: string;
  line: number;
};

export function unusedPrimitiveMethodViolations(
  graph: DependencyGraph,
): UnusedPrimitiveMethodViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const outgoing = indexEdges(graph.edges, 'from');
  const incoming = indexEdges(graph.edges, 'to');
  return graph.nodes.flatMap((property) => {
    if (
      property.kind !== 'property' ||
      property.details?.['exposedMethod'] !== true
    ) {
      return [];
    }
    const ownerEdge = incoming
      .get(property.id)
      ?.find((edge) => edge.kind === 'contains');
    const primitive = ownerEdge ? nodesById.get(ownerEdge.from) : undefined;
    const method = property.details?.['member'];
    if (
      !primitive ||
      primitive.kind !== 'primitive' ||
      typeof method !== 'string' ||
      method.includes('.')
    ) {
      return [];
    }
    const targets = primitiveMethodNodeIds(
      outgoing,
      nodesById,
      property.id,
      primitive.id,
      method,
    );
    if (
      [...targets].some((target) =>
        incoming.get(target)?.some((edge) => edge.kind !== 'contains'),
      )
    ) {
      return [];
    }
    return [
      {
        primitiveId: primitive.id,
        primitiveLabel: primitive.label,
        method,
        filePath:
          relativeGraphPath(graph, property.filePath ?? primitive.filePath) ??
          property.filePath ??
          primitive.filePath ??
          '',
        line: property.line ?? primitive.line ?? 0,
      },
    ];
  });
}

export function assertNoUnusedPrimitiveMethods(graph: DependencyGraph): void {
  const violations = unusedPrimitiveMethodViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map(
        (violation) =>
          `Primitive method ${violation.primitiveLabel}.${violation.method} is never used in this project (${violation.filePath}:${violation.line}). Remove it.`,
      )
      .join('\n'),
  );
}

function readPrimitiveMethodCallSites(
  value: unknown,
): PrimitiveMethodUsageSite[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const site = entry as Record<string, unknown>;
    return typeof site['filePath'] === 'string' &&
      typeof site['line'] === 'number'
      ? [
          {
            ownerId: typeof site['ownerId'] === 'string' ? site['ownerId'] : '',
            filePath: site['filePath'],
            line: site['line'],
            ...(typeof site['offset'] === 'number'
              ? { offset: site['offset'] }
              : {}),
          },
        ]
      : [];
  });
}

function uniquePrimitiveMethodCallSites(
  sites: readonly PrimitiveMethodUsageSite[],
): PrimitiveMethodUsageSite[] {
  const seen = new Set<string>();
  return sites.filter((site) => {
    const key = `${site.filePath}:${site.offset ?? site.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type DependencyCycle = {
  ids: readonly string[];
  labels: readonly string[];
};

export function dependencyCycleViolations(
  graph: DependencyGraph,
): DependencyCycle[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes) adjacency.set(node.id, []);
  for (const edge of graph.edges) {
    if (edge.kind !== 'depends-on') continue;
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
    if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
    adjacency.get(edge.from)?.push(edge.to);
  }

  const labelOf = (id: string) => nodesById.get(id)?.label ?? id;
  return stronglyConnectedComponents(adjacency).flatMap((component) => {
    const allowed = new Set(component);
    const cyclic =
      component.length > 1 ||
      (adjacency.get(component[0]) ?? []).some((neighbor) =>
        allowed.has(neighbor),
      );
    if (!cyclic) return [];
    const ids = cyclePath(component, adjacency);
    return [
      {
        ids,
        labels: ids.map(labelOf),
      },
    ];
  });
}

export function assertNoDependencyCycles(graph: DependencyGraph): void {
  const violations = dependencyCycleViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((cycle) => `Dependency cycle: ${cycle.labels.join(' -> ')}.`)
      .join('\n'),
  );
}

export type AppConfigRouteCycle = {
  appConfigFile: string;
  routeFile: string;
  routeLabels: readonly string[];
};

/**
 * App configuration owns route registration. A route module may expose route
 * metadata to the config, but the two modules must not import each other: the
 * cycle makes the inferred provider context unstable and invites manual DI
 * fallbacks.
 */
export function appConfigRouteCycleViolations(
  graph: DependencyGraph,
): AppConfigRouteCycle[] {
  const appConfigs = uniqueByFile(
    graph.nodes.filter((node) => node.kind === 'app-config'),
  );
  const routesByFile = new Map<string, DependencyGraphNode[]>();
  for (const node of graph.nodes) {
    if (node.kind !== 'route' || !node.filePath) continue;
    const routes = routesByFile.get(node.filePath) ?? [];
    routes.push(node);
    routesByFile.set(node.filePath, routes);
  }

  const violations: AppConfigRouteCycle[] = [];
  for (const appConfig of appConfigs) {
    if (!appConfig.filePath) continue;
    for (const [routeFile, routeNodes] of routesByFile) {
      if (
        !importsFile(appConfig.filePath, routeFile) ||
        !importsFile(routeFile, appConfig.filePath)
      ) {
        continue;
      }
      violations.push({
        appConfigFile: appConfig.filePath,
        routeFile,
        routeLabels: routeNodes.map(routePath),
      });
    }
  }
  return violations;
}

export function assertNoAppConfigRouteCycles(graph: DependencyGraph): void {
  const violations = appConfigRouteCycleViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map(
        (violation) =>
          `App config/routes dependency cycle: ${relativeGraphPath(graph, violation.appConfigFile)} -> ${relativeGraphPath(graph, violation.routeFile)} -> ${relativeGraphPath(graph, violation.appConfigFile)}. Remove the cycle so RouteCheckedDI can infer the application provider context; do not replace it with a manual provider list.`,
      )
      .join('\n'),
  );
}

function uniqueByFile(
  nodes: readonly DependencyGraphNode[],
): DependencyGraphNode[] {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    if (!node.filePath || seen.has(node.filePath)) return false;
    seen.add(node.filePath);
    return true;
  });
}

function importsFile(fromFile: string, targetFile: string): boolean {
  if (!existsSync(fromFile)) return false;
  const source = readFileSync(fromFile, 'utf8');
  const specifiers = source.matchAll(
    /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g,
  );
  for (const match of specifiers) {
    const specifier = match[1];
    if (!specifier?.startsWith('.')) continue;
    if (resolveImport(fromFile, specifier) === targetFile) return true;
  }
  return false;
}

function resolveImport(
  fromFile: string,
  specifier: string,
): string | undefined {
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.js`,
    `${base}.mjs`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ];
  return candidates.find(existsSync);
}

export type PathBoundaryConstraint = {
  source: string;
  onlyDependOn?: readonly string[];
  forbidTarget?: readonly string[];
};

export type PathBoundaryOptions = {
  edgeKinds?: readonly DependencyGraphEdgeKind[];
  constraints: readonly PathBoundaryConstraint[];
};

export type PathBoundaryViolation = {
  fromId: string;
  toId: string;
  fromLabel: string;
  toLabel: string;
  fromPath: string;
  toPath: string;
  edgeKind: DependencyGraphEdgeKind;
  source: string;
  reason: 'allowlist' | 'denylist';
};

export function pathBoundaryViolations(
  graph: DependencyGraph,
  options: PathBoundaryOptions,
): PathBoundaryViolation[] {
  const edgeKinds = new Set(options.edgeKinds ?? ['depends-on']);
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const violations: PathBoundaryViolation[] = [];

  for (const edge of graph.edges) {
    if (!edgeKinds.has(edge.kind)) continue;
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    if (!from || !to) continue;
    const fromPath = relativeGraphPath(graph, from.filePath);
    const toPath = relativeGraphPath(graph, to.filePath);
    if (!fromPath || !toPath) continue;

    for (const constraint of options.constraints) {
      if (
        constraint.onlyDependOn === undefined &&
        constraint.forbidTarget === undefined
      ) {
        continue;
      }
      const captures = matchPathGlob(constraint.source, fromPath);
      if (!captures) continue;

      const allowed = constraint.onlyDependOn;
      const forbidden = constraint.forbidTarget;
      const allowHit =
        allowed === undefined
          ? true
          : allowed.some((pattern) => matchPathGlob(pattern, toPath, captures));
      const forbidHit =
        forbidden !== undefined &&
        forbidden.some((pattern) => matchPathGlob(pattern, toPath, captures));

      if (allowHit && !forbidHit) continue;
      violations.push({
        fromId: from.id,
        toId: to.id,
        fromLabel: from.label,
        toLabel: to.label,
        fromPath,
        toPath,
        edgeKind: edge.kind,
        source: constraint.source,
        reason: forbidHit ? 'denylist' : 'allowlist',
      });
    }
  }

  return violations;
}

export function assertPathBoundaries(
  graph: DependencyGraph,
  options: PathBoundaryOptions,
): void {
  const violations = pathBoundaryViolations(graph, options);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map(
        (violation) =>
          `Path boundary: ${violation.fromLabel} -[${violation.edgeKind}]-> ${violation.toLabel} (${violation.fromPath} → ${violation.toPath}).`,
      )
      .join('\n'),
  );
}

export type NodeMetricName =
  | 'cyclomaticOwn'
  | 'cyclomaticTotal'
  | 'lines'
  | 'fanIn'
  | 'fanOut';

const NODE_METRIC_NAMES: readonly NodeMetricName[] = [
  'cyclomaticOwn',
  'cyclomaticTotal',
  'lines',
  'fanIn',
  'fanOut',
];

export type MetricThresholdOptions = {
  /** Inclusive maximum per metric. A metric left out is not checked. */
  max: Partial<Record<NodeMetricName, number>>;
  /** Restricts the check to these node kinds. Defaults to every kind. */
  kinds?: readonly DependencyGraphNodeKind[];
  /**
   * Exempted nodes: a node id, a node label, or a glob matched against the
   * repository-relative file path (`src/legacy/**`).
   */
  allow?: readonly string[];
};

export type MetricThresholdViolation = {
  nodeId: string;
  kind: DependencyGraphNodeKind;
  label: string;
  filePath: string;
  line: number;
  metric: NodeMetricName;
  value: number;
  max: number;
};

/**
 * Nodes above a metric threshold.
 *
 * A metric the graph could not compute is skipped: an unknown complexity can
 * neither pass nor fail a threshold, and reporting it as `0` would let it pass
 * in silence. `graph.diagnostics` lists the unmeasured kinds.
 */
export function metricThresholdViolations(
  graph: DependencyGraph,
  options: MetricThresholdOptions,
): MetricThresholdViolation[] {
  const kinds = options.kinds && new Set(options.kinds);
  const allow = options.allow ?? [];
  const violations: MetricThresholdViolation[] = [];
  for (const node of graph.nodes) {
    if (kinds && !kinds.has(node.kind)) continue;
    const path = relativeGraphPath(graph, node.filePath);
    if (isAllowedNode(node, path, allow)) continue;
    for (const metric of NODE_METRIC_NAMES) {
      const max = options.max[metric];
      const value = node.metrics?.[metric];
      if (max === undefined || value === undefined || value <= max) continue;
      violations.push({
        nodeId: node.id,
        kind: node.kind,
        label: node.label,
        filePath: path ?? node.filePath ?? '',
        line: node.line ?? 0,
        metric,
        value,
        max,
      });
    }
  }
  return violations;
}

export function assertMetricThresholds(
  graph: DependencyGraph,
  options: MetricThresholdOptions,
): void {
  if (
    graph.nodes.length > 0 &&
    graph.nodes.every((node) => node.metrics === undefined)
  ) {
    throw new Error(
      'Metric thresholds: this graph carries no metrics. Rebuild it with a @craft-ts/dev-tools version that computes them.',
    );
  }
  const violations = metricThresholdViolations(graph, options);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map(
        (violation) =>
          `Metric threshold: ${violation.kind} ${violation.label} has ${violation.metric} ${violation.value} > ${violation.max} (${violation.filePath}:${violation.line}).`,
      )
      .join('\n'),
  );
}

/** An allow entry is a node id, a node label, or a glob on the relative path. */
function isAllowedNode(
  node: DependencyGraphNode,
  relativePath: string | undefined,
  allow: readonly string[],
): boolean {
  return allow.some(
    (entry) =>
      entry === node.id ||
      entry === node.label ||
      (relativePath !== undefined &&
        matchPathGlob(entry, relativePath) !== null),
  );
}

export type UndocumentedNodeOptions = {
  kinds: readonly DependencyGraphNodeKind[];
  /** Also require a Markdown page citing the node (`createMarkdownDocsCollector`). */
  requireDocPage?: boolean;
  /** Node ids, labels, or globs on the repository-relative path. */
  allow?: readonly string[];
};

export type UndocumentedNodeViolation = {
  nodeId: string;
  kind: DependencyGraphNodeKind;
  label: string;
  filePath: string;
  line: number;
  missing: 'jsdoc' | 'doc-page';
};

/**
 * Nodes without a JSDoc summary, or without a page citing them.
 *
 * A node without a source range is skipped: its declaration could not be read,
 * so nothing is known about its documentation either way.
 */
export function undocumentedNodeViolations(
  graph: DependencyGraph,
  options: UndocumentedNodeOptions,
): UndocumentedNodeViolation[] {
  const kinds = new Set(options.kinds);
  const cited = new Set(
    graph.edges
      .filter((edge) => edge.kind === 'documents')
      .map((edge) => edge.to),
  );
  const violations: UndocumentedNodeViolation[] = [];
  for (const node of graph.nodes) {
    if (!kinds.has(node.kind) || node.endLine === undefined) continue;
    const path = relativeGraphPath(graph, node.filePath);
    if (isAllowedNode(node, path, options.allow ?? [])) continue;
    const base = {
      nodeId: node.id,
      kind: node.kind,
      label: node.label,
      filePath: path ?? node.filePath ?? '',
      line: node.line ?? 0,
    };
    if (!node.doc?.summary) violations.push({ ...base, missing: 'jsdoc' });
    if (options.requireDocPage && !cited.has(node.id)) {
      violations.push({ ...base, missing: 'doc-page' });
    }
  }
  return violations;
}

export function assertNodesDocumented(
  graph: DependencyGraph,
  options: UndocumentedNodeOptions,
): void {
  if (
    options.requireDocPage &&
    !graph.nodes.some((node) => node.kind === 'doc-page')
  ) {
    throw new Error(
      'Documentation: requireDocPage is set but the graph holds no doc-page node. Enable createMarkdownDocsCollector({ include }) or craft graph --docs.',
    );
  }
  const violations = undocumentedNodeViolations(graph, options);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map(
        (violation) =>
          `Undocumented ${violation.kind} ${violation.label}: ${
            violation.missing === 'jsdoc'
              ? 'no JSDoc summary'
              : 'no Markdown page cites it'
          } (${violation.filePath}:${violation.line}).`,
      )
      .join('\n'),
  );
}

export type MutationReactOnOptions = {
  allow?: readonly string[];
};

export type MutationReactOnViolation = {
  id: string;
  label: string;
  /** The waiver target that excuses this mutation alone: `primitive:Owner.name`. */
  target: `primitive:${string}`;
  filePath?: string;
  line?: number;
};

/**
 * The waiver target of a primitive: `primitive:<owner label>.<name>`, for
 * example `primitive:Session.logout`. Rules that report per primitive share
 * it, so a waiver excuses exactly one primitive.
 */
function primitiveWaiverTarget(
  graph: DependencyGraph,
  node: DependencyGraphNode,
): `primitive:${string}` {
  const ownerId = node.details?.['ownerId'];
  const owner = graph.nodes.find((candidate) => candidate.id === ownerId);
  return `primitive:${owner?.label ?? 'unknown'}.${node.details?.['name'] ?? node.label}`;
}

function mutationReactOnMessage(violation: MutationReactOnViolation): string {
  const at = [violation.filePath, violation.line].filter(Boolean).join(':');
  return (
    `Mutation ${violation.label} has no query or state reacting to it${at ? ` (${at})` : ''}. ` +
    `Add insertReactOnMutation(${violation.label}, …) to the query this write makes stale, ` +
    `or insertStateReactOnMutation(${violation.label}, …) to a state that owns purely local data. ` +
    `For a fire-and-forget write (logout, telemetry, export), waive this mutation alone in architecture/waivers.ts: ` +
    `{ rule: 'mutation-react-on', target: '${violation.target}', reason }.`
  );
}

export function mutationReactOnViolations(
  graph: DependencyGraph,
  options: MutationReactOnOptions = {},
): MutationReactOnViolation[] {
  const allowed = new Set(options.allow ?? []);
  return graph.nodes.flatMap((node) => {
    if (
      node.kind !== 'primitive' ||
      node.details?.['primitive'] !== 'mutation'
    ) {
      return [];
    }
    const name = primitiveDisplayName(node);
    if (allowed.has(name) || allowed.has(node.label)) return [];
    const reacts = graph.edges.some(
      (edge) =>
        edge.from === node.id &&
        edge.kind === 'triggers' &&
        edge.details?.['insertion'] === 'react-on-mutation',
    );
    if (reacts) return [];
    return [
      {
        id: node.id,
        label: name,
        target: primitiveWaiverTarget(graph, node),
        filePath: relativeGraphPath(graph, node.filePath),
        line: node.line,
      },
    ];
  });
}

export function assertMutationHasReactOn(
  graph: DependencyGraph,
  options: MutationReactOnOptions = {},
): void {
  const violations = mutationReactOnViolations(graph, options);
  if (violations.length === 0) return;
  throw new Error(violations.map(mutationReactOnMessage).join('\n'));
}

export type InputActionFormViolation = {
  componentId: string;
  componentLabel: string;
  filePath?: string;
  line?: number;
  inputBindings: readonly string[];
  actions: readonly string[];
};

/**
 * A form is required when a template input feeds a button-triggered mutation
 * or async process, either through the primitive's method dependencies or
 * values read at that button's call site. This is a graph-wide invariant
 * because the primitive and input state may be declared in services separate
 * from the component.
 */
export function inputActionFormViolations(
  graph: DependencyGraph,
): InputActionFormViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const containsParents = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.kind !== 'contains') continue;
    containsParents.set(edge.to, [
      ...(containsParents.get(edge.to) ?? []),
      edge.from,
    ]);
  }

  const primitiveRoot = (id: string): string => {
    const seen = new Set<string>();
    const visit = (current: string): string => {
      if (seen.has(current)) return current;
      seen.add(current);
      const node = nodesById.get(current);
      if (node?.kind === 'primitive') return current;

      if (node?.kind === 'property') {
        const member = String(
          node.details?.['member'] ?? node.details?.['path'] ?? '',
        ).split('.')[0];
        const service = findServiceAncestor(current, new Set());
        if (member && service) {
          const primitive = graph.nodes.find(
            (candidate) =>
              candidate.kind === 'primitive' &&
              candidate.details?.['ownerId'] === service &&
              candidate.details?.['name'] === member,
          );
          if (primitive) return primitive.id;
        }
      }

      for (const parent of containsParents.get(current) ?? []) {
        const root = visit(parent);
        if (nodesById.get(root)?.kind === 'primitive') return root;
      }
      return current;
    };
    const findServiceAncestor = (
      current: string,
      visited: Set<string>,
    ): string | undefined => {
      if (visited.has(current)) return undefined;
      visited.add(current);
      if (nodesById.get(current)?.kind === 'service') return current;
      for (const parent of containsParents.get(current) ?? []) {
        const service = findServiceAncestor(parent, visited);
        if (service) return service;
      }
      return undefined;
    };
    return visit(id);
  };

  const violations: InputActionFormViolation[] = [];
  const outgoing = indexEdges(graph.edges, 'from');
  for (const component of graph.nodes) {
    if (component.kind !== 'component') continue;

    const componentEdges = outgoing.get(component.id) ?? [];
    const inputEdges = componentEdges.filter(
      (edge) =>
        edge.details?.['usage'] === 'template' &&
        hasTemplateContext(edge, 'input-value'),
    );
    if (inputEdges.length === 0) continue;

    const actionEdges = componentEdges.filter(
      (edge) =>
        edge.details?.['usage'] === 'template' &&
        hasTemplateContext(edge, 'button-action') &&
        (edge.kind === 'calls' ||
          ['method', 'mutate'].includes(
            String(edge.details?.['path'] ?? '')
              .split('.')
              .at(-1) ?? '',
          )),
    );
    if (actionEdges.length === 0) continue;

    const inputRoots = new Set(
      inputEdges.map((edge) => primitiveRoot(edge.to)),
    );
    const inputReadsByHandler = componentEdges.filter(
      (edge) =>
        edge.details?.['usage'] === 'template' &&
        hasTemplateContext(edge, 'button-action') &&
        inputRoots.has(primitiveRoot(edge.to)),
    );
    const matchingActions = actionEdges.filter((edge) => {
      const actionRoot = primitiveRoot(edge.to);
      const action = nodesById.get(actionRoot);
      if (
        action?.kind !== 'primitive' ||
        !['mutation', 'asyncProcess'].includes(
          String(action.details?.['primitive']),
        )
      ) {
        return false;
      }

      const readsInputInActionMethod = (outgoing.get(actionRoot) ?? []).some(
        (dependency) =>
          dependency.details?.['resourceRole'] === 'method' &&
          inputRoots.has(primitiveRoot(dependency.to)),
      );
      const handlerIds = templateHandlerIds(edge, 'button-action');
      const readsInputAtCallSite = handlerIds.some((handlerId) =>
        inputReadsByHandler.some((read) =>
          templateHandlerIds(read, 'button-action').includes(handlerId),
        ),
      );
      return readsInputInActionMethod || readsInputAtCallSite;
    });
    if (matchingActions.length === 0) continue;

    violations.push({
      componentId: component.id,
      componentLabel: component.label,
      filePath: component.filePath,
      line: component.line,
      inputBindings: inputEdges.map((edge) => edge.to),
      actions: matchingActions.map((edge) => edge.to),
    });
  }
  return violations;
}

function hasTemplateContext(
  edge: DependencyGraphEdge,
  role: 'input-value' | 'button-action',
): boolean {
  if (edge.details?.['templateRole'] === role) return true;
  const contexts = edge.details?.['templateContexts'];
  return (
    Array.isArray(contexts) &&
    contexts.some(
      (context) =>
        context &&
        typeof context === 'object' &&
        (context as Record<string, unknown>)['role'] === role,
    )
  );
}

function templateHandlerIds(
  edge: DependencyGraphEdge,
  role: 'button-action',
): string[] {
  const ids = new Set<string>();
  if (
    edge.details?.['templateRole'] === role &&
    typeof edge.details?.['templateHandlerId'] === 'string'
  ) {
    ids.add(edge.details['templateHandlerId']);
  }
  const contexts = edge.details?.['templateContexts'];
  if (!Array.isArray(contexts)) return [...ids];
  for (const context of contexts) {
    if (!context || typeof context !== 'object') continue;
    const value = context as Record<string, unknown>;
    if (value['role'] === role && typeof value['handlerId'] === 'string') {
      ids.add(value['handlerId']);
    }
  }
  return [...ids];
}

export function assertInputActionForms(graph: DependencyGraph): void {
  const violations = inputActionFormViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        return `Component ${violation.componentLabel} has a button that directly triggers an input-dependent mutation or async process${at ? ` (${at})` : ''}. Use state(..., insertForm(...)) with insertFormSubmit(mutation) for mutations, render form('id', { *submit(event) { ... } }, [ ... ]), and submit with a type="submit" button instead of calling mutate(...) or method(...) from the button.`;
      })
      .join('\n'),
  );
}

export type PersistedUniqueViolation = {
  id: string;
  label: string;
  primitive: string;
  filePath?: string;
  line?: number;
};

export function persistedPrimitiveUniqueViolations(
  graph: DependencyGraph,
): PersistedUniqueViolation[] {
  return graph.nodes.flatMap((node) => {
    if (node.kind !== 'primitive' || node.details?.['persisted'] !== true) {
      return [];
    }
    if (node.details['persistedUnique'] === true) return [];
    const primitive =
      typeof node.details['primitive'] === 'string'
        ? node.details['primitive']
        : 'primitive';
    return [
      {
        id: node.id,
        label: primitiveDisplayName(node),
        primitive,
        filePath: relativeGraphPath(graph, node.filePath),
        line: node.line,
      },
    ];
  });
}

export function assertPersistedPrimitiveHasUnique(
  graph: DependencyGraph,
): void {
  const violations = persistedPrimitiveUniqueViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        return `Persisted ${violation.primitive} ${violation.label} is missing craftUnique${at ? ` (${at})` : ''}.`;
      })
      .join('\n'),
  );
}

export type InsertSelectUniqueViolation = {
  key: string;
  hostId: string;
  hostLabel: string;
  callSites: readonly { filePath?: string; line?: number }[];
};

export function insertSelectUniqueViolations(
  graph: DependencyGraph,
): InsertSelectUniqueViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const grouped = new Map<string, DependencyGraphNode[]>();
  for (const node of graph.nodes) {
    if (
      node.kind !== 'primitive' ||
      node.details?.['primitive'] !== 'insertSelect'
    ) {
      continue;
    }
    const parent = graph.edges.find(
      (edge) => edge.kind === 'contains' && edge.to === node.id,
    );
    const hostId = parent?.from ?? node.details?.['ownerId'];
    if (typeof hostId !== 'string') continue;
    const key = primitiveDisplayName(node);
    const groupKey = `${hostId}::${key}`;
    const list = grouped.get(groupKey) ?? [];
    list.push(node);
    grouped.set(groupKey, list);
  }
  return [...grouped.entries()].flatMap(([groupKey, nodes]) => {
    if (nodes.length <= 1) return [];
    const hostId = groupKey.slice(0, groupKey.indexOf('::'));
    const key = groupKey.slice(groupKey.indexOf('::') + 2);
    const host = nodesById.get(hostId);
    return [
      {
        key,
        hostId,
        hostLabel: host ? primitiveDisplayName(host) : hostId,
        callSites: nodes.map((node) => ({
          filePath: relativeGraphPath(graph, node.filePath),
          line: node.line,
        })),
      },
    ];
  });
}

export function assertInsertSelectUnique(graph: DependencyGraph): void {
  const violations = insertSelectUniqueViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const sites = violation.callSites
          .map((site) => [site.filePath, site.line].filter(Boolean).join(':'))
          .filter(Boolean)
          .join(', ');
        return `Duplicate insertSelect ${violation.key} on ${violation.hostLabel}${sites ? ` (${sites})` : ''}.`;
      })
      .join('\n'),
  );
}

export type CraftEffectNetworkViolation = {
  kind: 'http' | 'mutation';
  id: string;
  label: string;
  targetId: string;
  targetLabel: string;
  filePath?: string;
  line?: number;
};

export type LoaderRequirementContext = {
  graph: DependencyGraph;
  primitive: DependencyGraphNode;
  target: DependencyGraphNode;
  edge: DependencyGraphEdge;
};

export type LoaderRequirement = {
  /** Human-readable name used in the diagnostic. */
  label: string;
  /** Returns true when this target satisfies the requirement. */
  matches: (context: LoaderRequirementContext) => boolean;
};

export type PrimitiveLoaderRequirements = {
  /** Primitive names to check. Requirements are OR-ed for each primitive. */
  primitives: readonly string[];
  requirements: readonly LoaderRequirement[];
  /** Explicitly exempted primitive labels for intentional local-state examples. */
  allow?: readonly string[];
};

export type PrimitiveLoaderRequirementViolation = {
  primitive: string;
  id: string;
  label: string;
  missing: readonly string[];
  filePath?: string;
  line?: number;
};

/**
 * Checks that every selected resource has at least one qualifying dependency
 * from its `loader`. This is intentionally predicate-based: query/mutation
 * can use HTTP or server functions, while an Effect application can provide a
 * rule that recognises Effect services or another domain boundary.
 */
export function primitiveLoaderRequirementViolations(
  graph: DependencyGraph,
  rule: PrimitiveLoaderRequirements,
): PrimitiveLoaderRequirementViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const primitiveNames = new Set(rule.primitives);
  const allowed = new Set(rule.allow ?? []);
  return graph.nodes.flatMap((primitive) => {
    if (
      primitive.kind !== 'primitive' ||
      typeof primitive.details?.['primitive'] !== 'string' ||
      !primitiveNames.has(primitive.details['primitive'])
    ) {
      return [];
    }

    const label = primitiveDisplayName(primitive);
    if (allowed.has(label) || allowed.has(primitive.label)) return [];

    const loaderEdges = graph.edges.filter((edge) => {
      if (edge.from !== primitive.id) return false;
      const role = edge.details?.['resourceRole'];
      return role === 'loader';
    });
    const satisfied = loaderEdges.some((edge) => {
      const target = nodesById.get(edge.to);
      if (!target) return false;
      const context = { graph, primitive, target, edge };
      return rule.requirements.some((requirement) =>
        requirement.matches(context),
      );
    });
    if (satisfied) return [];

    return [
      {
        primitive: primitive.details['primitive'],
        id: primitive.id,
        label,
        missing: rule.requirements.map((requirement) => requirement.label),
        filePath: relativeGraphPath(graph, primitive.filePath),
        line: primitive.line,
      },
    ];
  });
}

export function assertPrimitiveLoaderRequirements(
  graph: DependencyGraph,
  rule: PrimitiveLoaderRequirements,
): void {
  const violations = primitiveLoaderRequirementViolations(graph, rule);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        const requirements =
          violation.missing.join(' or ') || 'a qualifying dependency';
        return `${violation.primitive} ${violation.label} loader must depend on ${requirements}${at ? ` (${at})` : ''}.`;
      })
      .join('\n'),
  );
}

const SERVER_STATE_LOADER_REQUIREMENTS: readonly LoaderRequirement[] = [
  {
    label: 'CraftHttpClient',
    matches: ({ graph, target }) =>
      target.kind === 'http-endpoint' ||
      reachesServerStateBoundary(graph, target.id),
  },
  {
    label: 'server function',
    matches: ({ graph, target }) =>
      target.kind === 'server-function-family' ||
      reachesServerStateBoundary(graph, target.id),
  },
];

function reachesServerStateBoundary(
  graph: DependencyGraph,
  nodeId: string,
  visited = new Set<string>(),
): boolean {
  if (visited.has(nodeId)) return false;
  visited.add(nodeId);
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (
    node?.kind === 'http-endpoint' ||
    node?.kind === 'server-function-family'
  ) {
    return true;
  }
  return graph.edges
    .filter(
      (edge) =>
        edge.from === nodeId &&
        (edge.kind === 'depends-on' || edge.kind === 'calls'),
    )
    .some((edge) => reachesServerStateBoundary(graph, edge.to, visited));
}

export function queryMutationServerStateViolations(
  graph: DependencyGraph,
): PrimitiveLoaderRequirementViolation[] {
  return primitiveLoaderRequirementViolations(graph, {
    primitives: ['query', 'mutation'],
    requirements: SERVER_STATE_LOADER_REQUIREMENTS,
  });
}

export function assertQueryMutationHasServerState(
  graph: DependencyGraph,
  options: Pick<PrimitiveLoaderRequirements, 'allow'> = {},
): void {
  assertPrimitiveLoaderRequirements(graph, {
    primitives: ['query', 'mutation'],
    requirements: SERVER_STATE_LOADER_REQUIREMENTS,
    ...options,
  });
}

export type ResourceParamsStateSelector =
  | string
  | {
      readonly name: string;
      readonly file?: string;
    };

export type ResourceParamsStateOptions = {
  /** Resource primitives whose params must not depend on local state. */
  readonly primitives?: readonly string[];
  /** Intentional state dependencies, preferably narrowed with a file path. */
  readonly allow?: readonly ResourceParamsStateSelector[];
};

export type ResourceParamsStateViolation = {
  resource: string;
  resourcePrimitive: string;
  state: string;
  stateFilePath?: string;
  stateLine?: number;
  filePath?: string;
  line?: number;
  path: readonly string[];
};

const RESOURCE_PARAMS_STATE_PRIMITIVES = ['query', 'asyncProcess'] as const;

export function resourceParamsStateViolations(
  graph: DependencyGraph,
  options: ResourceParamsStateOptions = {},
): ResourceParamsStateViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const primitives = new Set(
    options.primitives ?? RESOURCE_PARAMS_STATE_PRIMITIVES,
  );
  const allow = options.allow ?? [];
  const violations: ResourceParamsStateViolation[] = [];

  for (const resource of graph.nodes) {
    if (
      resource.kind !== 'primitive' ||
      typeof resource.details?.['primitive'] !== 'string' ||
      !primitives.has(resource.details['primitive'])
    ) {
      continue;
    }

    const paramsEdges = graph.edges.filter(
      (edge) =>
        edge.from === resource.id &&
        edge.kind === 'depends-on' &&
        edge.details?.['resourceRole'] === 'params',
    );
    for (const edge of paramsEdges) {
      const queue: { id: string; path: string[] }[] = [
        {
          id: edge.to,
          path: [resource.label, nodesById.get(edge.to)?.label ?? edge.to],
        },
      ];
      const visited = new Set<string>();

      while (queue.length > 0) {
        const current = queue.shift();
        if (!current || visited.has(current.id)) continue;
        visited.add(current.id);

        const state = statePrimitiveForNode(graph, current.id, nodesById);
        if (state) {
          if (!isAllowedResourceParamsState(graph, state, allow)) {
            violations.push({
              resource: resource.label,
              resourcePrimitive: String(resource.details?.['primitive']),
              state: state.label,
              stateFilePath: relativeGraphPath(graph, state.filePath),
              stateLine: state.line,
              filePath: relativeGraphPath(graph, resource.filePath),
              line: resource.line,
              path: current.path,
            });
          }
          continue;
        }

        for (const dependency of graph.edges) {
          if (
            dependency.from !== current.id ||
            dependency.kind !== 'depends-on'
          ) {
            continue;
          }
          const target = nodesById.get(dependency.to);
          queue.push({
            id: dependency.to,
            path: [...current.path, target?.label ?? dependency.to],
          });
        }
      }
    }
  }

  const unique = new Map<string, ResourceParamsStateViolation>();
  for (const violation of violations) {
    const key = `${violation.resource}:${violation.state}`;
    if (!unique.has(key)) unique.set(key, violation);
  }
  // Reported in source order rather than in graph order. Graph order is the
  // order the ids happen to sort in, which is not a fact about the code: a
  // report that reshuffles itself when an identifier scheme changes reads as a
  // regression every time.
  return [...unique.values()].sort(
    (left, right) =>
      (left.filePath ?? '').localeCompare(right.filePath ?? '') ||
      (left.line ?? 0) - (right.line ?? 0) ||
      (left.stateFilePath ?? '').localeCompare(right.stateFilePath ?? '') ||
      (left.stateLine ?? 0) - (right.stateLine ?? 0) ||
      left.state.localeCompare(right.state),
  );
}

export function assertResourceParamsPreferQueryParams(
  graph: DependencyGraph,
  options: ResourceParamsStateOptions = {},
): void {
  const violations = resourceParamsStateViolations(graph, options);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        const path = violation.path.join(' -> ');
        const stateAt = [violation.stateFilePath, violation.stateLine]
          .filter(Boolean)
          .join(':');
        return `Resource ${violation.resource} params depend on state ${violation.state}${stateAt ? ` (${stateAt})` : ''} through ${path}${at ? ` (${at})` : ''}. Prefer queryParams(...), or add this intentional state to the architecture allow list.`;
      })
      .join('\n'),
  );
}

export type QueryParamsRouteOwnershipOptions = {
  /** Intentional exceptions, matched by primitive name and optional file. */
  allow?: readonly { name: string; file?: string }[];
};

/**
 * A queryParams primitive must be declared by a route or by a provider-scoped
 * service that a route provides. Route `queryParams:` definitions are linked
 * directly to their owning route by the dependency graph.
 */
export function assertQueryParamsRouteOwnership(
  graph: DependencyGraph,
  options: QueryParamsRouteOwnershipOptions = {},
): void {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const violations = graph.nodes.filter((primitive) => {
    if (
      primitive.kind !== 'primitive' ||
      primitive.details?.['primitive'] !== 'queryParams'
    ) {
      return false;
    }

    const name = String(primitive.details?.['name'] ?? primitive.label);
    const file = relativeGraphPath(graph, primitive.filePath);
    if (
      options.allow?.some(
        (entry) => entry.name === name && (!entry.file || entry.file === file),
      )
    ) {
      return false;
    }

    if (
      graph.edges.some(
        (edge) =>
          edge.kind === 'provides' &&
          edge.to === primitive.id &&
          nodesById.get(edge.from)?.kind === 'route',
      )
    ) {
      return false;
    }

    const ownerId = primitive.details?.['ownerId'];
    if (typeof ownerId !== 'string') return true;
    const owner = nodesById.get(ownerId);
    if (owner?.kind !== 'service' || owner.details?.['scope'] !== 'toProvide') {
      return true;
    }

    return !graph.edges.some(
      (edge) =>
        edge.kind === 'provides' &&
        edge.to === owner.id &&
        nodesById.get(edge.from)?.kind === 'route',
    );
  });

  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((primitive) => {
        const ownerId = primitive.details?.['ownerId'];
        const owner =
          typeof ownerId === 'string' ? nodesById.get(ownerId) : undefined;
        const at = [
          relativeGraphPath(graph, primitive.filePath),
          primitive.line,
        ]
          .filter(Boolean)
          .join(':');
        const ownerAt = owner ? ` in ${owner.label}` : '';
        return `queryParams ${primitive.label}${ownerAt}${at ? ` (${at})` : ''} is not owned by a route. Declare it on the route, or move it into a scope: 'toProvide' service provided by that route (including .withProviders(...)). Add a narrow allow entry for an intentional exception.`;
      })
      .join('\n'),
  );
}

function statePrimitiveForNode(
  graph: DependencyGraph,
  nodeId: string,
  nodesById: Map<string, DependencyGraphNode>,
  visited = new Set<string>(),
): DependencyGraphNode | undefined {
  if (visited.has(nodeId)) return undefined;
  visited.add(nodeId);
  const node = nodesById.get(nodeId);
  if (node?.kind === 'primitive' && node.details?.['primitive'] === 'state') {
    return node;
  }
  if (node?.kind === 'property') {
    const member = String(node.details?.['member'] ?? '').split('.')[0];
    if (member) {
      const owner = containingServiceForNode(graph, nodeId, nodesById);
      const state = graph.nodes.find(
        (candidate) =>
          candidate.kind === 'primitive' &&
          candidate.details?.['primitive'] === 'state' &&
          candidate.details?.['ownerId'] === owner?.id &&
          candidate.details?.['name'] === member,
      );
      if (state) return state;
    }
  }
  for (const edge of graph.edges) {
    if (edge.kind !== 'contains' || edge.to !== nodeId) continue;
    const state = statePrimitiveForNode(graph, edge.from, nodesById, visited);
    if (state) return state;
  }
  return undefined;
}

function containingServiceForNode(
  graph: DependencyGraph,
  nodeId: string,
  nodesById: Map<string, DependencyGraphNode>,
  visited = new Set<string>(),
): DependencyGraphNode | undefined {
  if (visited.has(nodeId)) return undefined;
  visited.add(nodeId);
  for (const edge of graph.edges) {
    if (edge.kind !== 'contains' || edge.to !== nodeId) continue;
    const owner = nodesById.get(edge.from);
    if (owner?.kind === 'service') return owner;
    const service = containingServiceForNode(
      graph,
      edge.from,
      nodesById,
      visited,
    );
    if (service) return service;
  }
  return undefined;
}

function isAllowedResourceParamsState(
  graph: DependencyGraph,
  state: DependencyGraphNode,
  allow: readonly ResourceParamsStateSelector[],
): boolean {
  const name = String(state.details?.['name'] ?? state.label);
  const label = state.label;
  const file = relativeGraphPath(graph, state.filePath);
  return allow.some((selector) => {
    if (typeof selector === 'string') {
      return selector === name || selector === label || selector === state.id;
    }
    return (
      (selector.name === name ||
        selector.name === label ||
        selector.name === state.id) &&
      (selector.file === undefined ||
        selector.file === file ||
        selector.file === state.filePath)
    );
  });
}

export function craftEffectNetworkViolations(
  graph: DependencyGraph,
): CraftEffectNetworkViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  return graph.nodes.flatMap((node) => {
    if (
      node.kind !== 'primitive' ||
      node.details?.['primitive'] !== 'craftEffect'
    ) {
      return [];
    }
    const violations: CraftEffectNetworkViolation[] = [];
    const location = {
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    };
    const push = (
      kind: 'http' | 'mutation',
      targetId: string,
      targetLabel: string,
    ) => {
      violations.push({
        kind,
        id: node.id,
        label: primitiveDisplayName(node),
        targetId,
        targetLabel,
        ...location,
      });
    };
    for (const edge of graph.edges) {
      if (edge.from !== node.id) continue;
      if (edge.kind !== 'calls' && edge.kind !== 'depends-on') continue;
      const target = nodesById.get(edge.to);
      if (!target) continue;
      if (target.kind === 'http-endpoint') {
        push('http', target.id, target.label);
        continue;
      }
      if (isMutationTarget(graph, nodesById, target)) {
        push('mutation', target.id, primitiveDisplayName(target));
      }
    }
    if (
      node.details?.['craftHttpClient'] === true &&
      !violations.some((violation) => violation.kind === 'http')
    ) {
      push('http', node.id, 'CraftHttpClient');
    }
    return violations;
  });
}

export function assertCraftEffectNoNetwork(graph: DependencyGraph): void {
  const violations = craftEffectNetworkViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        const action =
          violation.kind === 'http'
            ? `calls HTTP ${violation.targetLabel}`
            : `calls mutation ${violation.targetLabel}`;
        return `craftEffect ${violation.label} ${action}${at ? ` (${at})` : ''}.`;
      })
      .join('\n'),
  );
}

const IMPERATIVE_SYNC_HOSTS = new Set([
  'state',
  'query',
  'mutation',
  'asyncProcess',
]);
const IMPERATIVE_SYNC_WRITE_MEMBERS = new Set([
  'set',
  'update',
  'patch',
  'emit',
]);

export type CraftEffectImperativeSyncKind =
  | 'state'
  | 'source'
  | 'query'
  | 'mutation'
  | 'asyncProcess';

export type CraftEffectImperativeSyncViolation = {
  kind: CraftEffectImperativeSyncKind;
  action: 'writes' | 'calls';
  id: string;
  label: string;
  targetId: string;
  targetLabel: string;
  filePath?: string;
  line?: number;
};

export function craftEffectImperativeSyncViolations(
  graph: DependencyGraph,
): CraftEffectImperativeSyncViolation[] {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  return graph.nodes.flatMap((node) => {
    if (
      node.kind !== 'primitive' ||
      node.details?.['primitive'] !== 'craftEffect'
    ) {
      return [];
    }
    const location = {
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    };
    const violations: CraftEffectImperativeSyncViolation[] = [];
    for (const edge of graph.edges) {
      if (edge.from !== node.id) continue;
      const target = nodesById.get(edge.to);
      if (!target) continue;
      const host = imperativeSyncHost(graph, nodesById, target);
      if (!host) continue;
      const member = propertyMemberName(target);
      const writes =
        edge.kind === 'writes' ||
        (edge.kind === 'calls' &&
          member !== undefined &&
          IMPERATIVE_SYNC_WRITE_MEMBERS.has(member));
      const calls = edge.kind === 'calls';
      const functionTrigger =
        edge.kind === 'depends-on' &&
        (host.kind === 'mutation' || host.kind === 'asyncProcess') &&
        target.kind === 'primitive';
      if (!writes && !calls && !functionTrigger) continue;
      violations.push({
        kind: host.kind,
        action: writes ? 'writes' : 'calls',
        id: node.id,
        label: primitiveDisplayName(node),
        targetId: target.id,
        targetLabel: host.label,
        ...location,
      });
    }
    return violations;
  });
}

export function assertCraftEffectNoImperativeSync(
  graph: DependencyGraph,
): void {
  const violations = craftEffectImperativeSyncViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const at = [violation.filePath, violation.line]
          .filter(Boolean)
          .join(':');
        return `craftEffect ${violation.label} ${violation.action} ${violation.kind} ${violation.targetLabel}${at ? ` (${at})` : ''}. Prefer a state sourced from those signals, or reactive query/mutation params.`;
      })
      .join('\n'),
  );
}

function primitiveDisplayName(node: DependencyGraphNode): string {
  if (typeof node.details?.['name'] === 'string') return node.details['name'];
  const separator = node.label.indexOf(':');
  return separator >= 0 ? node.label.slice(separator + 1) : node.label;
}

function propertyMemberName(node: DependencyGraphNode): string | undefined {
  if (typeof node.details?.['member'] === 'string')
    return node.details['member'];
  if (typeof node.details?.['property'] === 'string') {
    return node.details['property'];
  }
  return undefined;
}

function containingParent(
  graph: DependencyGraph,
  nodesById: Map<string, DependencyGraphNode>,
  target: DependencyGraphNode,
): DependencyGraphNode | undefined {
  const owner = graph.edges.find(
    (edge) => edge.kind === 'contains' && edge.to === target.id,
  );
  return owner ? nodesById.get(owner.from) : undefined;
}

function imperativeSyncHost(
  graph: DependencyGraph,
  nodesById: Map<string, DependencyGraphNode>,
  target: DependencyGraphNode,
): { kind: CraftEffectImperativeSyncKind; label: string } | undefined {
  if (target.kind === 'source') {
    return { kind: 'source', label: target.label };
  }
  if (
    target.kind === 'primitive' &&
    typeof target.details?.['primitive'] === 'string' &&
    IMPERATIVE_SYNC_HOSTS.has(target.details['primitive'])
  ) {
    return {
      kind: target.details['primitive'] as CraftEffectImperativeSyncKind,
      label: primitiveDisplayName(target),
    };
  }
  const parent = containingParent(graph, nodesById, target);
  if (!parent || parent.id === target.id) return undefined;
  return imperativeSyncHost(graph, nodesById, parent);
}

function isMutationTarget(
  graph: DependencyGraph,
  nodesById: Map<string, DependencyGraphNode>,
  target: DependencyGraphNode,
): boolean {
  if (
    target.kind === 'primitive' &&
    target.details?.['primitive'] === 'mutation'
  ) {
    return true;
  }
  if (target.kind !== 'property') return false;
  const owner = graph.edges.find(
    (edge) => edge.kind === 'contains' && edge.to === target.id,
  );
  const parent = owner ? nodesById.get(owner.from) : undefined;
  return parent?.details?.['primitive'] === 'mutation';
}

export type InteractiveElementNamedViolation = {
  kind: 'missing' | 'non-static' | 'duplicate';
  id: string;
  label: string;
  tag?: string;
  callSites: readonly { filePath?: string; line?: number }[];
};

export function interactiveElementNamedViolations(
  graph: DependencyGraph,
): InteractiveElementNamedViolation[] {
  const violations: InteractiveElementNamedViolation[] = [];
  const byName = new Map<string, DependencyGraphNode[]>();

  for (const node of graph.nodes) {
    if (node.kind !== 'template-element') continue;
    const site = {
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    };
    if (node.details?.['static'] === false) {
      violations.push({
        kind: 'non-static',
        id: node.id,
        label: node.label,
        tag: String(node.details['tag'] ?? ''),
        callSites: [site],
      });
      continue;
    }
    const localName = node.details?.['localName'];
    if (node.details?.['missing'] || typeof localName !== 'string') {
      violations.push({
        kind: 'missing',
        id: node.id,
        label: node.label,
        tag: String(node.details?.['tag'] ?? ''),
        callSites: [site],
      });
      continue;
    }
    const list = byName.get(localName) ?? [];
    list.push(node);
    byName.set(localName, list);
  }

  for (const [name, nodes] of byName) {
    if (nodes.length <= 1) continue;
    violations.push({
      kind: 'duplicate',
      id: nodes[0]?.id ?? name,
      label: name,
      callSites: nodes.map((node) => ({
        filePath: relativeGraphPath(graph, node.filePath),
        line: node.line,
      })),
    });
  }

  return violations;
}

export function assertInteractiveElementNamed(graph: DependencyGraph): void {
  const violations = interactiveElementNamedViolations(graph);
  if (violations.length === 0) return;
  throw new Error(
    violations
      .map((violation) => {
        const sites = violation.callSites
          .map((site) => [site.filePath, site.line].filter(Boolean).join(':'))
          .filter(Boolean)
          .join(', ');
        if (violation.kind === 'non-static') {
          return `Non-static interactive element name cannot be verified${sites ? ` (${sites})` : ''}.`;
        }
        if (violation.kind === 'missing') {
          return `Interactive ${violation.tag} is missing a literal data-craft-name${sites ? ` (${sites})` : ''}.`;
        }
        return `Duplicate data-craft-name "${violation.label}" used twice${sites ? ` (${sites})` : ''}.`;
      })
      .join('\n'),
  );
}

export type ServerFunctionArchitectureDiagnosticCode =
  | 'CRAFT_SERVER_FUNCTION_CLIENT_FAMILY_MISSING'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_IMPORTS_SERVER'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_REQUIRES_CLIENT_EXPOSURE'
  | 'CRAFT_SERVER_FUNCTION_HANDSHAKE_NOT_ATTACHED'
  | 'CRAFT_SERVER_FUNCTION_HANDSHAKE_NOT_EXPECTED'
  | 'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH'
  | 'CRAFT_SERVER_FUNCTION_DUPLICATE_ID'
  | 'CRAFT_SERVER_FUNCTION_ORPHAN_CLIENT_FACADE'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_ID_NOT_UNIQUE'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_ID_NOT_STATIC'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_ID_MISMATCH'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_DEFINITION_MISMATCH'
  | 'CRAFT_SERVER_FUNCTION_NAMING_CONVENTION_MISSING'
  | 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_NAMING_CONVENTION_MISSING'
  | 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_DUPLICATE_ID'
  | 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_CYCLE'
  | 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_IMPORTED_BY_CLIENT'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_NAMING_CONVENTION_MISSING'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_DUPLICATE_ID'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_CYCLE'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_IMPORTED_BY_SERVER'
  | 'CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_UNUSED';

export type ServerFunctionArchitectureViolation = {
  readonly code: ServerFunctionArchitectureDiagnosticCode;
  readonly message: string;
  readonly family: string;
  readonly filePath?: string;
  readonly line?: number;
};

/**
 * Verifies the source-level server-function family contract. The rule is
 * intentionally independent of a bundler: a production build must fail while
 * the offending server import is still visible in the TypeScript graph.
 */
export function serverFunctionArchitectureViolations(
  graph: DependencyGraph,
): ServerFunctionArchitectureViolation[] {
  const parts = graph.nodes.filter(
    (node) =>
      node.kind === 'server-function-contract' ||
      node.kind === 'server-function-client' ||
      node.kind === 'server-function-server',
  );
  const families = new Map<string, DependencyGraphNode[]>();
  for (const node of parts) {
    const family = String(node.details?.['family'] ?? node.label);
    const entries = families.get(family) ?? [];
    entries.push(node);
    families.set(family, entries);
  }

  const violations: ServerFunctionArchitectureViolation[] = [];
  const add = (
    code: ServerFunctionArchitectureDiagnosticCode,
    message: string,
    node: DependencyGraphNode,
  ): void => {
    violations.push({
      code,
      message: `${code}: ${message}`,
      family: String(node.details?.['family'] ?? node.label),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  };

  for (const node of graph.nodes.filter(
    (node) => node.kind === 'server-function-misnamed',
  )) {
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_NAMING_CONVENTION_MISSING',
      message:
        'CRAFT_SERVER_FUNCTION_NAMING_CONVENTION_MISSING: serverFunction(...) is defined outside a "*.fn-serveur.ts" file, so the architecture graph cannot verify its client facade, contract, or id wiring. Move it into a "*.fn-serveur.ts" file.',
      family: String(node.details?.['serverFunctionId'] ?? node.label),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  violations.push(...serverFunctionMiddlewareViolations(graph));
  violations.push(...clientFunctionMiddlewareViolations(graph));

  const idFamilies = new Map<string, Set<string>>();
  for (const node of parts) {
    const id = node.details?.['serverFunctionId'];
    if (typeof id !== 'string') continue;
    const family = String(node.details?.['family'] ?? node.label);
    const entries = idFamilies.get(id) ?? new Set<string>();
    entries.add(family);
    idFamilies.set(id, entries);
  }
  for (const [id, familyNames] of idFamilies) {
    if (familyNames.size < 2) continue;
    const node = parts.find(
      (candidate) => candidate.details?.['serverFunctionId'] === id,
    );
    if (node) {
      add(
        'CRAFT_SERVER_FUNCTION_DUPLICATE_ID',
        `server function id "${id}" is declared by multiple families (${[...familyNames].sort().join(', ')}).`,
        node,
      );
    }
  }

  for (const [, familyParts] of families) {
    const contract = familyParts.find(
      (node) => node.kind === 'server-function-contract',
    );
    const client = familyParts.find(
      (node) => node.kind === 'server-function-client',
    );
    const server = familyParts.find(
      (node) => node.kind === 'server-function-server',
    );
    const familyNode = graph.nodes.find(
      (node) =>
        node.kind === 'server-function-family' &&
        node.details?.['family'] === familyParts[0]?.details?.['family'],
    );
    const anchor = contract ?? client ?? server ?? familyNode;
    if (!anchor) continue;
    const exposure = contract?.details?.['exposure'];
    const id =
      contract?.details?.['serverFunctionId'] ??
      server?.details?.['serverFunctionId'] ??
      client?.details?.['serverFunctionId'];
    const hasClientExposure = exposure === 'client';

    if (hasClientExposure && (!client || !server)) {
      add(
        'CRAFT_SERVER_FUNCTION_CLIENT_FAMILY_MISSING',
        `client-exposed family must contain a client facade and a server implementation (found client=${Boolean(client)}, server=${Boolean(server)}).`,
        anchor,
      );
    }
    if (client && !server) {
      add(
        'CRAFT_SERVER_FUNCTION_ORPHAN_CLIENT_FACADE',
        'client facade has no corresponding server implementation.',
        client,
      );
    }
    if (client && !contract && !server) {
      add(
        'CRAFT_SERVER_FUNCTION_ORPHAN_CLIENT_FACADE',
        'client facade has no corresponding server implementation.',
        client,
      );
    }
    if (
      server?.details?.['declaresClientContext'] === true &&
      exposure !== 'client'
    ) {
      add(
        'CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_REQUIRES_CLIENT_EXPOSURE',
        'a declared client context requires a contract with exposure="client": no browser can fill it otherwise.',
        server,
      );
    }
    for (const violation of familyHandshakeViolations(graph, server, client)) {
      add(violation.code, violation.reason, violation.node);
    }
    if (contract && exposure === 'server' && client) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        'server-only contract cannot have a client facade.',
        contract,
      );
    }
    if (
      contract &&
      server &&
      id !== undefined &&
      server.details?.['serverFunctionId'] !== id
    ) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        `server implementation id does not match contract id "${id}".`,
        server,
      );
    }
    if (
      client &&
      contract &&
      client.details?.['contractFamily'] !== client.details?.['family']
    ) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        'client facade does not use the contract from its own family.',
        client,
      );
    }
    if (
      server &&
      contract &&
      (server.details?.['contractFamily'] !== server.details?.['family'] ||
        (exposure === 'client' &&
          server.details?.['contractFamily'] === undefined))
    ) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        'server implementation does not use the contract from its own family.',
        server,
      );
    }
    if (contract && !contract.details?.['serverFunctionId']) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        'contract must declare a stable non-empty id.',
        contract,
      );
    }
    if (
      client &&
      contract &&
      client.details?.['contractFamily'] === undefined
    ) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        'client facade must use the contract from its own family.',
        client,
      );
    }
    if (client && !contract && server) {
      if (client.details?.['contractFamily'] === undefined) {
        add(
          'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
          'client facade must import the server function type from its own family.',
          client,
        );
      }
      if (id !== undefined && server.details?.['serverFunctionId'] !== id) {
        add(
          'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
          `client facade id does not match server implementation id "${server.details?.['serverFunctionId'] ?? ''}".`,
          client,
        );
      }
    }
    if (client && client.details?.['usesCraftUnique'] !== true) {
      add(
        'CRAFT_SERVER_FUNCTION_CLIENT_ID_NOT_UNIQUE',
        'client facade id must be wrapped in craftUnique(...).',
        client,
      );
    }
    if (client && client.details?.['clientIdentityStatic'] === false) {
      add(
        'CRAFT_SERVER_FUNCTION_CLIENT_ID_NOT_STATIC',
        'client facade craftUnique(...) id must be a static string literal.',
        client,
      );
    }
    if (
      client &&
      client.details?.['clientDefinitionFile'] !== undefined &&
      client.details?.['clientDefinitionFile'] !==
        `${String(client.details?.['family'])}.fn-serveur.ts`
    ) {
      add(
        'CRAFT_SERVER_FUNCTION_CLIENT_DEFINITION_MISMATCH',
        'client facade type definition does not belong to its server-function family.',
        client,
      );
    }
    if (
      client &&
      server &&
      client.details?.['serverFunctionId'] !== undefined &&
      server.details?.['serverFunctionId'] !== undefined &&
      client.details?.['serverFunctionId'] !==
        server.details?.['serverFunctionId']
    ) {
      add(
        'CRAFT_SERVER_FUNCTION_CLIENT_ID_MISMATCH',
        `client facade id does not match server implementation id "${String(server.details?.['serverFunctionId'])}".`,
        client,
      );
    }
    if (client?.details?.['runtimeServerImports']) {
      add(
        'CRAFT_SERVER_FUNCTION_CLIENT_IMPORTS_SERVER',
        'client facade has a runtime import of *.fn-serveur.ts.',
        client,
      );
    }
    if (server?.details?.['runtimeClientImports']) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        'server implementation has a runtime import of *.fn-client.ts.',
        server,
      );
    }
    if (contract?.details?.['importsServerOnly']) {
      add(
        'CRAFT_SERVER_FUNCTION_CONTRACT_MISMATCH',
        'shared contract imports a server-only module.',
        contract,
      );
    }
  }
  return violations;
}

export type ServerFunctionScenarioCatalog = Readonly<{
  operations: readonly Readonly<{ operationId: string; codec: string }>[];
  scenarios: readonly Readonly<{
    operationId: string;
    scenarioId: string;
    codec: string;
  }>[];
  codecNames: readonly string[];
}>;

/** Cross-file proof that every client server-function boundary is represented
 * once in its owning scenario catalog and every scenario points back to that
 * operation and codec. */
export function serverFunctionScenarioCatalogViolations(
  graph: DependencyGraph,
  catalog: ServerFunctionScenarioCatalog,
): string[] {
  const violations: string[] = [];
  const boundaries = graph.nodes.filter(
    (node) =>
      (node.kind === 'server-function-server' &&
        node.details?.['exposure'] === 'client') ||
      (node.kind === 'server-function-misnamed' &&
        node.details?.['exposure'] === 'client'),
  );
  const boundaryIds = boundaries.flatMap((node) => {
    const id = node.details?.['serverFunctionId'];
    if (typeof id === 'string') return [id];
    violations.push(
      `client server-function boundary at ${relativeGraphPath(graph, node.filePath)} has no stable id.`,
    );
    return [];
  });
  for (const [id, count] of countBy(boundaryIds, (value) => value)) {
    if (count > 1)
      violations.push(
        `server-function id "${id}" is declared by ${count} boundaries.`,
      );
  }
  const operationCounts = countBy(
    catalog.operations,
    (item) => item.operationId,
  );
  const operations = new Map(
    catalog.operations.map((operation) => [operation.operationId, operation]),
  );
  for (const [id, count] of operationCounts) {
    if (count > 1)
      violations.push(`operationId "${id}" is declared ${count} times.`);
  }
  for (const id of new Set(boundaryIds)) {
    if (!operations.has(id))
      violations.push(
        `server function "${id}" has no scenario-catalog operation.`,
      );
  }
  for (const id of operations.keys()) {
    if (!boundaryIds.includes(id))
      violations.push(
        `catalog operation "${id}" has no server-function boundary.`,
      );
  }
  for (const operation of catalog.operations) {
    if (!catalog.codecNames.includes(operation.codec))
      violations.push(
        `operation "${operation.operationId}" references missing codec "${operation.codec}".`,
      );
  }
  const scenarioCounts = countBy(
    catalog.scenarios,
    (item) => `${item.operationId}#${item.scenarioId}`,
  );
  for (const [key, count] of scenarioCounts) {
    if (count > 1)
      violations.push(`scenario "${key}" is declared ${count} times.`);
  }
  for (const scenario of catalog.scenarios) {
    const operation = operations.get(scenario.operationId);
    if (!operation) {
      violations.push(
        `scenario "${scenario.scenarioId}" refers to unknown operation "${scenario.operationId}".`,
      );
      continue;
    }
    if (scenario.codec !== operation.codec)
      violations.push(
        `scenario "${scenario.scenarioId}" uses codec "${scenario.codec}", but "${scenario.operationId}" declares "${operation.codec}".`,
      );
  }
  for (const operation of catalog.operations) {
    if (
      !catalog.scenarios.some(
        (scenario) => scenario.operationId === operation.operationId,
      )
    )
      violations.push(
        `operation "${operation.operationId}" has no declared scenarios.`,
      );
  }
  return violations.sort();
}

function countBy<Value>(
  values: readonly Value[],
  keyOf: (value: Value) => string,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) {
    const key = keyOf(value);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Vérifie qu'un handshake exigé par la chaîne **serveur** d'une famille est
 * bien rempli par la chaîne **client** de la *même* famille, et l'inverse.
 *
 * `assertCraftHandshake` répond à la question globale — « ce nom a-t-il un
 * pendant quelque part ? ». Celle-ci répond à la seule qui compte à l'appel :
 * cette server function-là reçoit-elle ce qu'elle attend ? Un handshake tenu à
 * l'autre bout du dépôt, mais pas attaché sur cette façade, laisserait la
 * fonction échouer à l'exécution.
 */
function familyHandshakeViolations(
  graph: DependencyGraph,
  server: DependencyGraphNode | undefined,
  client: DependencyGraphNode | undefined,
): {
  code: ServerFunctionArchitectureDiagnosticCode;
  reason: string;
  node: DependencyGraphNode;
}[] {
  if (!server || !client) return [];

  const serverFiles = reachableFiles(graph, server, 'middleware-uses');
  const clientFiles = new Set([
    ...reachableFiles(graph, client, 'client-middleware-attached'),
    ...reachableFiles(graph, client, 'client-middleware-uses'),
  ]);
  // Les dépendances d'un middleware client attaché comptent aussi : la chaîne
  // est aplatie à l'exécution, elle doit l'être ici.
  for (const file of [...clientFiles]) {
    for (const node of graph.nodes) {
      if (node.kind !== 'client-function-middleware') continue;
      if (relativeGraphPath(graph, node.filePath) !== file) continue;
      for (const reached of reachableFiles(
        graph,
        node,
        'client-middleware-uses',
      )) {
        clientFiles.add(reached);
      }
    }
  }

  const violations: {
    code: ServerFunctionArchitectureDiagnosticCode;
    reason: string;
    node: DependencyGraphNode;
  }[] = [];

  for (const handshake of graph.nodes.filter(
    (node) => node.kind === 'handshake',
  )) {
    const name = handshake.details?.['handshakeName'];
    if (typeof name !== 'string') continue;
    const declaredBy = sitesOf(handshake, 'serverSites');
    const filledBy = sitesOf(handshake, 'clientSites');
    const expected = declaredBy.some((file) => serverFiles.has(file));
    const attached = filledBy.some((file) => clientFiles.has(file));

    if (expected && !attached) {
      violations.push({
        code: 'CRAFT_SERVER_FUNCTION_HANDSHAKE_NOT_ATTACHED',
        reason: `server chain expects handshake "${name}", but the client facade attaches nothing that fills it. Add its client middleware with .pipe(craftClientMiddleware(...)).`,
        node: client,
      });
    } else if (attached && !expected) {
      violations.push({
        code: 'CRAFT_SERVER_FUNCTION_HANDSHAKE_NOT_EXPECTED',
        reason: `client facade attaches handshake "${name}", but no middleware of the server chain expects it. The value would travel and be dropped.`,
        node: client,
      });
    }
  }

  return violations;
}

function sitesOf(node: DependencyGraphNode, key: string): string[] {
  const sites = node.details?.[key];
  return Array.isArray(sites) ? sites.map((site) => String(site)) : [];
}

/** Fichiers atteints depuis un nœud en suivant une frontière d'arêtes. */
function reachableFiles(
  graph: DependencyGraph,
  from: DependencyGraphNode,
  boundary: string,
): Set<string> {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const files = new Set<string>();
  const seen = new Set<string>();
  const visit = (nodeId: string): void => {
    if (seen.has(nodeId)) return;
    seen.add(nodeId);
    const node = byId.get(nodeId);
    const file = node && relativeGraphPath(graph, node.filePath);
    if (file) files.add(file);
    for (const edge of graph.edges) {
      if (edge.from !== nodeId) continue;
      if (edge.details?.['boundary'] !== boundary) continue;
      visit(edge.to);
    }
  };
  visit(from.id);
  return files;
}

/**
 * Middleware rules. A middleware carries authorization and request context, so
 * an ambiguous identity or a browser-reachable implementation is a boundary
 * defect, not a style issue.
 */
function serverFunctionMiddlewareViolations(
  graph: DependencyGraph,
): ServerFunctionArchitectureViolation[] {
  const violations: ServerFunctionArchitectureViolation[] = [];
  const middlewares = graph.nodes.filter(
    (node) => node.kind === 'server-function-middleware',
  );

  for (const node of graph.nodes.filter(
    (node) => node.kind === 'server-function-middleware-misnamed',
  )) {
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_NAMING_CONVENTION_MISSING',
      message:
        'CRAFT_SERVER_FUNCTION_MIDDLEWARE_NAMING_CONVENTION_MISSING: craftMiddleware(...) is defined outside a "*.mw-serveur.ts" file, so the architecture graph cannot keep it away from the client bundle. Move it into a "*.mw-serveur.ts" file.',
      family: String(node.details?.['middlewareId'] ?? node.label),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  const byId = new Map<string, DependencyGraphNode[]>();
  for (const node of middlewares) {
    const id = node.details?.['middlewareId'];
    if (typeof id !== 'string') continue;
    byId.set(id, [...(byId.get(id) ?? []), node]);
  }
  for (const [id, nodes] of byId) {
    if (nodes.length < 2) continue;
    const node = nodes[0];
    if (!node) continue;
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_DUPLICATE_ID',
      message: `CRAFT_SERVER_FUNCTION_MIDDLEWARE_DUPLICATE_ID: middleware id "${id}" is declared ${nodes.length} times (${nodes
        .map((candidate) => relativeGraphPath(graph, candidate.filePath) ?? '?')
        .sort()
        .join(
          ', ',
        )}). The registry deduplicates by id, so two implementations sharing one id would type-check and run wrong.`,
      family: id,
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  for (const cycle of middlewareCycles(graph, middlewares)) {
    const node = middlewares.find((candidate) => candidate.id === cycle[0]);
    if (!node) continue;
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_CYCLE',
      message: `CRAFT_SERVER_FUNCTION_MIDDLEWARE_CYCLE: middleware .use(...) dependencies form a cycle (${cycle
        .map((id) => middlewareLabel(middlewares, id))
        .join(' -> ')}).`,
      family: middlewareLabel(middlewares, cycle[0] ?? ''),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  for (const node of graph.nodes.filter(
    (node) => node.kind === 'server-function-client',
  )) {
    const imported = node.details?.['runtimeMiddlewareImports'];
    if (!Array.isArray(imported) || imported.length === 0) continue;
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_MIDDLEWARE_IMPORTED_BY_CLIENT',
      message: `CRAFT_SERVER_FUNCTION_MIDDLEWARE_IMPORTED_BY_CLIENT: client facade imports server middleware at runtime (${imported.join(', ')}). Import only the server function type from the client side.`,
      family: String(node.details?.['family'] ?? node.label),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  return violations;
}

/**
 * Règles miroir côté client. Un middleware client publie une **déclaration**,
 * pas une donnée de confiance ; l'enjeu de frontière est donc l'inverse de
 * celui du serveur : il ne doit jamais être tiré dans un module serveur, où sa
 * présence laisserait croire que la valeur vient de la session.
 */
function clientFunctionMiddlewareViolations(
  graph: DependencyGraph,
): ServerFunctionArchitectureViolation[] {
  const violations: ServerFunctionArchitectureViolation[] = [];
  const middlewares = graph.nodes.filter(
    (node) => node.kind === 'client-function-middleware',
  );

  for (const node of graph.nodes.filter(
    (node) => node.kind === 'client-function-middleware-misnamed',
  )) {
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_NAMING_CONVENTION_MISSING',
      message:
        'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_NAMING_CONVENTION_MISSING: craftMiddleware(...).client(...) is defined outside a "*.mw-client.ts" or "*.fn-client.ts" file, so the architecture graph cannot tell it apart from a server middleware. Move it next to the facade that uses it, or into a shared "*.mw-client.ts" file.',
      family: String(node.details?.['middlewareId'] ?? node.label),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  const byId = new Map<string, DependencyGraphNode[]>();
  for (const node of middlewares) {
    const id = node.details?.['middlewareId'];
    if (typeof id !== 'string') continue;
    byId.set(id, [...(byId.get(id) ?? []), node]);
  }
  for (const [id, nodes] of byId) {
    if (nodes.length < 2) continue;
    const node = nodes[0];
    if (!node) continue;
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_DUPLICATE_ID',
      message: `CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_DUPLICATE_ID: client middleware id "${id}" is declared ${nodes.length} times (${nodes
        .map((candidate) => relativeGraphPath(graph, candidate.filePath) ?? '?')
        .sort()
        .join(
          ', ',
        )}). The chain deduplicates by id, so two implementations sharing one id would type-check and run wrong.`,
      family: id,
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  for (const cycle of middlewareCycles(
    graph,
    middlewares,
    'client-middleware-uses',
  )) {
    const node = middlewares.find((candidate) => candidate.id === cycle[0]);
    if (!node) continue;
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_CYCLE',
      message: `CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_CYCLE: client middleware .use(...) dependencies form a cycle (${cycle
        .map((id) => middlewareLabel(middlewares, id))
        .join(' -> ')}).`,
      family: middlewareLabel(middlewares, cycle[0] ?? ''),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  for (const node of graph.nodes.filter(
    (node) =>
      node.kind === 'server-function-server' ||
      node.kind === 'server-function-middleware',
  )) {
    const imported = node.details?.['runtimeClientMiddlewareImports'];
    if (!Array.isArray(imported) || imported.length === 0) continue;
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_IMPORTED_BY_SERVER',
      message: `CRAFT_SERVER_FUNCTION_CLIENT_MIDDLEWARE_IMPORTED_BY_SERVER: a server module imports client middleware at runtime (${imported.join(', ')}). A client middleware only declares what the browser sends; the server must revalidate it through its own schema, never run it.`,
      family: String(
        node.details?.['middlewareId'] ??
          node.details?.['family'] ??
          node.label,
      ),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  for (const node of middlewares) {
    const unused = node.details?.['unusedClientContextKeys'];
    if (!Array.isArray(unused) || unused.length === 0) continue;
    violations.push({
      code: 'CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_UNUSED',
      message: `CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_UNUSED: client middleware "${node.details?.['middlewareId'] ?? node.label}" publishes ${unused
        .map((key) => `"${String(key)}"`)
        .join(
          ', ',
        )}, and no server module reads any of them through context.clientContext. This is a heuristic — a read behind an alias is invisible to it — but a context nobody reads is usually a leftover.`,
      family: String(node.details?.['middlewareId'] ?? node.label),
      filePath: relativeGraphPath(graph, node.filePath),
      line: node.line,
    });
  }

  return violations;
}

function middlewareLabel(
  middlewares: readonly DependencyGraphNode[],
  nodeId: string,
): string {
  const node = middlewares.find((candidate) => candidate.id === nodeId);
  return String(node?.details?.['middlewareId'] ?? node?.label ?? nodeId);
}

function middlewareCycles(
  graph: DependencyGraph,
  middlewares: readonly DependencyGraphNode[],
  boundary = 'middleware-uses',
): string[][] {
  const known = new Set(middlewares.map((node) => node.id));
  const targets = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.details?.['boundary'] !== boundary) continue;
    if (!known.has(edge.from) || !known.has(edge.to)) continue;
    targets.set(edge.from, [...(targets.get(edge.from) ?? []), edge.to]);
  }

  const cycles: string[][] = [];
  const seen = new Set<string>();
  const stack: string[] = [];
  const onStack = new Set<string>();

  const visit = (nodeId: string): void => {
    if (onStack.has(nodeId)) {
      cycles.push([...stack.slice(stack.indexOf(nodeId)), nodeId]);
      return;
    }
    if (seen.has(nodeId)) return;
    seen.add(nodeId);
    stack.push(nodeId);
    onStack.add(nodeId);
    for (const target of targets.get(nodeId) ?? []) visit(target);
    stack.pop();
    onStack.delete(nodeId);
  };

  for (const node of middlewares) visit(node.id);
  return cycles;
}

export function assertServerFunctionArchitecture(graph: DependencyGraph): void {
  const violations = serverFunctionArchitectureViolations(graph);
  if (violations.length === 0) return;
  throw new Error(violations.map((violation) => violation.message).join('\n'));
}

export type ArchitectureCheckTarget = 'development' | 'production';

export function assertArchitecture(
  graph: DependencyGraph,
  options: {
    readonly target?: ArchitectureCheckTarget;
    readonly waivers?: readonly ArchitectureWaiver<any>[];
    readonly severity?: ArchitectureViolationsOptions['severity'];
  } = {},
): void {
  const target = options.target ?? 'development';
  // Keep the target explicit even while development and production share the
  // source-level rules. Production callers use this function as the mandatory
  // gate immediately before the production build.
  if (target !== 'development' && target !== 'production') {
    throw new Error(`Unknown architecture check target "${target}".`);
  }
  assertDeclarativeArchitecture(graph, {
    waivers: options.waivers,
    severity: options.severity,
  });
}

export type DeclarativeArchitectureOptions = MutationReactOnOptions & {
  /** Deliberate, reasoned bypasses — see `architecture/waivers.ts`. */
  readonly waivers?: readonly ArchitectureWaiver<any>[];
  /** Per-rule severity: `'off'` skips a rule, `'error'` makes a warning fail. */
  readonly severity?: ArchitectureViolationsOptions['severity'];
};

export function assertDeclarativeArchitecture(
  graph: DependencyGraph,
  options: DeclarativeArchitectureOptions = {},
): void {
  const { waivers, severity, ...mutationReactOn } = options;
  const report = architectureReport(graph, {
    mutationReactOn,
    waivers,
    severity,
  });
  for (const warning of report.warnings) {
    for (const message of warning.messages) {
      console.warn(`[craft architecture] warning ${warning.rule}: ${message}`);
    }
  }
  const messages = report.violations.flatMap((violation) => violation.messages);
  if (messages.length === 0) return;
  throw new Error(messages.join('\n'));
}

const EVENT_MODIFIER_METHODS = new Set([
  'preventDefault',
  'stopPropagation',
  'stopImmediatePropagation',
]);

/** Catches event-only craftMethod wrappers across every file in the graph. */
export function assertNoEventOnlyCraftMethods(graph: DependencyGraph): void {
  const config = ts.readConfigFile(graph.tsConfigFilePath, ts.sys.readFile);
  if (config.error) {
    throw new Error(
      ts.flattenDiagnosticMessageText(config.error.messageText, '\n'),
    );
  }
  const files = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    dirname(graph.tsConfigFilePath),
  ).fileNames;
  const messages: string[] = [];
  for (const filePath of files) {
    if (filePath.endsWith('.d.ts')) continue;
    const source = ts.createSourceFile(
      filePath,
      readFileSync(filePath, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const methodNames = new Set(['craftMethod']);
    for (const statement of source.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.moduleSpecifier.text !== '@craft-ts/core'
      )
        continue;
      for (const specifier of statement.importClause?.namedBindings &&
      ts.isNamedImports(statement.importClause.namedBindings)
        ? statement.importClause.namedBindings.elements
        : []) {
        if ((specifier.propertyName ?? specifier.name).text === 'craftMethod') {
          methodNames.add(specifier.name.text);
        }
      }
    }
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        methodNames.has(node.expression.text) &&
        isEventOnlyCraftMethod(node)
      ) {
        const line =
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        messages.push(
          `${relativeGraphPath(graph, filePath)}:${line}: craftMethod only modifies a DOM event and delegates to one action; use eventAction(...) on the element.`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  if (messages.length > 0) throw new Error(messages.join('\n'));
}

function isEventOnlyCraftMethod(call: ts.CallExpression): boolean {
  const callback = [...call.arguments]
    .reverse()
    .find(
      (argument): argument is ts.FunctionExpression | ts.ArrowFunction =>
        ts.isFunctionExpression(argument) || ts.isArrowFunction(argument),
    );
  if (!callback || !ts.isBlock(callback.body)) return false;
  const parameter = callback.parameters[0]?.name;
  if (!parameter || !ts.isIdentifier(parameter)) return false;
  const statements = callback.body.statements;
  if (statements.length < 2) return false;
  if (
    !statements
      .slice(0, -1)
      .every((statement) => isEventModifierStatement(statement, parameter.text))
  ) {
    return false;
  }
  const lastStatement = statements[statements.length - 1];
  return lastStatement
    ? isDelegatingStatement(lastStatement, parameter.text)
    : false;
}

function isEventModifierStatement(
  statement: ts.Statement,
  eventName: string,
): boolean {
  if (!ts.isExpressionStatement(statement)) return false;
  const call = statement.expression;
  if (!ts.isCallExpression(call) || call.arguments.length !== 0) return false;
  const member = call.expression;
  return (
    ts.isPropertyAccessExpression(member) &&
    ts.isIdentifier(member.expression) &&
    member.expression.text === eventName &&
    EVENT_MODIFIER_METHODS.has(member.name.text)
  );
}

function isDelegatingStatement(
  statement: ts.Statement,
  eventName: string,
): boolean {
  let expression: ts.Expression | undefined;
  if (ts.isExpressionStatement(statement)) expression = statement.expression;
  else if (ts.isReturnStatement(statement)) expression = statement.expression;
  if (expression && ts.isYieldExpression(expression))
    expression = expression.expression;
  if (
    !expression ||
    !ts.isCallExpression(expression) ||
    !isForwardingTsArguments(expression.arguments, eventName)
  ) {
    return false;
  }
  const callee = expression.expression;
  return (
    (ts.isIdentifier(callee) || ts.isPropertyAccessExpression(callee)) &&
    !containsTsIdentifier(callee, eventName)
  );
}

function isForwardingTsArguments(
  args: ts.NodeArray<ts.Expression>,
  eventName: string,
): boolean {
  const first = args[0];
  return (
    args.length === 0 ||
    (args.length === 1 &&
      first !== undefined &&
      ts.isIdentifier(first) &&
      first.text === eventName)
  );
}

function containsTsIdentifier(node: ts.Node, name: string): boolean {
  if (ts.isIdentifier(node)) return node.text === name;
  if (ts.isPropertyAccessExpression(node)) {
    return containsTsIdentifier(node.expression, name);
  }
  return false;
}

export type ArchitectureRuleViolations = {
  rule: string;
  messages: string[];
};

/**
 * How a rule's findings count: `error` fails the check, `warn` is reported
 * without failing it, `off` does not run the rule.
 */
export type ArchitectureRuleSeverity = 'error' | 'warn' | 'off';

/**
 * Rules that report, not fail, unless the project says otherwise. They flag
 * what is probably dead, not what is wrong, so they must not stop a build the
 * first day they run.
 */
export const DEFAULT_ARCHITECTURE_RULE_SEVERITY: Partial<
  Record<ArchitectureRuleName, ArchitectureRuleSeverity>
> = {
  'no-unused-service': 'warn',
  // The Oxlint rule of the same name reports it in the editor. An application
  // that does not run the lint turns this one on.
  'no-event-only-craft-method': 'off',
  'client-storage-write-ownership': 'warn',
  // Runtime wrappers can span many injection contexts. Start opt-in until
  // each finding has been reviewed against the application's injector tree.
  'fn-wrapper-di': 'off',
  // Needs `collectSchemaAxisBindings`, and most axes show interface state:
  // an application turns it on and waives those.
  'state-axis-schema-bound': 'off',
  // New obligations: reported first, raised to `error` once the tests exist.
  'route-needs-stability-test': 'warn',
  'looping-async-process-needs-budget': 'warn',
  // Existing apps predate the layout: reported until they are reorganized.
  'folder-layout-placement': 'warn',
  'folder-layout-layers': 'warn',
};

export type ArchitectureViolationsOptions = {
  target?: ArchitectureCheckTarget;
  mutationReactOn?: MutationReactOnOptions;
  waivers?: readonly ArchitectureWaiver<any>[];
  /** Per-rule severity; a rule left out keeps its default (`error` unless listed above). */
  severity?: Partial<Record<ArchitectureRuleName, ArchitectureRuleSeverity>>;
};

export type ArchitectureReport = {
  /** What fails, grouped by rule — waiver problems under `architecture-waivers`. */
  violations: ArchitectureRuleViolations[];
  /** What is reported without failing: rules whose severity is `warn`. */
  warnings: ArchitectureRuleViolations[];
  /** What a waiver excused, with the reason the waiver gave. */
  waived: (WaivableFinding & { reason: string })[];
};

/**
 * The rules `assertArchitecture` enforces, as data instead of an exception.
 *
 * Reports and agents need every failing rule at once, named, without parsing
 * one concatenated error message.
 */
export function architectureViolations(
  graph: DependencyGraph,
  options: ArchitectureViolationsOptions = {},
): ArchitectureRuleViolations[] {
  return architectureReport(graph, options).violations;
}

/**
 * The full outcome: violations, and what the waivers excused.
 *
 * The rules that reason per target (the style rules, `mutation-react-on`,
 * `source-trigger-ownership`…) report one finding per component, file,
 * obligation, variable or primitive, and a waiver can excuse one of them. The
 * older rules assert on the whole graph and report one message: only a `'*'`
 * waiver can excuse them.
 */
export function architectureReport(
  graph: DependencyGraph,
  options: ArchitectureViolationsOptions = {},
): ArchitectureReport {
  const target = options.target ?? 'development';
  if (target !== 'development' && target !== 'production') {
    throw new Error(`Unknown architecture check target "${target}".`);
  }
  const rules: readonly (readonly [
    ArchitectureRuleName,
    (graph: DependencyGraph) => void,
  ])[] = [
    ['craft-unique', assertCraftUnique],
    ['runtime-entity-names-unique', assertRuntimeEntityNamesUnique],
    ['http-endpoint-unique', assertHttpEndpointUnique],
    ['craft-computed-pure', assertCraftComputedPure],
    ['primitive-methods-used-once', assertPrimitiveMethodsUsedOnce],
    ['no-unused-primitive-methods', assertNoUnusedPrimitiveMethods],
    ['no-dependency-cycles', assertNoDependencyCycles],
    ['no-event-only-craft-method', assertNoEventOnlyCraftMethods],
    ['server-function-architecture', assertServerFunctionArchitecture],
    ['input-action-forms', assertInputActionForms],
  ];
  const severityOf = (rule: string): ArchitectureRuleSeverity =>
    options.severity?.[rule as ArchitectureRuleName] ??
    DEFAULT_ARCHITECTURE_RULE_SEVERITY[rule as ArchitectureRuleName] ??
    'error';
  const findings: WaivableFinding[] = rules.flatMap(([rule, assert]) => {
    // Some of these rules read every source again: skip the work too.
    if (severityOf(rule) === 'off') return [];
    try {
      assert(graph);
      return [];
    } catch (error) {
      return [
        {
          rule,
          target: '*',
          message: error instanceof Error ? error.message : String(error),
        },
      ];
    }
  });
  // A fire-and-forget mutation (logout, telemetry) is a legitimate exception:
  // report each mutation so its waiver excuses it alone, not every mutation
  // the application adds later.
  for (const violation of mutationReactOnViolations(
    graph,
    options.mutationReactOn ?? {},
  )) {
    findings.push({
      rule: 'mutation-react-on',
      target: violation.target,
      message: mutationReactOnMessage(violation),
    });
  }
  // Native event bridges (for example a frozen iframe) can require a
  // narrowly reviewed exception. Report each writer so its waiver cannot
  // disable event ownership for the rest of the application.
  for (const violation of sourceTriggerOwnershipViolations(graph)) {
    const writer = graph.nodes.find((node) => node.id === violation.writerId);
    const target =
      writer?.kind === 'primitive'
        ? primitiveWaiverTarget(graph, writer)
        : `service:${violation.writerLabel}`;
    const at = [violation.filePath, violation.line].filter(Boolean).join(':');
    findings.push({
      rule: 'source-trigger-ownership',
      target,
      message: `Source ${violation.sourceLabel} is emitted from ${violation.writerLabel}${at ? ` (${at})` : ''} without a template event owner. Emit it from a template event handler or from a method bound to that event.`,
    });
  }
  for (const [rule, find] of STYLE_ARCHITECTURE_RULES) {
    for (const finding of find(graph)) findings.push({ rule, ...finding });
  }
  for (const [rule, find] of [
    ...SERVICE_ARCHITECTURE_RULES,
    ...STABILITY_ARCHITECTURE_RULES,
    ...FOLDER_LAYOUT_ARCHITECTURE_RULES,
    ['client-storage-write-ownership', clientStorageWriteOwnershipFindings],
    ['state-axis-schema-bound', stateAxisSchemaBindingFindings],
  ] as readonly (readonly [
    string,
    (graph: DependencyGraph) => readonly { target: string; message: string }[],
  ])[]) {
    if (severityOf(rule) === 'off') continue;
    for (const finding of find(graph)) findings.push({ rule, ...finding });
  }

  // A rule that asserts on the whole graph names no target, so a waiver can
  // only excuse it wholesale; a targeted waiver would otherwise read as stale.
  const wholeGraphRules = new Set<string>(rules.map(([rule]) => rule));
  // A rule switched off reports nothing, so a waiver for it would read as
  // stale: it is not read at all.
  const activeWaivers = (options.waivers ?? []).filter(
    (waiver) => severityOf(waiver.rule) !== 'off',
  );
  const untargetable = activeWaivers.filter(
    (waiver) => wholeGraphRules.has(waiver.rule) && waiver.target !== '*',
  );
  const outcome = applyArchitectureWaivers(
    findings.filter((finding) => severityOf(finding.rule) !== 'off'),
    activeWaivers.filter((waiver) => !untargetable.includes(waiver)),
  );
  const problems = [
    ...untargetable.map(
      (waiver) =>
        `waiver ${waiver.rule} → ${waiver.target}: '${waiver.rule}' checks the whole graph and reports no target; only target '*' can waive it.`,
    ),
    ...outcome.problems,
  ];
  const byRule = new Map<string, string[]>();
  const warningsByRule = new Map<string, string[]>();
  for (const finding of outcome.violations) {
    const into = severityOf(finding.rule) === 'warn' ? warningsByRule : byRule;
    const messages = into.get(finding.rule) ?? [];
    messages.push(finding.message);
    into.set(finding.rule, messages);
  }
  if (problems.length > 0) {
    byRule.set('architecture-waivers', problems);
  }
  const grouped = (map: ReadonlyMap<string, string[]>) =>
    [...map].map(([rule, messages]) => ({ rule, messages }));
  return {
    violations: grouped(byRule),
    warnings: grouped(warningsByRule),
    waived: [...outcome.waived],
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegExp(
  pattern: string,
  captures: Readonly<Record<string, string>> = {},
): RegExp {
  let source = '^';
  let i = 0;
  while (i < pattern.length) {
    if (pattern.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 3;
      continue;
    }
    if (pattern.startsWith('**', i)) {
      source += '.*';
      i += 2;
      continue;
    }
    if (pattern[i] === '*') {
      source += '[^/]*';
      i += 1;
      continue;
    }
    if (pattern[i] === ':') {
      const nameMatch = /^:([A-Za-z_][A-Za-z0-9_]*)/.exec(pattern.slice(i));
      if (!nameMatch) {
        source += ':';
        i += 1;
        continue;
      }
      const name = nameMatch[1] ?? '';
      if (name in captures) {
        source += escapeRegex(captures[name] ?? '');
      } else {
        source += `(?<${name}>[^/]+)`;
      }
      i += nameMatch[0].length;
      continue;
    }
    source += escapeRegex(pattern[i] ?? '');
    i += 1;
  }
  source += '$';
  return new RegExp(source);
}

/**
 * Matches a repository-relative path against a boundary glob.
 *
 * `**` crosses directories, `*` does not, and `:name` captures one segment.
 * Returns the captures on a match — `{}` when the pattern has none — and
 * `null` otherwise. Pass `captures` to require a segment to equal a value
 * captured earlier (`src/features/:feature/**`).
 */
export function matchPathGlob(
  pattern: string,
  path: string,
  captures: Readonly<Record<string, string>> = {},
): Record<string, string> | null {
  const match = globToRegExp(pattern, captures).exec(path);
  if (!match) return null;
  return { ...captures, ...(match.groups ?? {}) };
}

function stronglyConnectedComponents(
  adjacency: Map<string, string[]>,
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];

  const connect = (id: string): void => {
    indices.set(id, index);
    lowlink.set(id, index);
    index += 1;
    stack.push(id);
    onStack.add(id);

    for (const neighbor of adjacency.get(id) ?? []) {
      if (!indices.has(neighbor)) {
        connect(neighbor);
        lowlink.set(
          id,
          Math.min(lowlink.get(id) ?? 0, lowlink.get(neighbor) ?? 0),
        );
      } else if (onStack.has(neighbor)) {
        lowlink.set(
          id,
          Math.min(lowlink.get(id) ?? 0, indices.get(neighbor) ?? 0),
        );
      }
    }

    if (lowlink.get(id) !== indices.get(id)) return;
    const component: string[] = [];
    let node: string;
    do {
      node = stack.pop() ?? id;
      onStack.delete(node);
      component.push(node);
    } while (node !== id);
    components.push(component);
  };

  for (const id of adjacency.keys()) {
    if (!indices.has(id)) connect(id);
  }
  return components;
}

function cyclePath(
  component: string[],
  adjacency: Map<string, string[]>,
): string[] {
  const allowed = new Set(component);
  if (component.length === 1) {
    const id = component[0];
    return (adjacency.get(id) ?? []).includes(id) ? [id, id] : [id];
  }

  const start = component[0];
  const path: string[] = [];
  const visit = (id: string): boolean => {
    path.push(id);
    for (const next of adjacency.get(id) ?? []) {
      if (!allowed.has(next)) continue;
      if (next === start && path.length > 1) {
        path.push(start);
        return true;
      }
      if (!path.includes(next) && visit(next)) return true;
    }
    path.pop();
    return false;
  };
  return visit(start) ? path : component;
}

function graphOf(
  node: ArchitectureNodeView<ArchitectureCatalog>,
): DependencyGraph {
  const graph = graphByNode.get(node);
  if (!graph) {
    throw new Error(
      'Architecture nodes must come from createArchitectureGraph().',
    );
  }
  return graph;
}

/**
 * Edges grouped by one of their ends, in graph order, so that a walk does not
 * scan the whole graph at each step. Callers build it for their own run: a
 * graph may be edited between two of them.
 */
function indexEdges(
  edges: readonly DependencyGraphEdge[],
  end: 'from' | 'to',
): ReadonlyMap<string, readonly DependencyGraphEdge[]> {
  const index = new Map<string, DependencyGraphEdge[]>();
  for (const edge of edges) {
    const group = index.get(edge[end]);
    if (group) group.push(edge);
    else index.set(edge[end], [edge]);
  }
  return index;
}

function providedLabels(
  provisions: ReadonlyMap<string, readonly DependencyGraphEdge[]>,
  nodesById: Map<string, DependencyGraphNode>,
  ownerId: string,
): string[] {
  return uniqueSorted(
    (provisions.get(ownerId) ?? [])
      .map((edge) => {
        const node = nodesById.get(edge.to);
        const providerName = node?.details?.['providerName'];
        return typeof providerName === 'string' ? providerName : node?.label;
      })
      .filter((label): label is string => Boolean(label)),
  );
}

function outgoingOf(
  graph: DependencyGraph,
  id: string,
  kind?: DependencyGraphEdgeKind,
): DependencyGraphEdge[] {
  return graph.edges.filter(
    (edge) => edge.from === id && (kind === undefined || edge.kind === kind),
  );
}

function assignBranchOwnership(
  graph: DependencyGraph,
  rootIds: readonly string[],
): Map<string, string | 'shared'> {
  const provideTargets = new Set(
    graph.edges
      .filter((edge) => edge.kind === 'provides')
      .map((edge) => edge.to),
  );
  const providedByRoot = new Map<string, Set<string>>();
  for (const rootId of rootIds) {
    providedByRoot.set(
      rootId,
      new Set(
        graph.edges
          .filter((edge) => edge.kind === 'provides' && edge.from === rootId)
          .map((edge) => edge.to),
      ),
    );
  }

  const ownership = new Map<string, string | 'shared'>();
  type WaveItem = { id: string; owner: string };
  let wave: WaveItem[] = [];
  for (const rootId of rootIds) {
    ownership.set(rootId, rootId);
    wave.push({ id: rootId, owner: rootId });
    for (const provided of providedByRoot.get(rootId) ?? []) {
      const current = ownership.get(provided);
      if (current === undefined) {
        ownership.set(provided, rootId);
        wave.push({ id: provided, owner: rootId });
      } else if (current !== rootId) {
        ownership.set(provided, 'shared');
      }
    }
  }

  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge.to);
    outgoing.set(edge.from, list);
  }

  while (wave.length > 0) {
    const next: WaveItem[] = [];
    const claimedThisWave = new Map<string, string>();
    for (const item of wave) {
      if (ownership.get(item.id) === 'shared') continue;
      for (const neighbor of outgoing.get(item.id) ?? []) {
        if (
          provideTargets.has(neighbor) &&
          !providedByRoot.get(item.owner)?.has(neighbor)
        ) {
          continue;
        }
        const existing = ownership.get(neighbor);
        if (existing === 'shared') continue;
        if (existing !== undefined && existing !== item.owner) {
          if (claimedThisWave.has(neighbor)) {
            ownership.set(neighbor, 'shared');
          }
          continue;
        }
        if (existing === undefined) {
          claimedThisWave.set(neighbor, item.owner);
          ownership.set(neighbor, item.owner);
          next.push({ id: neighbor, owner: item.owner });
        }
      }
    }
    wave = next;
  }

  return ownership;
}

function exclusiveIds(
  ownership: Map<string, string | 'shared'>,
  rootId: string,
): Set<string> {
  return new Set(
    [...ownership.entries()]
      .filter(([, owner]) => owner === rootId)
      .map(([id]) => id),
  );
}

function nodeMatches(
  graph: DependencyGraph,
  node: DependencyGraphNode,
  kind: DependencyGraphNodeKind,
  name: string,
): boolean {
  if (kind === 'route') return routePath(node) === name;
  if (kind === 'unique') {
    return node.label === name || node.details?.['canonical'] === name;
  }
  if (kind === 'primitive') {
    return (
      node.details?.['name'] === name ||
      node.label === name ||
      node.label === `craftMethod:${name}` ||
      node.label.endsWith(`:${name}`) ||
      isQualifiedPrimitiveName(graph, node, name)
    );
  }
  return node.label === name;
}

/** `Owner.name`, as the catalog writes a name several owners declare. */
function isQualifiedPrimitiveName(
  graph: DependencyGraph,
  node: DependencyGraphNode,
  name: string,
): boolean {
  const own = node.details?.['name'];
  if (typeof own !== 'string' || !name.endsWith(`.${own}`)) return false;
  const ownerName = name.slice(0, -own.length - 1);
  return graph.nodes.some(
    (candidate) =>
      candidate.id === node.details?.['ownerId'] &&
      candidate.label === ownerName,
  );
}

function fileMatches(
  graph: DependencyGraph,
  node: DependencyGraphNode,
  file?: string,
): boolean {
  if (!file) return true;
  const relativePath = relativeGraphPath(graph, node.filePath);
  if (!relativePath) return false;
  return relativePath === file || relativePath.endsWith(file);
}

function routePath(node: DependencyGraphNode): string {
  const path = node.details?.['path'];
  return typeof path === 'string' ? path : node.label;
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function uniqueNode<C extends ArchitectureCatalog>(
  matches: ArchitectureNodeView<C>[],
  kind: string,
  name: string,
  file?: string,
): ArchitectureNodeView<C> {
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new Error(
      file
        ? `Unknown ${kind} '${name}' in '${file}'.`
        : `Unknown ${kind} '${name}'.`,
    );
  }
  const files = matches
    .map((node) => node.filePath ?? node.id)
    .sort()
    .join(', ');
  throw new Error(
    `Ambiguous ${kind} '${name}'. Disambiguate with file: ${files}`,
  );
}

export {
  architectureWaivers,
  defineArchitectureWaivers,
  type ArchitectureRuleName,
  type ArchitectureWaiver,
  type ArchitectureWaiverTarget,
  type DeclaredArchitectureWaiver,
} from './architecture-waivers.ts';

export { mergeStyleDump, type StyleDump } from './style-graph.ts';
export { collectSchemaAxisBindings } from './schema-axis-graph.ts';
