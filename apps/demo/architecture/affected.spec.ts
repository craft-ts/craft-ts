import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  assertHttpEndpointUnique,
  assertNoDependencyCycles,
  type DependencyGraph,
} from '@craft-ts/dev-tools';
import { affectedDemoGraph, createAffectedRuleChecks } from './affected';

const fixtures: string[] = [];
afterEach(() => {
  for (const root of fixtures.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture(contents: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'demo-affected-spec-'));
  fixtures.push(root);
  for (const [file, text] of Object.entries(contents)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

function graphAt(rootDir: string): DependencyGraph {
  return {
    version: 1,
    rootDir,
    tsConfigFilePath: join(rootDir, 'apps/demo/tsconfig.graph.json'),
    nodes: [],
    edges: [],
  };
}

it('links a plain helper to its Craft consumers and preserves dynamic test fallbacks', () => {
  const root = fixture({
    'apps/demo/tsconfig.graph.json': JSON.stringify({
      compilerOptions: { module: 'esnext', moduleResolution: 'bundler' },
      include: ['src/**/*.ts'],
    }),
    'apps/demo/src/values.ts': 'export const value = 42;',
    'apps/demo/src/page.ts': "export { value } from './values';",
    'apps/demo/src/page.spec.ts': "const name = './page'; void import(name);",
    'apps/demo/src/routes.ts': 'export const routes = [];',
    'apps/demo/src/unrelated.ts': 'export const other = 1;',
  });
  const graph = graphAt(root);
  graph.nodes = [
    {
      id: 'page',
      kind: 'component',
      label: 'Page',
      filePath: join(root, 'apps/demo/src/page.ts'),
    },
    {
      id: 'route',
      kind: 'route',
      label: 'Route',
      filePath: join(root, 'apps/demo/src/routes.ts'),
    },
    {
      id: 'unrelated',
      kind: 'component',
      label: 'Unrelated',
      filePath: join(root, 'apps/demo/src/unrelated.ts'),
    },
  ];
  graph.edges = [{ from: 'route', to: 'page', kind: 'loads', evidence: 'ast' }];
  const impact = affectedDemoGraph(graph, ['apps/demo/src/values.ts']);
  expect(impact.nodes.map((node) => node.id)).toEqual(['page', 'route']);
  expect(impact.files).toEqual([
    'apps/demo/src/page.ts',
    'apps/demo/src/routes.ts',
    'apps/demo/src/values.ts',
  ]);
  expect(impact.fullUnitTests).toBe(true);
});

it('follows a plain helper into the .tsrx that imports it', () => {
  const root = fixture({
    'apps/demo/tsconfig.graph.json': JSON.stringify({
      compilerOptions: { module: 'esnext', moduleResolution: 'bundler' },
      include: ['src/**/*.ts', 'src/**/*.tsrx'],
    }),
    'apps/demo/src/values.ts': 'export const value = 42;',
    'apps/demo/src/page.tsrx':
      "import { value } from './values';\nexport const page = <p>{value}</p>;",
    'apps/demo/src/routes.ts': "export { page } from './page.tsrx';",
  });
  const graph = graphAt(root);
  graph.nodes = [
    {
      id: 'route',
      kind: 'route',
      label: 'Route',
      filePath: join(root, 'apps/demo/src/routes.ts'),
    },
  ];
  expect(affectedDemoGraph(graph, ['apps/demo/src/values.ts']).files).toEqual([
    'apps/demo/src/page.tsrx',
    'apps/demo/src/routes.ts',
    'apps/demo/src/values.ts',
  ]);
});

it('narrows shared route scenarios only for a feature with known consumers', () => {
  const page = 'apps/demo/src/app/examples/i18n.ts';
  const routeTable = 'apps/demo/src/app/app.routes.ts';
  const root = fixture({
    'apps/demo/tsconfig.graph.json': JSON.stringify({
      compilerOptions: { module: 'esnext', moduleResolution: 'bundler' },
      include: ['src/**/*.ts'],
    }),
    [page]: 'export const page = 42;',
    [routeTable]: "void import('./examples/i18n');",
  });
  const graph = graphAt(root);
  graph.nodes = [
    {
      id: 'page',
      kind: 'component',
      label: 'Page',
      filePath: join(root, page),
    },
    {
      id: 'route',
      kind: 'route',
      label: 'demo:i18n',
      filePath: join(root, routeTable),
    },
  ];
  graph.edges = [{ from: 'route', to: 'page', kind: 'loads', evidence: 'ast' }];
  expect(affectedDemoGraph(graph, [page]).narrowRouteLabels).toEqual([
    'demo:i18n',
  ]);
  writeFileSync(
    join(root, 'apps/demo/src/app/unknown.ts'),
    "void import('./examples/i18n');",
  );
  expect(affectedDemoGraph(graph, [page]).narrowRouteLabels).toEqual([]);
});

it('reuses unchanged endpoint proofs but catches a second call site in another file', () => {
  const root = fixture({
    'libs/dev-tools/src/scripts/architecture-graph.ts': '',
    'apps/demo/architecture/affected.ts': '',
    'apps/demo/architecture/architecture.spec.ts': '',
  });
  const graph = graphAt(root);
  graph.nodes = [
    {
      id: 'users',
      kind: 'http-endpoint',
      label: 'GET users',
      details: {
        method: 'GET',
        url: 'users',
        callSites: [{ filePath: 'one.ts' }],
      },
    },
    {
      id: 'books',
      kind: 'http-endpoint',
      label: 'GET books',
      details: {
        method: 'GET',
        url: 'books',
        callSites: [{ filePath: 'books.ts' }],
      },
    },
  ];
  const checks = createAffectedRuleChecks(root);
  checks.check('http-endpoint', graph, assertHttpEndpointUnique);
  expect(checks.results['http-endpoint']).toEqual({ checked: 2, reused: 0 });
  checks.check('http-endpoint', graph, assertHttpEndpointUnique);
  expect(checks.results['http-endpoint']).toEqual({ checked: 0, reused: 2 });

  const endpoint = graph.nodes[0]!;
  endpoint.details = {
    ...endpoint.details,
    callSites: [{ filePath: 'one.ts' }, { filePath: 'two.ts' }],
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(() =>
      checks.check('http-endpoint', graph, assertHttpEndpointUnique),
    ).toThrow('users');
    expect(checks.results['http-endpoint']).toEqual({ checked: 1, reused: 1 });
  }
});

it('revalidates the global cycle input when a back edge is added', () => {
  const root = fixture({
    'libs/dev-tools/src/scripts/architecture-graph.ts': '',
    'apps/demo/architecture/affected.ts': '',
    'apps/demo/architecture/architecture.spec.ts': '',
  });
  const graph = graphAt(root);
  graph.nodes = ['a', 'b'].map((id) => ({ id, kind: 'service', label: id }));
  graph.edges = [{ from: 'a', to: 'b', kind: 'depends-on', evidence: 'ast' }];
  const checks = createAffectedRuleChecks(root);
  checks.check('dependency-cycles', graph, assertNoDependencyCycles);
  graph.nodes[0]!.sourceHash = 'new implementation';
  graph.edges[0]!.proof = { filePath: 'changed.ts', line: 42 };
  checks.check('dependency-cycles', graph, assertNoDependencyCycles);
  expect(checks.results['dependency-cycles']).toEqual({
    checked: 0,
    reused: 1,
  });
  graph.edges.push({ from: 'b', to: 'a', kind: 'depends-on', evidence: 'ast' });
  expect(() =>
    checks.check('dependency-cycles', graph, assertNoDependencyCycles),
  ).toThrow();
  expect(checks.results['dependency-cycles']).toEqual({
    checked: 1,
    reused: 0,
  });
});
