import { describe, expect, it } from 'vitest';
import { assertDeclarativeArchitecture } from '../../../src/index';
import { loadArchitectureFixture } from '../load-graph';

describe('assertDeclarativeArchitecture', () => {
  it('accepts a valid app', () => {
    const graph = loadArchitectureFixture('app');
    expect(() => assertDeclarativeArchitecture(graph.graph)).not.toThrow();
  });

  it('rejects the same HTTP verb+url called twice', () => {
    const graph = loadArchitectureFixture('duplicate-http');
    expect(() => assertDeclarativeArchitecture(graph.graph)).toThrow(
      /GET users/,
    );
  });

  it('rejects a mutation that no query reacts to', () => {
    const graph = loadArchitectureFixture('orphan-mutation');
    expect(() => assertDeclarativeArchitecture(graph.graph)).toThrow(
      /Mutation save has no query or state reacting to it/,
    );
  });

  it('accepts a mutation that only a state reacts to', () => {
    const graph = loadArchitectureFixture('state-reacts-to-mutation');
    expect(() => assertDeclarativeArchitecture(graph.graph)).not.toThrow();
  });
});
