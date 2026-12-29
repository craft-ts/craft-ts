import { describe, expect, it } from 'vitest';
import { assertArchitecture } from '../../../src/index';
import { loadArchitectureFixture } from '../load-graph';

/**
 * The generated suite has no spec file of their own for these rules: it relies
 * on `assertArchitecture` to fail on each of them.
 */
describe('assertArchitecture in the generated suite', () => {
  it.each([
    ['duplicate-unique', /Duplicate craftUnique/],
    ['duplicate-http', /Duplicate HTTP GET users/],
    ['computed-calls-method', /craftComputed label calls/],
    ['duplicate-primitive-method', /is reused at multiple call sites/],
    ['unused-primitive-method', /is never used in this project/],
    ['service-cycle', /Dependency cycle/],
    ['orphan-mutation', /Mutation save has no query or state reacting to it/],
  ] as const)('fails on the %s fixture', (fixture, message) => {
    const graph = loadArchitectureFixture(fixture);
    expect(() => assertArchitecture(graph.graph)).toThrow(message);
  });
});
