import { describe, expect, it } from 'vitest';
import {
  clientStorageWriteOwnershipFindings,
  createArchitectureGraph,
} from '@craft-ts/dev-tools';

type ArchitectureGraph = ReturnType<typeof createArchitectureGraph>;

// #region example
/** One line per entry rewritten by more than one read–modify–write owner. */
export function overlappingClientStorageWrites(graph: ArchitectureGraph) {
  return clientStorageWriteOwnershipFindings(graph.graph).map(
    ({ message }) => message,
  );
}
// #endregion example

describe('guide/testing/architecture/client-storage-write-ownership.md #example', () => {
  it('reports nothing for a graph without client storage', () => {
    const graph = {
      graph: { rootDir: '/app', nodes: [], edges: [] },
    } as unknown as ArchitectureGraph;

    expect(overlappingClientStorageWrites(graph)).toEqual([]);
  });
});
