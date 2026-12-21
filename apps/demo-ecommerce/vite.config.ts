/// <reference types="vite/client" />
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { craftTextLoaderPlugin } from '../../tools/vite-text-loader-plugin.mjs';
import { craftProductionBuildOptions } from '../../tools/vite-production-options.mjs';
import { craftStyle } from '../../libs/style/src/plugin/vite.ts';
import {
  ECOMMERCE_CATALOG_VERSION,
  encodeEcommerceScenario,
  findEcommerceOperations,
  findEcommerceScenarios,
} from './src/shared/scenario-catalog.ts';
import {
  AGENT_DEMO_GLOBAL,
  AGENT_DEMO_INBOX_PATH,
  AGENT_DEMO_SWITCHES_PATH,
  agentDemoSwitchesFromEnv,
  mergeAgentDemoSwitches,
  type AgentDemoSwitches,
} from './src/shared/agent-demo.ts';
import {
  isOverlayReport,
  linkReportToRecording,
  type ReportLink,
} from './agent/report-gateway.ts';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * The agent demo (`apps/docs/guide/ai/agent-demo.md`), on the dev server
 * only: its switches, written into every page served, and the inbox the
 * overlay posts its reports to. Each report is linked to its recording and
 * opened as a resume request (`agent/report-gateway.ts`).
 */
function agentDemoPlugin(): Plugin {
  let switches: AgentDemoSwitches = agentDemoSwitchesFromEnv(
    process.env['CRAFT_AGENT_DEMO'],
  );
  const logServerUrl =
    process.env['VITE_CRAFT_LOG_SERVER_URL'] ?? 'http://127.0.0.1:4319';
  const inbox: {
    readonly receivedAt: string;
    readonly report: unknown;
    link?: ReportLink;
  }[] = [];
  const json = (response: ServerResponse, status: number, body: unknown) => {
    response.statusCode = status;
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    response.end(JSON.stringify(body));
  };
  const readBody = async (request: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = [];
    for await (const chunk of request)
      chunks.push(Buffer.from(chunk as Uint8Array));
    const text = Buffer.concat(chunks).toString('utf8');
    return text ? JSON.parse(text) : undefined;
  };
  return {
    name: 'ecommerce-agent-demo',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(AGENT_DEMO_SWITCHES_PATH, (request, response) => {
        if (request.method === 'GET') return json(response, 200, switches);
        if (request.method !== 'POST')
          return json(response, 405, { error: 'GET or POST' });
        readBody(request)
          .then((body) => {
            switches = mergeAgentDemoSwitches(switches, body);
            json(response, 200, switches);
          })
          .catch((error: unknown) =>
            json(response, 400, { error: String(error) }),
          );
      });
      server.middlewares.use(AGENT_DEMO_INBOX_PATH, (request, response) => {
        if (request.method === 'GET')
          return json(response, 200, { reports: inbox });
        if (request.method === 'DELETE') {
          inbox.length = 0;
          return json(response, 200, { reports: inbox });
        }
        if (request.method !== 'POST')
          return json(response, 405, { error: 'GET, POST or DELETE' });
        readBody(request)
          .then((report) => {
            const entry: (typeof inbox)[number] = {
              receivedAt: new Date().toISOString(),
              report,
            };
            inbox.push(entry);
            // A few reports are enough for a demo: the oldest go first.
            inbox.splice(0, Math.max(0, inbox.length - 20));
            json(response, 202, { received: inbox.length });
            if (!isOverlayReport(report)) {
              entry.link = {
                status: 'unlinked',
                reason: 'Not a version 1 overlay report.',
              };
              return;
            }
            const origin = request.headers.origin;
            linkReportToRecording(report, {
              logServerUrl,
              ...(origin ? { appOrigin: origin } : {}),
            })
              .then((link) => (entry.link = link))
              .catch(
                (error: unknown) =>
                  (entry.link = { status: 'unlinked', reason: String(error) }),
              );
          })
          .catch((error: unknown) =>
            json(response, 400, { error: String(error) }),
          );
      });
    },
    transformIndexHtml: () => [
      {
        tag: 'script',
        injectTo: 'head-prepend',
        children: `globalThis[${JSON.stringify(AGENT_DEMO_GLOBAL)}] = ${JSON.stringify(switches)};`,
      },
    ],
  };
}

function demoServerPlugin() {
  return {
    name: 'ecommerce-server',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/__craft/scenarios', (request, response) => {
        if (request.method !== 'GET') {
          response.statusCode = 405;
          response.end();
          return;
        }
        const url = new URL(request.url ?? '/', 'http://localhost');
        response.setHeader('content-type', 'application/json; charset=utf-8');
        response.setHeader('cache-control', 'no-store');
        try {
          const operationId = url.searchParams.get('operationId');
          const scenarioId = url.searchParams.get('scenarioId');
          const result =
            operationId && scenarioId
              ? encodeEcommerceScenario(operationId, scenarioId)
              : {
                  catalogVersion: ECOMMERCE_CATALOG_VERSION,
                  operations: findEcommerceOperations({
                    route: url.searchParams.get('route') ?? undefined,
                    operationId: operationId ?? undefined,
                    text: url.searchParams.get('q') ?? undefined,
                  }),
                  scenarios: findEcommerceScenarios({
                    route: url.searchParams.get('route') ?? undefined,
                    operationId: operationId ?? undefined,
                    text: url.searchParams.get('q') ?? undefined,
                  }),
                };
          response.statusCode = 200;
          response.end(JSON.stringify(result));
        } catch (error) {
          response.statusCode = 404;
          response.end(
            JSON.stringify({
              error: error instanceof Error ? error.message : String(error),
            }),
          );
        }
      });
      server.middlewares.use('/api', (request, response) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(request.headers))
          if (value !== undefined)
            headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        const method = request.method ?? 'GET';
        const hasBody = method !== 'GET' && method !== 'HEAD';
        const webRequest = new Request(
          // `originalUrl` garde le préfixe `/api` que le middleware retire de `url`.
          `http://${request.headers.host ?? 'localhost'}${request.originalUrl ?? request.url ?? '/'}`,
          {
            method,
            headers,
            ...(hasBody
              ? { body: request as unknown as BodyInit, duplex: 'half' }
              : {}),
          } as RequestInit,
        );
        // Chargé à chaque requête : Vite garde le module en cache et ne le
        // recharge qu'après une modification du code serveur.
        void server
          .ssrLoadModule('/src/server/server.ts')
          .then(({ handleDemoRequest }) => handleDemoRequest(webRequest))
          .then(async (result) => {
            response.statusCode = result.status;
            result.headers.forEach((value, key) =>
              response.setHeader(key, value),
            );
            response.end(Buffer.from(await result.arrayBuffer()));
          })
          .catch((error: unknown) => {
            if (!response.headersSent) response.statusCode = 500;
            response.end('Internal Server Error');
            console.error(error);
          });
      });
    },
  };
}

export default defineConfig({
  root,
  cacheDir: '../../node_modules/.vite/apps/demo-ecommerce',
  publicDir: false,
  plugins: [
    craftTextLoaderPlugin(),
    agentDemoPlugin(),
    demoServerPlugin(),
    craftStyle({
      include: [
        path.resolve(root, '../../libs/component/src'),
        path.resolve(root, '../../libs/ai/src'),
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
    port: Number(process.env['CRAFT_DEMO_ECOMMERCE_PORT'] ?? 4204),
    forwardConsole: true,
    fs: { allow: [path.resolve(root, '../..')] },
  },
  resolve: {
    tsconfigPaths: true,
    mainFields: ['module', 'browser', 'jsnext:main', 'jsnext'],
  },
  build: craftProductionBuildOptions(
    path.resolve(root, '../../dist/apps/demo-ecommerce'),
  ),
});
