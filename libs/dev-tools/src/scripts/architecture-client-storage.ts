import { relative } from 'node:path';
import type { DependencyGraph } from './dependency-graph.js';

/** Report each statically known entry with more than one read-modify-write owner. */
export function clientStorageWriteOwnershipFindings(graph: DependencyGraph) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const writers = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (
      edge.kind !== 'writes' ||
      nodes.get(edge.from)?.kind !== 'client-storage-writer' ||
      nodes.get(edge.to)?.kind !== 'client-storage-entry'
    )
      continue;
    const group = writers.get(edge.to) ?? new Set<string>();
    group.add(edge.from);
    writers.set(edge.to, group);
  }
  return [...writers.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([target, group]) => {
      if (group.size < 2) return [];
      const entry = nodes.get(target)!;
      const { backend, scope, key } = entry.details as {
        backend: string;
        scope: readonly string[];
        key: string;
      };
      const operations = [...group].sort().map((id) => {
        const owner = nodes.get(id)!;
        return `${owner.label} (${relative(graph.rootDir, owner.filePath!).replaceAll('\\', '/')}:${owner.line})`;
      });
      const namespace = scope.length
        ? ` (${scope.map((part) => JSON.stringify(part)).join(' / ')})`
        : '';
      return [
        {
          target,
          message: `${backend}${namespace} key ${JSON.stringify(key)} is read and rewritten by independent operations: ${operations.join(', ')}. These operations can overwrite each other's changes. Give the entry one write owner (for example a persisted state, a serialized storage service, or a single transaction).`,
        },
      ];
    });
}
