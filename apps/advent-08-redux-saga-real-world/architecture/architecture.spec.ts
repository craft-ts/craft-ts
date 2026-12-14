import {
  assertDeclarativeArchitecture,
  assertLazyRouteTargetsStayLazy,
  assertRouteComponentsInSeparateFiles,
  assertRouteDiProofs,
} from '@craft-ts/dev-tools';
import { beforeAll, expect, it } from 'vitest';
import { loadBrowserGraph, project } from './load-graph';

let graph: Awaited<ReturnType<typeof loadBrowserGraph>>;
beforeAll(async () => {
  graph = await loadBrowserGraph();
});

it('checks declarative structure and analyses the real browser', () => {
  expect(graph.nodes.some(({ label }) => label === 'GithubBrowser')).toBe(true);
  assertDeclarativeArchitecture(graph);
});
it('checks routed DI contracts', () => assertRouteDiProofs(graph));
it('keeps pages outside route definitions', () =>
  assertRouteComponentsInSeparateFiles(graph));
it('keeps the lazy page outside the entry bundle', () =>
  assertLazyRouteTargetsStayLazy(graph, {
    entryPoints: [`${project}/src/main.ts`],
  }));
