import { describe, expect, it } from 'vitest';
import {
  assertPrimitiveLoaderRequirements,
  createArchitectureGraph,
} from '@craft-ts/dev-tools';

type ArchitectureGraph = ReturnType<typeof createArchitectureGraph>;

// #region example
export function keepLoadersOnAServerFunction(graph: ArchitectureGraph) {
  assertPrimitiveLoaderRequirements(graph.graph, {
    primitives: ['query', 'mutation'],
    requirements: [
      {
        label: 'a server function',
        matches: ({ edge }) => edge.details?.['serverFunction'] === true,
      },
    ],
  });
}
// #endregion example

describe('guide/testing/architecture/primitive-loader-requirements.md #example', () => {
  it('keeps the documented assertion type-safe', () => {
    expect(keepLoadersOnAServerFunction).toEqual(expect.any(Function));
  });
});
