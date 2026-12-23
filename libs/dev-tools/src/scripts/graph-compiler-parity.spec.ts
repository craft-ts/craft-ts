import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { analyzeDependencyGraph } from './dependency-graph';
import { collectRouteNavigations } from './route-path-param-navigation';
import { collectSchemaAxisBindings } from './schema-axis-graph';

const workspaceRoot = resolve(import.meta.dirname, '../../../..');

/** The binary of TypeScript 7.1 for this machine. */
function typescriptBinary(): string {
  const native = createRequire(import.meta.url).resolve(
    '@typescript/native/package.json',
  );
  const platform = createRequire(native).resolve(
    `@typescript/typescript-${process.platform}-${process.arch}/package.json`,
  );
  const name = process.platform === 'win32' ? 'tsc.exe' : 'tsc';
  return join(dirname(platform), 'lib', name);
}

const analyse = () =>
  analyzeDependencyGraph({
    rootDir: workspaceRoot,
    tsConfigFilePath: 'apps/demo-ssr/tsconfig.graph.json',
    collectors: [collectRouteNavigations, collectSchemaAxisBindings],
  });

afterEach(() => vi.unstubAllEnvs());

it('gives the graph of TypeScript 7.1 itself, which tsrs ports', () => {
  const graph = analyse();
  vi.stubEnv('CRAFT_GRAPH_COMPILER', typescriptBinary());
  const reference = analyse();

  expect(graph.nodes.length).toBeGreaterThan(100);
  expect(graph).toEqual(reference);
}, 60_000);

it('refuses a compiler that does not exist', () => {
  vi.stubEnv('CRAFT_GRAPH_COMPILER', join(workspaceRoot, 'no-such-compiler'));

  expect(analyse).toThrow('no compiler at');
});
