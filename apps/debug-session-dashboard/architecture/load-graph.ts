import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  analyzeDependencyGraph,
  architectureCatalogToTypeScript,
  buildArchitectureCatalog,
  createArchitectureGraph,
  mergeStyleDump,
} from '@craft-ts/dev-tools';
// By path, like the plugin in `vite.config.ts`: the evaluation is a Node
// build step, not app code, and this app's tsconfig does not map the package.
import { loadStyleDump } from '../../../libs/style/src/plugin/vite.ts';
import { architectureCatalog } from './catalog';

const workspaceRoot = resolve(import.meta.dirname, '../../..');
const catalogPath = join(import.meta.dirname, 'catalog.ts');

/**
 * The style modules are evaluated in Node by the same code the build plugin
 * runs; inside the monorepo they resolve the workspace sources, as in
 * `vite.config.ts`.
 */
const styleAlias = {
  '@craft-ts/style': join(workspaceRoot, 'libs/style/src/index.ts'),
  '@craft-ts/core/testing': join(workspaceRoot, 'libs/core/src/testing.ts'),
  '@craft-ts/core/devtools': join(workspaceRoot, 'libs/core/src/devtools.ts'),
  '@craft-ts/core/internal': join(workspaceRoot, 'libs/core/src/internal.ts'),
  '@craft-ts/core/server': join(workspaceRoot, 'libs/core/src/server.ts'),
  '@craft-ts/core': join(workspaceRoot, 'libs/core/src/index.ts'),
  '@craft-ts/ui/style': join(workspaceRoot, 'libs/ui/src/style.ts'),
  '@craft-ts/component/style': join(
    workspaceRoot,
    'libs/component/src/style.ts',
  ),
  '@craft-ts/ai/style': join(workspaceRoot, 'libs/ai/src/style.ts'),
  '@craft-ts/ai': join(workspaceRoot, 'libs/ai/src/index.ts'),
  '@craft-ts/component': join(workspaceRoot, 'libs/component/src/index.ts'),
};

let cached: ReturnType<typeof createArchitectureGraph> | undefined;

export async function loadArchitectureGraph() {
  if (cached) return cached;
  const graph = analyzeDependencyGraph({
    rootDir: workspaceRoot,
    tsConfigFilePath: 'apps/debug-session-dashboard/tsconfig.graph.json',
  });
  writeFileSync(
    catalogPath,
    `// Generated. Do not edit.\n${architectureCatalogToTypeScript(buildArchitectureCatalog(graph))}`,
  );
  // The catalog stays built from the code graph alone: its hash must not move
  // with the style dump, which the build regenerates.
  const styleDump = await loadStyleDump(
    join(workspaceRoot, 'apps/debug-session-dashboard/src'),
    {
      alias: styleAlias,
      include: [
        join(workspaceRoot, 'libs/component/src'),
        join(workspaceRoot, 'libs/ai/src'),
        join(workspaceRoot, 'libs/ui/src'),
      ],
    },
  );
  cached = createArchitectureGraph(
    mergeStyleDump(graph, styleDump),
    architectureCatalog,
  );
  return cached;
}
