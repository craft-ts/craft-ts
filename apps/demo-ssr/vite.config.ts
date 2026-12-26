/// <reference types="vite/client" />
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type ViteDevServer } from 'vite';
import * as path from 'node:path';
import { loadCraftStyle } from '../../tools/vite-craft-style-loader.mjs';
import { craftProductionBuildOptions } from '../../tools/vite-production-options.mjs';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

const craftStyle = await loadCraftStyle();

const PAGE_PREFIXES = ['/src/', '/@', '/node_modules/', '/assets/', '/favicon'];
const typecheckStatusPath = path.resolve(
  import.meta.dirname,
  '../../tmp/demo-ssr-typecheck-status.json',
);

function readTypecheckStatus(): {
  status: 'running' | 'passed' | 'failed';
} {
  // No type check runs next to this server (the browser scenarios): without a
  // status file the page would ask for one every 250 ms, forever.
  if (process.env['DEMO_SSR_TYPECHECK'] === 'off') return { status: 'passed' };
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

function demoSsrTypecheckStatusPlugin() {
  return {
    name: 'demo-ssr-typecheck-status',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/__demo-ssr/typecheck', (_request, response) => {
        response.statusCode = 200;
        response.setHeader('content-type', 'application/json');
        response.setHeader('cache-control', 'no-store');
        response.end(JSON.stringify(readTypecheckStatus()));
      });
    },
  };
}

function ssrDemoPlugin() {
  // The development server only: tokens do not survive its restart.
  const formSecret =
    process.env['FORM_SECRET'] ?? randomBytes(48).toString('base64');
  return {
    name: 'demo-ssr-renderer',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, response, next) => {
        const requestUrl = request.url ?? '/';
        const url = new URL(
          requestUrl,
          `http://${request.headers.host ?? 'localhost'}`,
        );

        if (PAGE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
          next();
          return;
        }

        void (async () => {
          try {
            const [
              { serverFunctionRoute },
              { createDemoForms },
              { developmentApplication, formPageOf },
              { respondWithApplication },
            ] = await Promise.all([
              server.ssrLoadModule('/src/server-functions.ts'),
              server.ssrLoadModule('/src/server-forms.ts'),
              server.ssrLoadModule('/src/form-route.ts'),
              server.ssrLoadModule('/src/node-adapter.ts'),
            ]);
            const forms = createDemoForms(formSecret);
            if (
              url.pathname === serverFunctionRoute.path ||
              url.pathname === forms.path
            ) {
              await respondWithApplication(
                developmentApplication(forms),
                request,
                response,
              );
              return;
            }

            const renderer = await server.ssrLoadModule('/src/server.ts');

            if (url.pathname === '/api/deferred') {
              const payload = await renderer.renderDeferredApi();
              response.statusCode = 200;
              response.setHeader(
                'content-type',
                'application/json; charset=utf-8',
              );
              response.setHeader('cache-control', 'no-store');
              response.end(JSON.stringify(payload));
              return;
            }

            const page = await formPageOf(
              forms,
              url,
              request.headers.cookie ?? '',
            );
            const result = await renderer.renderPage(
              url,
              undefined,
              undefined,
              page?.form,
            );
            response.statusCode = result.status;
            for (const [name, value] of page?.headers() ?? []) {
              response.setHeader(name, value);
            }
            response.setHeader('content-type', 'text/html; charset=utf-8');
            response.setHeader('x-demo-rendered-by', 'ssr');
            response.end(result.html);
          } catch (error) {
            next(error);
          }
        })();
      });
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/demo-ssr',
  publicDir: 'public',
  plugins: [
    demoSsrTypecheckStatusPlugin(),
    ssrDemoPlugin(),
    craftStyle({
      include: [path.resolve(import.meta.dirname, '../../libs/component/src')],
      alias: {
        '@craft-ts/style': path.resolve(
          import.meta.dirname,
          '../../libs/style/src/index.ts',
        ),
        '@craft-ts/core/testing': path.resolve(
          import.meta.dirname,
          '../../libs/core/src/testing.ts',
        ),
        '@craft-ts/core/devtools': path.resolve(
          import.meta.dirname,
          '../../libs/core/src/devtools.ts',
        ),
        '@craft-ts/core/internal': path.resolve(
          import.meta.dirname,
          '../../libs/core/src/internal.ts',
        ),
        '@craft-ts/core/server': path.resolve(
          import.meta.dirname,
          '../../libs/core/src/server.ts',
        ),
        '@craft-ts/core': path.resolve(
          import.meta.dirname,
          '../../libs/core/src/index.ts',
        ),
        '@craft-ts/component': path.resolve(
          import.meta.dirname,
          '../../libs/component/src/index.ts',
        ),
      },
    }),
    nxReadySignal(),
  ],
  server: {
    port: 4300,
    forwardConsole: true,
    fs: {
      allow: ['../..'],
    },
  },
  resolve: {
    tsconfigPaths: true,
  },
  build: craftProductionBuildOptions(
    path.resolve(import.meta.dirname, '../../dist/apps/demo-ssr'),
    { manifest: true },
  ),
});
