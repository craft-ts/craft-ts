import {
  assertDeclarativeArchitecture,
  assertLazyRouteTargetsStayLazy,
  assertRouteComponentsInSeparateFiles,
  assertRouteDiProofs,
} from '@craft-ts/dev-tools';
import { beforeAll, expect, it } from 'vitest';
import { loadSearchGraph, project } from './load-graph';

let graph: Awaited<ReturnType<typeof loadSearchGraph>>;
beforeAll(async () => {
  graph = await loadSearchGraph();
});

it('checks declarative structure and analyses the real page', () => {
  expect(graph.nodes.some(({ label }) => label === 'IssueSearch')).toBe(true);
  assertDeclarativeArchitecture(graph);
});
it('checks routed DI contracts', () => assertRouteDiProofs(graph));
it('keeps pages outside route definitions', () =>
  assertRouteComponentsInSeparateFiles(graph));
it('keeps the lazy page outside the entry bundle', () =>
  assertLazyRouteTargetsStayLazy(graph, {
    entryPoints: [`${project}/src/main.ts`],
  }));
