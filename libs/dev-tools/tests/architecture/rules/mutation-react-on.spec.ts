import { describe, expect, it } from 'vitest';
import { assertMutationHasReactOn } from '../../../src/index';
import { loadArchitectureFixture } from '../load-graph';

describe('assertMutationHasReactOn', () => {
  it('accepts an app with no orphan mutations', () => {
    const graph = loadArchitectureFixture('app');
    expect(() => assertMutationHasReactOn(graph.graph)).not.toThrow();
  });

  it('rejects a mutation that no query reacts to', () => {
    const graph = loadArchitectureFixture('orphan-mutation');
    expect(() => assertMutationHasReactOn(graph.graph)).toThrow(
      /Mutation save has no query or state reacting to it/,
    );
  });

  it('accepts a mutation that only a state reacts to', () => {
    const graph = loadArchitectureFixture('state-reacts-to-mutation');
    expect(() => assertMutationHasReactOn(graph.graph)).not.toThrow();
  });
});
