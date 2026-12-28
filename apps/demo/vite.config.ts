/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { defineConfig, type ViteDevServer } from 'vite';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { craftTextLoaderPlugin } from '../../tools/vite-text-loader-plugin.mjs';
// Imported by path, like the other plugins in this config: a Vite config file
// is loaded by Node before any alias exists, so a workspace package specifier
// would not resolve here.
import { craftStyle } from '../../libs/style/src/plugin/vite.ts';
import { craftTsrx } from '../../libs/tsrx/src/vite.ts';
import { craftProductionBuildOptions } from '../../tools/vite-production-options.mjs';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

const root = path.dirname(fileURLToPath(import.meta.url));
const typecheckStatusPath = path.resolve(
  root,
  '../../tmp/demo-typecheck-status.json',
);

/**
 * Set by `src/style-prebuild.spec.ts`, which builds the demo twice to compare
 * the prebuild on (`on`, with its report) and off (`off`). No dump is written
 * then. Unset in every other build.
 */
const prebuildComparison = process.env['CRAFT_DEMO_PREBUILD_COMPARISON'];

function readTypecheckStatus(): { status: 'running' | 'passed' | 'failed' } {
  try {
    const status = JSON.parse(readFileSync(typecheckStatusPath, 'utf8'));
    if (
      status?.status === 'running' ||
      status?.status === 'passed' ||
      status?.status === 'failed'
    ) {
      return { status: status.status };
    }
  } catch {
    // The type-check process may not have written its first status yet.
  }
  return { status: 'running' };
}

function demoTypecheckStatusPlugin() {
  return {
    name: 'demo-typecheck-status',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/__demo/typecheck', (_request, response) => {
        response.statusCode = 200;
        response.setHeader('content-type', 'application/json');
        response.setHeader('cache-control', 'no-store');
        response.end(JSON.stringify(readTypecheckStatus()));
      });
    },
  };
}

export default defineConfig({
  root,
  cacheDir: '../../node_modules/.vite/apps/demo',
  publicDir: 'public',
  plugins: [
    craftTextLoaderPlugin(),
    craftTsrx(),
    demoTypecheckStatusPlugin(),
    // Evaluates every `*.style.ts` in Node and serves the whole sheet as
    // `virtual:craft-style.css`. The aliases are the workspace ones: outside
    // the monorepo, node resolution finds the packages on its own.
    craftStyle({
      // The dump is the style half of the dependency graph. Written on every
      // emission so the graph never reads a picture older than the CSS.
      ...(prebuildComparison
        ? {
            prebuild: prebuildComparison === 'on' ? { report: true } : false,
          }
        : {
            dumpPath: path.resolve(root, '../../tmp/craft-style-graph.json'),
          }),
      // The sheets of the framework's own components (AI overlay, pending
      // indicator, skip link): outside the app root, so listed by path.
      include: [
        path.resolve(root, '../../libs/component/src'),
        path.resolve(root, '../../libs/ai/src'),
        path.resolve(root, '../../libs/ui/src'),
      ],
      alias: {
        '@craft-ts/style': path.resolve(root, '../../libs/style/src/index.ts'),
        '@craft-ts/core/testing': path.resolve(
          root,
          '../../libs/core/src/testing.ts',
        ),
        '@craft-ts/core/devtools': path.resolve(
          root,
          '../../libs/core/src/devtools.ts',
        ),
        '@craft-ts/core/internal': path.resolve(
          root,
          '../../libs/core/src/internal.ts',
        ),
        '@craft-ts/core/server': path.resolve(
          root,
          '../../libs/core/src/server.ts',
        ),
        '@craft-ts/core': path.resolve(root, '../../libs/core/src/index.ts'),
        '@craft-ts/ui/style': path.resolve(root, '../../libs/ui/src/style.ts'),
        // Before the package itself: an alias matches by prefix.
        '@craft-ts/component/style': path.resolve(
          root,
          '../../libs/component/src/style.ts',
        ),
        '@craft-ts/ai/style': path.resolve(root, '../../libs/ai/src/style.ts'),
        '@craft-ts/ai': path.resolve(root, '../../libs/ai/src/index.ts'),
        '@craft-ts/component': path.resolve(
          root,
          '../../libs/component/src/index.ts',
        ),
      },
    }),
    nxReadySignal(),
  ],
  server: {
    port: Number(process.env['CRAFT_DEMO_PORT'] ?? '4200'),
    forwardConsole: true,
    fs: {
      allow: [path.resolve(root, '../..')],
    },
  },
  resolve: {
    mainFields: ['module', 'browser', 'jsnext:main', 'jsnext'],
    tsconfigPaths: true,
  },
  build: craftProductionBuildOptions(
    path.resolve(root, '../../dist/apps/demo'),
  ),
  esbuild: {
    tsconfigRaw: {
      compilerOptions: {
        experimentalDecorators: true,
        useDefineForClassFields: false,
      },
    },
  },
});
