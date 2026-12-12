import {
  assertDeclarativeArchitecture,
  assertLazyRouteTargetsStayLazy,
  assertRouteComponentsInSeparateFiles,
  assertRouteDiProofs,
} from '@craft-ts/dev-tools';
import { beforeAll, expect, it } from 'vitest';
import { loadBoxesGraph, project } from './load-graph';

let graph: Awaited<ReturnType<typeof loadBoxesGraph>>;
beforeAll(async () => {
  graph = await loadBoxesGraph();
});

it('checks declarative structure and analyses the real page', () => {
  expect(graph.nodes.some(({ label }) => label === 'BoxesStore')).toBe(true);
  assertDeclarativeArchitecture(graph);
});
it('checks routed DI contracts', () => assertRouteDiProofs(graph));
it('keeps pages outside route definitions', () =>
  assertRouteComponentsInSeparateFiles(graph));
it('keeps the lazy page outside the entry bundle', () =>
  assertLazyRouteTargetsStayLazy(graph, {
    entryPoints: [`${project}/src/main.ts`],
  }));
