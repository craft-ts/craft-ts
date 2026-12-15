import { describe, expect, it } from 'vitest';
import { assertPersistedPrimitiveHasUnique } from '../../../src/index';
import { loadArchitectureFixture } from '../load-graph';

describe('assertPersistedPrimitiveHasUnique', () => {
  it('accepts persisted primitives wrapped in craftUnique', () => {
    const graph = loadArchitectureFixture('app');
    expect(() => assertPersistedPrimitiveHasUnique(graph.graph)).not.toThrow();
  });

  it('does not require craftUnique from a memory-only insertQueryCache', () => {
    const graph = loadArchitectureFixture('memory-cache');
    expect(() => assertPersistedPrimitiveHasUnique(graph.graph)).not.toThrow();
  });

  it('rejects a persisted primitive whose identity is not craftUnique', () => {
    const graph = loadArchitectureFixture('persisted-without-unique');
    expect(() => assertPersistedPrimitiveHasUnique(graph.graph)).toThrow(
      /Persisted query leaked is missing craftUnique/,
    );
  });
});
