import { defineConfig } from 'vitest/config';

const workspace = (path: string) =>
  new URL(`../../${path}`, import.meta.url).pathname;

export default defineConfig({
  root: import.meta.dirname,
  // Les packages du workspace se résolvent par leurs sources, même dans un
  // checkout où `npm install` n'a pas encore créé leurs liens.
  resolve: {
    tsconfigPaths: true,
    alias: {
      '@craft-ts/playwright-sessions/architecture': workspace(
        'libs/playwright-sessions/src/architecture.ts',
      ),
      '@craft-ts/playwright-sessions/history': workspace(
        'libs/playwright-sessions/src/history.ts',
      ),
      '@craft-ts/session-trace': workspace(
        'packages/session-trace/src/index.ts',
      ),
      '@craft-ts/dev-tools/dependency-graph': workspace(
        'libs/dev-tools/src/scripts/dependency-graph.ts',
      ),
      '@craft-ts/dev-tools/architecture-graph': workspace(
        'libs/dev-tools/src/scripts/architecture-graph.ts',
      ),
      '@craft-ts/dev-tools/behavior-catalog': workspace(
        'libs/dev-tools/src/scripts/behavior-catalog.ts',
      ),
      // Après ses sous-chemins : sans cet alias, npm fournit la version publiée
      // et les règles modifiées dans le dépôt ne seraient pas appliquées.
      '@craft-ts/dev-tools': workspace('libs/dev-tools/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['architecture/**/*.spec.ts'],
    // Ces tests analysent le programme TypeScript : leur durée suit la charge
    // de la machine, et n'est pas une mesure de performance.
    testTimeout: 180_000,
  },
});
