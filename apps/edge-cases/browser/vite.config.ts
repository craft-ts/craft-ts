import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const root = import.meta.dirname;
const lib = (file: string) => path.resolve(root, '../../..', file);

/** `/case/<name>`: the server render of a case, in `index.html`. */
const serverRender: Plugin = {
  name: 'edge-cases-server-render',
  configureServer(server) {
    server.middlewares.use('/case/', (request, response, next) => {
      const name = (request.url ?? '').replace(/^\/|\?.*$/g, '');
      void server
        .ssrLoadModule('/server.ts')
        .then(async (module) => {
          const html: string | undefined = await module['renderCase'](name);
          if (html === undefined) return next();
          response.setHeader('content-type', 'text/html; charset=utf-8');
          // Byte for byte: a transform could hide what the parser would read.
          response.end(
            readFileSync(path.join(root, 'index.html'), 'utf8')
              .replace('__CASE__', () => name)
              .replace('__HTML__', () => html),
          );
        })
        .catch(next);
    });
  },
};

export default defineConfig({
  root,
  cacheDir: lib('node_modules/.vite/apps/edge-cases-browser'),
  appType: 'custom',
  plugins: [serverRender],
  server: { hmr: false, fs: { allow: [lib('.')] } },
  resolve: {
    tsconfigPaths: true,
    alias: {
      '@craft-ts/ai': lib('libs/ai/src/index.ts'),
      '@craft-ts/browser/element': lib('libs/browser/src/element.ts'),
      '@craft-ts/browser': lib('libs/browser/src/index.ts'),
      '@craft-ts/core/testing': lib('libs/core/src/testing.ts'),
      '@craft-ts/core/devtools': lib('libs/core/src/devtools.ts'),
      '@craft-ts/core/internal': lib('libs/core/src/internal.ts'),
      '@craft-ts/core/server': lib('libs/core/src/server.ts'),
      '@craft-ts/core': lib('libs/core/src/index.ts'),
      '@craft-ts/component': lib('libs/component/src/index.ts'),
      '@craft-ts/style': lib('libs/style/src/index.ts'),
    },
  },
});
