import type { DependencyGraph } from '@craft-ts/dev-tools';

/**
 * These two pages rewrite a hyperscript page to compare the two syntaxes: same
 * service, same control names, on a route of their own. Only they are left out;
 * any other `.tsrx` page is checked like the rest of the app.
 */
const TSRX_TWINS = [
  '/examples/tsrx/loading-orders-tsrx.tsrx',
  '/examples/tsrx/task-board-tsrx.tsrx',
];

export function withoutTsrxTwin(graph: DependencyGraph): DependencyGraph {
  const nodes = graph.nodes.filter(
    (node) => !TSRX_TWINS.some((twin) => node.filePath?.endsWith(twin)),
  );
  const ids = new Set(nodes.map((node) => node.id));
  return {
    ...graph,
    nodes,
    edges: graph.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)),
  };
}
