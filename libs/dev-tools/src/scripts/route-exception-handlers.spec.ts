/**
 * `craftRoute(path, def, handlers)` and `{ path, handleExceptions }` are the
 * same route at runtime. Handlers passed as the third argument were once
 * invisible to the graph, so their services and HTTP calls escaped every
 * architecture check.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  analyzeDependencyGraph,
  type DependencyGraph,
} from './dependency-graph.ts';

const dir = mkdtempSync(join(tmpdir(), 'craft-route-handlers-'));
let graph: DependencyGraph;

const handlers = `{
  DENIED: craftExceptionHandler(function* ({ renderComponent }) {
    const audit = yield* Audit();
    yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/denied',
      success: response(),
    }));
    return renderComponent({
      loadComponent: () => import('./denied').then((m) => m.Denied),
    });
  }),
}`;

beforeAll(() => {
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { strict: true },
      files: ['app.routes.ts', 'denied.ts'],
    }),
  );
  writeFileSync(
    join(dir, 'denied.ts'),
    `
    declare function craftComponent(name: string, template: unknown): unknown;
    export const Denied = craftComponent('Denied', () => null);
    `,
  );
  writeFileSync(
    join(dir, 'app.routes.ts'),
    `
    declare const craftService: any;
    declare const CraftHttpClient: any;
    declare function craftRoutes(name: string, routes: unknown[]): unknown;
    declare function craftRoute(path: string, def: object, handlers?: unknown): object;
    declare function craftExceptionHandler(handler: Function): object;
    const { Audit } = craftService(
      { name: 'Audit', providedIn: 'global' },
      function* () { return {}; },
    );
    export const routes = craftRoutes('shop', [
      craftRoute('argument', { loadComponent: () => null }, ${handlers}),
      { path: 'field', loadComponent: () => null, handleExceptions: ${handlers} },
      craftRoute('provided', { loadComponent: () => null }, ${handlers})
        .withProviders(() => []),
    ]);
    `,
  );
  graph = analyzeDependencyGraph({
    rootDir: dir,
    tsConfigFilePath: 'tsconfig.json',
  });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** What leaves a route and its hooks, with the route's own name taken out. */
function reachedFrom(path: string): string[] {
  const route = graph.nodes.find(
    (node) => node.kind === 'route' && node.label === `shop:${path}`,
  )!;
  const hook = `route-hook:${route.id}:handleExceptions`;
  const label = (id: string): string =>
    graph.nodes.find((node) => node.id === id)!.label;
  return graph.edges
    .filter((edge) => edge.from === route.id || edge.from === hook)
    .map(
      (edge) =>
        `${edge.from === hook ? 'handlers' : 'route'} ${edge.kind} ${label(edge.to).replace(`shop:${path}`, 'route')}`,
    )
    .sort();
}

describe('the exception handlers of a route', () => {
  it.each(['argument', 'provided'])(
    'are read from the third argument of craftRoute (%s)',
    (path) => {
      expect(reachedFrom(path)).toEqual(
        expect.arrayContaining([
          'route contains route.handleExceptions',
          'route depends-on Audit',
          'route loads Denied',
          'handlers depends-on Audit',
          expect.stringMatching(/^handlers \S+ .*\/api\/denied/),
        ]),
      );
    },
  );

  it('give the same graph in the third argument as in handleExceptions', () => {
    expect(reachedFrom('argument')).toEqual(reachedFrom('field'));
  });
});
