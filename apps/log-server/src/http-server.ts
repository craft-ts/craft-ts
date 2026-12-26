import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseBatch } from './log-entry.js';
import type { LogStore } from './log-store.js';
import type {
  DebugSessionStore,
  PortableDebugSession,
  StoredEnvironmentProfile,
} from './debug-session-store.js';
import {
  isDebugSessionTestMetadata,
  isResumeSessionMetadata,
} from './debug-session-store.js';
import {
  PORTABLE_DEBUG_SESSION_VERSION,
  PREVIOUS_PORTABLE_DEBUG_SESSION_VERSION,
  LEGACY_PORTABLE_DEBUG_SESSION_VERSION,
} from './debug-session-store.js';
import {
  compareSessionTraces,
  isGoldenSetManifest,
  isSessionHistory,
  normalizeSessionTrace,
  replayablePart,
  selectGoldenSet,
  SESSION_HISTORY_FILE,
  type PortableSessionForTrace,
  type SessionHistory,
  type SessionTrace,
} from '@craft-ts/session-trace';
import {
  goldenSetCandidates,
  openedByTooling,
} from './golden-set-candidates.js';
import type { ThumbnailService } from './thumbnails/thumbnail-service.js';
import type { SuiteReplayer, SuiteReplayResult } from './suite-replay.js';
import type { SessionsCheckAccess } from './sessions-check.js';
import {
  parseResumeCheckpointInput,
  summarizeCheckpoint,
  type ResumeCheckpointStore,
} from './resume-checkpoints.js';
import {
  parseResumeMessageInput,
  parseResumeRequestInput,
  ResumeRequestBoard,
} from './resume-requests.js';
import {
  parseResumeRecipeInput,
  ResumeRecipeStore,
  type ResumeRecipeRun,
} from './resume-recipes.js';
import type { ThumbnailManifest } from './thumbnails/thumbnail-store.js';
import {
  behaviorCoverageWithObservations,
  readBehaviorCoverage,
  type SessionSteps,
} from './behavior-coverage.js';

export type LogHttpServerOptions = {
  readonly store: LogStore;
  readonly sessionStore?: DebugSessionStore;
  /** Explicit roots from which read-only Playwright histories may be served. */
  readonly e2eSessionRoots?: readonly string[];
  /** App directories whose `.craft/behavior-coverage.json` the dashboard shows. */
  readonly behaviorApps?: readonly string[];
  /** Prepares and serves the thumbnails of archived sessions. */
  readonly thumbnails?: ThumbnailService;
  /** Replays an archived session as the regression suite does (`POST /sessions/:id/suite-replay`). */
  readonly suiteReplay?: SuiteReplayer;
  /** The last base-against-head check of an app, and approving a change it found. */
  readonly sessionsCheck?: SessionsCheckAccess;
  /** Where the dashboard leaves "resume here" for the AI; one per server by default. */
  readonly resumeRequests?: ResumeRequestBoard;
  /** Frozen resume points, on disk next to the sessions. */
  readonly checkpoints?: ResumeCheckpointStore;
  /** Replayable guided-resume recipes and their execution journals. */
  readonly recipes?: ResumeRecipeStore;
  readonly host?: string;
  readonly port?: number;
  /** Reject bodies larger than this, in bytes. */
  readonly maxBodySize?: number;
  /** Exact browser origins allowed to access local log and session data. */
  readonly allowedOrigins?: readonly string[];
  /** Called after every accepted batch; used for console echo. */
  readonly onIngest?: (count: number) => void;
};

const DEFAULT_MAX_BODY_SIZE = 2 * 1024 * 1024;

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:4200',
  'http://localhost:4204',
  'http://localhost:4210',
  'http://localhost:4301',
  'http://127.0.0.1:4200',
  'http://127.0.0.1:4204',
  'http://127.0.0.1:4210',
  'http://127.0.0.1:4301',
] as const;
const NO_CORS_HEADERS = {} as const;

export function createLogHttpServer(options: LogHttpServerOptions): Server {
  const maxBodySize = options.maxBodySize ?? DEFAULT_MAX_BODY_SIZE;
  const allowedOrigins = new Set(
    (options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS).map(normalizeOrigin),
  );
  const resolvedOptions = {
    ...options,
    resumeRequests: options.resumeRequests ?? new ResumeRequestBoard(),
  };
  const allowedHosts = new Set([
    ...[...allowedOrigins].map((origin) => new URL(origin).hostname),
    ...(options.host ? [options.host] : []),
  ]);
  const server = createServer((request, response) => {
    if (!isLocalHost(request.headers.host, allowedHosts)) {
      sendJson(response, 403, { error: 'Host is not allowed.' });
      return;
    }
    void handleRequest(
      request,
      response,
      resolvedOptions,
      maxBodySize,
      allowedOrigins,
    ).catch((error: unknown) => {
      sendJson(response, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    });
  });
  const sessionsSocket = new WebSocketServer({
    noServer: true,
    // History is batched, but a single recorded event can itself be large.
    maxPayload: 100 * 1024 * 1024,
  });
  server.on('close', () => {
    for (const client of sessionsSocket.clients) client.terminate();
    sessionsSocket.close();
    options.sessionStore?.close();
    void options.thumbnails?.close();
  });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (
      url.pathname !== '/sessions/ws' ||
      !options.sessionStore ||
      !isLocalHost(request.headers.host, allowedHosts) ||
      !isAllowedOrigin(request.headers.origin, allowedOrigins)
    ) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    sessionsSocket.handleUpgrade(request, socket, head, (webSocket) => {
      sessionsSocket.emit('connection', webSocket, request);
    });
  });
  sessionsSocket.on('connection', (webSocket) => {
    handleSessionSocket(webSocket, options.sessionStore!);
  });
  return server;
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: LogHttpServerOptions & {
    readonly resumeRequests: ResumeRequestBoard;
  },
  maxBodySize: number,
  allowedOrigins: ReadonlySet<string>,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const isSessionRoute =
    url.pathname === '/sessions' || url.pathname.startsWith('/sessions/');
  const isE2eSessionRoute =
    url.pathname === '/e2e-sessions' ||
    url.pathname.startsWith('/e2e-sessions/');

  const isLogsRoute = url.pathname === '/logs';
  if (
    (isSessionRoute || isE2eSessionRoute || isLogsRoute) &&
    request.headers.origin !== undefined &&
    !isAllowedOrigin(request.headers.origin, allowedOrigins)
  ) {
    sendJson(response, 403, { error: 'Origin is not allowed.' });
    return;
  }

  if (request.method === 'OPTIONS') {
    response.writeHead(
      204,
      isSessionRoute || isE2eSessionRoute
        ? sessionCorsHeaders(request.headers.origin, allowedOrigins)
        : isLogsRoute
          ? logsCorsHeaders(request.headers.origin, allowedOrigins)
          : NO_CORS_HEADERS,
    );
    response.end();
    return;
  }

  if (request.method === 'GET' && url.pathname === '/health') {
    sendJson(response, 200, {
      status: 'ok',
      file: options.store.filePath,
      size: options.store.size(),
    });
    return;
  }

  if (request.method === 'GET' && isE2eSessionRoute) {
    handleE2eSessionRequest(
      url,
      response,
      options,
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  if (
    request.method === 'GET' &&
    url.pathname === '/sessions/behavior-coverage'
  ) {
    const apps = (options.behaviorApps ?? []).flatMap((appDir) => {
      const coverage = readBehaviorCoverage(appDir);
      return coverage ? [coverage] : [];
    });
    sendJson(
      response,
      200,
      {
        apps: behaviorCoverageWithObservations(
          apps,
          apps.length > 0 && options.sessionStore
            ? storedSessionSteps(options.sessionStore)
            : [],
        ),
      },
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  if (request.method === 'POST' && url.pathname === '/sessions/golden-set') {
    await handleGoldenSetRequest(
      request,
      response,
      options,
      maxBodySize,
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  // The last `sessions:check` of the app recorded at `origin`.
  if (request.method === 'GET' && url.pathname === '/sessions/check') {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    if (!options.sessionsCheck) {
      sendJson(
        response,
        503,
        {
          status: 'unavailable',
          message:
            'Ce serveur ne tourne pas dans un dépôt qui a sessions:check.',
        },
        headers,
      );
      return;
    }
    const last = options.sessionsCheck.report(
      url.searchParams.get('origin') ?? '',
    );
    sendJson(
      response,
      200,
      last ? { app: last.app, report: last.report } : { report: null },
      headers,
    );
    return;
  }

  // A picture of the last check: a moment of a session on the base, the head, or their difference.
  if (request.method === 'GET' && url.pathname === '/sessions/check/image') {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    const image = options.sessionsCheck?.image(
      url.searchParams.get('origin') ?? '',
      url.searchParams.get('path') ?? '',
    );
    if (!image) {
      sendJson(response, 404, { error: 'Picture not found.' }, headers);
      return;
    }
    // A new check rewrites the pictures under the same names: never cached.
    response.writeHead(200, {
      ...headers,
      'content-type': 'image/png',
      'content-length': image.byteLength,
      'cache-control': 'no-store',
    });
    response.end(image);
    return;
  }

  // A person approves the change the last check found in a session.
  if (request.method === 'POST' && url.pathname === '/sessions/check/approve') {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    if (!options.sessionsCheck) {
      sendJson(
        response,
        503,
        {
          status: 'unavailable',
          message:
            'Ce serveur ne tourne pas dans un dépôt qui a sessions:check.',
        },
        headers,
      );
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(await readBody(request, maxBodySize)) as unknown;
    } catch {
      body = undefined;
    }
    const origin = isRecord(body) ? body['origin'] : undefined;
    const sessionId = isRecord(body) ? body['sessionId'] : undefined;
    if (
      typeof origin !== 'string' ||
      typeof sessionId !== 'string' ||
      !/^[0-9a-f-]{8,36}$/i.test(sessionId)
    ) {
      sendJson(
        response,
        400,
        { error: 'Expected { origin: string, sessionId: string }.' },
        headers,
      );
      return;
    }
    const approval = await options.sessionsCheck.approve(origin, sessionId);
    sendJson(
      response,
      approval.approved ? 200 : 409,
      approval.approved
        ? {
            approved: true,
            sessionId,
            output: approval.output,
            ...(approval.report
              ? { app: approval.report.app, report: approval.report.report }
              : { report: null }),
          }
        : { approved: false, message: approval.message },
      headers,
    );
    return;
  }

  if (request.method === 'GET' && url.pathname === '/sessions') {
    options.thumbnails?.prune();
    const storedSessions =
      options.sessionStore?.list({
        ...(url.searchParams.has('testId')
          ? { testId: url.searchParams.get('testId')! }
          : {}),
        ...(url.searchParams.has('runId')
          ? { runId: url.searchParams.get('runId')! }
          : {}),
      }) ?? [];
    const recipeCounts = new Map<string, number>();
    for (const recipe of options.recipes?.list() ?? [])
      recipeCounts.set(
        recipe.sessionId,
        (recipeCounts.get(recipe.sessionId) ?? 0) + 1,
      );
    const resumeCounts = new Map<string, number>();
    for (const checkpoint of options.checkpoints?.list() ?? []) {
      if (checkpoint.expired) continue;
      resumeCounts.set(
        checkpoint.sessionId,
        (resumeCounts.get(checkpoint.sessionId) ?? 0) + 1,
      );
    }
    sendJson(
      response,
      200,
      {
        sessions: storedSessions.map((session) => ({
          ...session,
          recipeCount: recipeCounts.get(session.id) ?? 0,
          resumeCount: resumeCounts.get(session.id) ?? 0,
        })),
        retentionDays: options.sessionStore?.retentionDays ?? 30,
        storageBytes:
          (options.sessionStore?.storageBytes ?? 0) +
          (options.thumbnails?.storageBytes ?? 0) +
          (options.checkpoints?.storageBytes ?? 0) +
          (options.recipes?.storageBytes ?? 0),
      },
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  if (url.pathname.startsWith('/sessions/resume-requests')) {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    const board = options.resumeRequests;
    if (
      request.method === 'POST' &&
      url.pathname === '/sessions/resume-requests'
    ) {
      let input;
      try {
        input = parseResumeRequestInput(
          JSON.parse(await readBody(request, Math.min(maxBodySize, 16_000))),
        );
      } catch {
        input = undefined;
      }
      if (!input) {
        sendJson(response, 400, { error: 'Invalid resume request.' }, headers);
        return;
      }
      try {
        sendJson(response, 201, { request: board.add(input) }, headers);
      } catch (error) {
        sendJson(
          response,
          409,
          {
            error:
              error instanceof Error
                ? error.message
                : 'Resume request conflict.',
          },
          headers,
        );
      }
      return;
    }
    if (
      request.method === 'GET' &&
      url.pathname === '/sessions/resume-requests'
    ) {
      sendJson(response, 200, { requests: board.list() }, headers);
      return;
    }
    const requestMatch = /^\/sessions\/resume-requests\/([0-9a-f-]{36})$/i.exec(
      url.pathname,
    );
    if (request.method === 'GET' && requestMatch) {
      const saved = board.get(requestMatch[1]!);
      sendJson(
        response,
        saved ? 200 : 404,
        saved
          ? { request: saved, messages: board.messages(saved.id) }
          : { error: 'Resume request not found.' },
        headers,
      );
      return;
    }
    if (
      request.method === 'GET' &&
      url.pathname === '/sessions/resume-requests/latest'
    ) {
      const sessionId = url.searchParams.get('sessionId') ?? undefined;
      const latest = board.latest(sessionId);
      sendJson(
        response,
        200,
        {
          request: latest ?? null,
          messages: latest ? board.messages(latest.id) : [],
        },
        headers,
      );
      return;
    }
    const threadMatch =
      /^\/sessions\/resume-requests\/([0-9a-f-]{36})\/messages$/i.exec(
        url.pathname,
      );
    if (threadMatch) {
      const requestId = threadMatch[1]!;
      if (request.method === 'GET') {
        const since = Number(url.searchParams.get('since') ?? '0');
        sendJson(
          response,
          200,
          {
            messages: board.messages(
              requestId,
              Number.isFinite(since) ? since : 0,
            ),
          },
          headers,
        );
        return;
      }
      if (request.method === 'POST') {
        let input;
        try {
          input = parseResumeMessageInput(
            JSON.parse(await readBody(request, Math.min(maxBodySize, 16_000))),
          );
        } catch {
          input = undefined;
        }
        if (!input) {
          sendJson(
            response,
            400,
            { error: 'Invalid resume message.' },
            headers,
          );
          return;
        }
        const message = board.say(requestId, input);
        if (!message)
          sendJson(
            response,
            404,
            { error: 'Resume request not found.' },
            headers,
          );
        else sendJson(response, 201, { message }, headers);
        return;
      }
    }
  }

  if (
    url.pathname === '/sessions/recipes' ||
    url.pathname.startsWith('/sessions/recipes/')
  ) {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    const store = options.recipes;
    if (!store) {
      sendJson(
        response,
        404,
        { error: 'Resume recipes are unavailable.' },
        headers,
      );
      return;
    }
    if (url.pathname === '/sessions/recipes') {
      if (request.method === 'GET') {
        const before = url.searchParams.get('beforeSequence');
        const recipes = store
          .list({
            ...(url.searchParams.has('sessionId')
              ? { sessionId: url.searchParams.get('sessionId')! }
              : {}),
            ...(before !== null && /^\\d+$/.test(before)
              ? { beforeSequence: Number(before) }
              : {}),
          })
          .map((recipe) => ({
            id: recipe.id,
            sessionId: recipe.sessionId,
            ...(recipe.beforeSequence === undefined
              ? {}
              : { beforeSequence: recipe.beforeSequence }),
            origin: recipe.origin,
            name: recipe.name?.trim() || recipe.objective.goal,
            summary: recipe.summary?.trim() || recipe.objective.goal,
            objective: { goal: recipe.objective.goal },
            strategy: recipe.strategy,
            validation: recipe.validation ?? {
              status: 'draft',
              issues: [],
              updatedAt: recipe.updatedAt,
            },
            updatedAt: recipe.updatedAt,
            runs: store.listRuns(recipe.id).map((run) => ({
              id: run.id,
              startedAt: run.startedAt,
              updatedAt: run.updatedAt,
              status: run.status,
              ...(run.currentStep === undefined
                ? {}
                : { currentStep: run.currentStep }),
              supervised: run.supervised,
              ...recipeRunFailure(run),
            })),
          }));
        sendJson(response, 200, { recipes }, headers);
        return;
      }
      if (request.method === 'POST') {
        let recipe;
        try {
          recipe = parseResumeRecipeInput(
            JSON.parse(await readBody(request, maxBodySize)),
          );
        } catch {
          recipe = 'Invalid recipe payload.';
        }
        if (typeof recipe === 'string') {
          sendJson(response, 400, { error: recipe }, headers);
          return;
        }
        try {
          sendJson(response, 201, { recipe: store.save(recipe) }, headers);
        } catch (error) {
          sendJson(
            response,
            400,
            { error: error instanceof Error ? error.message : String(error) },
            headers,
          );
        }
        return;
      }
    }
    const suffix = url.pathname.slice('/sessions/recipes/'.length).split('/');
    const recipeId = suffix[0] ?? '';
    const recipe = store.get(recipeId);
    if (!recipe) {
      sendJson(response, 404, { error: 'Recipe not found.' }, headers);
      return;
    }
    if (suffix.length === 1 && request.method === 'GET') {
      sendJson(
        response,
        200,
        {
          recipe: {
            ...recipe,
            runs: store.listRuns(recipe.id).map((run) => ({
              id: run.id,
              startedAt: run.startedAt,
              updatedAt: run.updatedAt,
              status: run.status,
              ...(run.currentStep === undefined
                ? {}
                : { currentStep: run.currentStep }),
              supervised: run.supervised,
              ...recipeRunFailure(run),
            })),
          },
        },
        headers,
      );
      return;
    }
    if (suffix[1] === 'runs' && suffix.length === 2) {
      if (request.method === 'GET') {
        sendJson(response, 200, { runs: store.listRuns(recipeId) }, headers);
        return;
      }
      if (request.method === 'POST') {
        let input: unknown;
        try {
          input = JSON.parse(
            await readBody(request, Math.min(maxBodySize, 64_000)),
          );
        } catch {
          input = undefined;
        }
        const supervised = isRecord(input) ? input['supervised'] : undefined;
        const freshTab = isRecord(input) ? input['freshTab'] : undefined;
        if (
          (supervised !== undefined && typeof supervised !== 'boolean') ||
          (freshTab !== undefined && typeof freshTab !== 'boolean')
        ) {
          sendJson(
            response,
            400,
            { error: 'supervised must be a boolean.' },
            headers,
          );
          return;
        }
        const run = store.saveRun({
          recipeId,
          status: 'running',
          supervised: supervised === true,
          freshTab: freshTab === true,
          events: [],
        });
        sendJson(response, 201, { run }, headers);
        return;
      }
    }
    if (
      suffix[1] === 'runs' &&
      suffix.length === 3 &&
      request.method === 'POST'
    ) {
      const runId = suffix[2] ?? '';
      const previous = store.getRun(runId);
      if (!previous || previous.recipeId !== recipeId) {
        sendJson(response, 404, { error: 'Recipe run not found.' }, headers);
        return;
      }
      let input: unknown;
      try {
        input = JSON.parse(
          await readBody(request, Math.min(maxBodySize, 128_000)),
        );
      } catch {
        input = undefined;
      }
      if (!isRecord(input)) {
        sendJson(
          response,
          400,
          { error: 'Invalid recipe run update.' },
          headers,
        );
        return;
      }
      const statuses = [
        'running',
        'waiting-human',
        'waiting-ai',
        'completed',
        'failed',
        'cancelled',
      ];
      const status = input['status'] ?? previous.status;
      const currentStep = input['currentStep'] ?? previous.currentStep;
      const addedEvents = input['events'] ?? [];
      if (
        !statuses.includes(String(status)) ||
        (currentStep !== undefined &&
          (!Number.isInteger(currentStep) || (currentStep as number) < 0)) ||
        !Array.isArray(addedEvents) ||
        addedEvents.length > 100 ||
        !addedEvents.every(isRecipeRunEvent)
      ) {
        sendJson(
          response,
          400,
          { error: 'Invalid recipe run status, step or events.' },
          headers,
        );
        return;
      }
      const updated = store.saveRun({
        ...previous,
        status: status as ResumeRecipeRun['status'],
        ...(currentStep === undefined
          ? {}
          : { currentStep: currentStep as number }),
        events: [...previous.events, ...addedEvents].slice(-500),
      });
      sendJson(response, 200, { run: updated }, headers);
      return;
    }
    sendJson(response, 405, { error: 'Method not allowed.' }, headers);
    return;
  }

  if (
    url.pathname === '/sessions/checkpoints' ||
    url.pathname.startsWith('/sessions/checkpoints/')
  ) {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    const store = options.checkpoints;
    if (!store) {
      sendJson(
        response,
        404,
        { error: 'Resume checkpoints are unavailable.' },
        headers,
      );
      return;
    }
    if (url.pathname === '/sessions/checkpoints') {
      if (request.method === 'GET') {
        const before = url.searchParams.get('beforeSequence');
        sendJson(
          response,
          200,
          {
            checkpoints: store.list({
              ...(url.searchParams.has('sessionId')
                ? { sessionId: url.searchParams.get('sessionId')! }
                : {}),
              ...(before !== null && /^\d+$/.test(before)
                ? { beforeSequence: Number(before) }
                : {}),
            }),
          },
          headers,
        );
        return;
      }
      if (request.method === 'POST') {
        let input: ReturnType<typeof parseResumeCheckpointInput>;
        try {
          input = parseResumeCheckpointInput(
            JSON.parse(await readBody(request, maxBodySize)),
          );
        } catch {
          input = 'Invalid checkpoint payload.';
        }
        if (typeof input === 'string') {
          sendJson(response, 400, { error: input }, headers);
          return;
        }
        sendJson(
          response,
          201,
          { checkpoint: summarizeCheckpoint(store.save(input), new Date()) },
          headers,
        );
        return;
      }
    }
    const id = url.pathname.slice('/sessions/checkpoints/'.length);
    if (request.method === 'GET') {
      const checkpoint = store.get(id);
      if (!checkpoint)
        sendJson(response, 404, { error: 'Checkpoint not found.' }, headers);
      else sendJson(response, 200, { checkpoint }, headers);
      return;
    }
    if (request.method === 'DELETE') {
      sendJson(response, 200, { deleted: store.delete(id) }, headers);
      return;
    }
  }

  if (request.method === 'POST' && url.pathname === '/sessions/prune') {
    if (!options.sessionStore) {
      sendJson(response, 404, { error: 'Session archive is unavailable.' });
      return;
    }
    const deleted = options.sessionStore.pruneExpired();
    options.thumbnails?.prune();
    sendJson(
      response,
      200,
      { deleted, retentionDays: options.sessionStore.retentionDays },
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  if (request.method === 'POST' && url.pathname === '/sessions/delete-many') {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    if (!options.sessionStore) {
      sendJson(
        response,
        404,
        { error: 'Session archive is unavailable.' },
        headers,
      );
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(
        await readBody(request, Math.min(maxBodySize, 64_000)),
      );
    } catch {
      sendJson(
        response,
        400,
        { error: 'Invalid session deletion payload.' },
        headers,
      );
      return;
    }
    const ids = isRecord(payload) ? payload['ids'] : undefined;
    if (
      !Array.isArray(ids) ||
      ids.length > 100 ||
      !ids.every(
        (id) =>
          typeof id === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            id,
          ),
      )
    ) {
      sendJson(
        response,
        400,
        { error: 'Invalid session deletion payload.' },
        headers,
      );
      return;
    }
    const deleted = options.sessionStore.deleteMany(ids);
    options.thumbnails?.prune();
    sendJson(response, 200, { deleted }, headers);
    return;
  }

  // Some tabs of a session, copied into a session of their own.
  if (request.method === 'POST' && url.pathname === '/sessions/extract') {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    if (!options.sessionStore) {
      sendJson(
        response,
        404,
        { error: 'Session archive is unavailable.' },
        headers,
      );
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(
        await readBody(request, Math.min(maxBodySize, 64_000)),
      );
    } catch {
      sendJson(
        response,
        400,
        { error: 'Invalid session extraction payload.' },
        headers,
      );
      return;
    }
    const sessionId = isRecord(payload) ? payload['sessionId'] : undefined;
    const participantIds = isRecord(payload)
      ? payload['participantIds']
      : undefined;
    if (
      typeof sessionId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        sessionId,
      ) ||
      !Array.isArray(participantIds) ||
      participantIds.length === 0 ||
      participantIds.length > 50 ||
      !participantIds.every(
        (participantId) =>
          typeof participantId === 'string' &&
          participantId.length > 0 &&
          participantId.length <= 200,
      )
    ) {
      sendJson(
        response,
        400,
        { error: 'Invalid session extraction payload.' },
        headers,
      );
      return;
    }
    const id = options.sessionStore.extract(
      sessionId,
      participantIds as string[],
    );
    if (id === undefined) {
      sendJson(response, 404, { error: 'Unknown session or tab.' }, headers);
      return;
    }
    sendJson(response, 201, { id }, headers);
    return;
  }

  // The suite: several sessions replayed one after the other, as after a change.
  if (url.pathname === '/sessions/suite-replay' && request.method === 'POST') {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    if (!options.suiteReplay) {
      sendJson(
        response,
        503,
        {
          status: 'unavailable',
          message: 'Rejeu de suite désactivé sur ce serveur.',
        },
        headers,
      );
      return;
    }
    let ids: unknown;
    try {
      const body = JSON.parse(await readBody(request, maxBodySize)) as unknown;
      ids = isRecord(body) ? body['sessionIds'] : undefined;
    } catch {
      ids = undefined;
    }
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > 100 ||
      !ids.every((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
    ) {
      sendJson(
        response,
        400,
        { error: 'Expected { sessionIds: string[] } (1-100 session ids).' },
        headers,
      );
      return;
    }
    const results: unknown[] = [];
    for (const id of ids as string[]) {
      results.push(
        options.sessionStore?.get(id)
          ? await options.suiteReplay(id)
          : {
              sessionId: id,
              status: 'not-found',
              replayIndex: 0,
              total: 0,
              message: 'Session absente de l’archive.',
              unprovenInteractions: [],
              notes: [],
              durationMs: 0,
            },
      );
    }
    sendJson(
      response,
      200,
      suiteRunSummary(results as readonly SuiteReplayResult[]),
      headers,
    );
    return;
  }

  const suiteReplayMatch = /^\/sessions\/([0-9a-f-]{36})\/suite-replay$/i.exec(
    url.pathname,
  );
  if (suiteReplayMatch && request.method === 'POST') {
    const id = suiteReplayMatch[1]!;
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    if (!options.suiteReplay) {
      sendJson(
        response,
        503,
        {
          sessionId: id,
          status: 'unavailable',
          message: 'Rejeu de suite désactivé sur ce serveur.',
        },
        headers,
      );
      return;
    }
    if (!options.sessionStore?.get(id)) {
      sendJson(response, 404, { error: 'Session not found.' }, headers);
      return;
    }
    // Answers once the replay ends: a session takes seconds, the caller waits.
    const result = await options.suiteReplay(id);
    sendJson(
      response,
      result.status === 'unavailable' ? 503 : 200,
      result,
      headers,
    );
    return;
  }

  const thumbnailsMatch = /^\/sessions\/([0-9a-f-]{36})\/thumbnails$/i.exec(
    url.pathname,
  );
  if (thumbnailsMatch) {
    const id = thumbnailsMatch[1]!;
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    const service = options.thumbnails;
    if (request.method === 'GET') {
      sendJson(
        response,
        200,
        service?.get(id) ?? noThumbnails(id, service?.available ?? false),
        headers,
      );
      return;
    }
    if (request.method === 'POST') {
      const manifest = service?.start(id, {
        force: url.searchParams.get('force') === '1',
      });
      if (!manifest && service) {
        sendJson(response, 404, { error: 'Session not found.' }, headers);
        return;
      }
      sendJson(response, 202, manifest ?? noThumbnails(id, false), headers);
      return;
    }
    if (request.method === 'DELETE') {
      service?.remove(id);
      sendJson(response, 200, { deleted: true }, headers);
      return;
    }
  }

  const thumbnailImageMatch =
    /^\/sessions\/([0-9a-f-]{36})\/thumbnails\/(\d{3,5}\.webp)$/i.exec(
      url.pathname,
    );
  if (request.method === 'GET' && thumbnailImageMatch) {
    const image = options.thumbnails?.image(
      thumbnailImageMatch[1]!,
      thumbnailImageMatch[2]!,
    );
    if (!image) {
      sendJson(response, 404, { error: 'Thumbnail not found.' });
      return;
    }
    response.writeHead(200, {
      'content-type': 'image/webp',
      'content-length': image.byteLength,
      // Pictures are asked for with the manifest's key (`?k=`): under one key
      // a file never changes, and a new run has a new key.
      'cache-control': 'private, max-age=31536000, immutable',
    });
    response.end(image);
    return;
  }

  const sessionMatch = /^\/sessions\/([0-9a-f-]{36})$/i.exec(url.pathname);
  if (request.method === 'GET' && sessionMatch) {
    const session = options.sessionStore?.get(sessionMatch[1]!);
    if (!session) {
      sendJson(response, 404, { error: 'Session not found.' });
      return;
    }
    sendJson(
      response,
      200,
      session,
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  // A copy kept elsewhere (an app's suite) put back under its own id.
  if (request.method === 'PUT' && sessionMatch) {
    const headers = sessionCorsHeaders(request.headers.origin, allowedOrigins);
    if (!options.sessionStore) {
      sendJson(
        response,
        404,
        { error: 'Session archive is unavailable.' },
        headers,
      );
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(
        await readBody(request, Math.max(maxBodySize, 128 * 1024 * 1024)),
      );
    } catch {
      sendJson(response, 400, { error: 'Invalid session copy.' }, headers);
      return;
    }
    const outcome =
      isRecord(payload) &&
      typeof payload['createdAt'] === 'string' &&
      isPortableSession(payload['session'])
        ? options.sessionStore.restore(sessionMatch[1]!, {
            createdAt: payload['createdAt'],
            session: payload['session'],
          })
        : undefined;
    if (outcome === undefined) {
      sendJson(response, 400, { error: 'Invalid session copy.' }, headers);
      return;
    }
    sendJson(
      response,
      outcome === 'restored' ? 201 : 200,
      { id: sessionMatch[1], outcome },
      headers,
    );
    return;
  }

  const finishSessionMatch = /^\/sessions\/([0-9a-f-]{36})\/finish$/i.exec(
    url.pathname,
  );
  if (request.method === 'POST' && finishSessionMatch) {
    if (!options.sessionStore) {
      sendJson(response, 404, { error: 'Session archive is unavailable.' });
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(
        await readBody(request, Math.min(maxBodySize, 256_000)),
      );
    } catch {
      sendJson(response, 400, { error: 'Invalid session finish payload.' });
      return;
    }
    if (
      !isRecord(payload) ||
      typeof payload['participantId'] !== 'string' ||
      payload['participantId'].length === 0 ||
      payload['participantId'].length > 200
    ) {
      sendJson(response, 400, { error: 'Invalid session finish payload.' });
      return;
    }
    const id = finishSessionMatch[1]!;
    if (!options.sessionStore.hasParticipant(id, payload['participantId'])) {
      sendJson(response, 404, { error: 'Session participant not found.' });
      return;
    }
    options.sessionStore.appendBatch(
      id,
      [],
      Array.isArray(payload['clips']) ? payload['clips'] : [],
      payload['truncated'] === true,
      payload['participantId'],
    );
    const status = options.sessionStore.finishParticipant(
      id,
      payload['participantId'],
      'completed',
    );
    if (status === undefined) {
      sendJson(response, 404, { error: 'Session participant not found.' });
      return;
    }
    sendJson(
      response,
      202,
      { accepted: true },
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  const deleteSessionMatch = /^\/sessions\/([0-9a-f-]{36})$/i.exec(
    url.pathname,
  );
  if (request.method === 'DELETE' && deleteSessionMatch) {
    const deleted = options.sessionStore?.delete(deleteSessionMatch[1]!);
    if (deleted) options.thumbnails?.remove(deleteSessionMatch[1]!);
    sendJson(
      response,
      deleted ? 200 : 404,
      deleted ? { deleted: true } : { error: 'Session not found.' },
      sessionCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  if (request.method === 'DELETE' && url.pathname === '/logs') {
    options.store.clear();
    sendJson(
      response,
      200,
      { cleared: true },
      logsCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  if (request.method === 'POST' && url.pathname === '/logs') {
    let body: string;
    try {
      body = await readBody(request, maxBodySize);
    } catch (error) {
      sendJson(response, 413, {
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      sendJson(response, 400, { error: 'Invalid JSON body' });
      return;
    }

    const entries = parseBatch(payload);
    options.store.append(entries);
    options.onIngest?.(entries.length);
    sendJson(
      response,
      202,
      { accepted: entries.length },
      logsCorsHeaders(request.headers.origin, allowedOrigins),
    );
    return;
  }

  sendJson(response, 404, { error: 'Not found' });
}

function handleSessionSocket(
  socket: WebSocket,
  store: DebugSessionStore,
): void {
  let activeSessionId: string | undefined;
  let activeParticipantId: string | undefined;
  // The session ended without this tab, which nobody was using: it starts a
  // new one at its next input. What it sends meanwhile is not kept.
  const stopListening = store.onEnded((id) => {
    if (id !== activeSessionId) return;
    activeSessionId = undefined;
    activeParticipantId = undefined;
    if (socket.readyState === socket.OPEN)
      socket.send(JSON.stringify({ type: 'session:ended', id }));
  });
  socket.on('message', (rawMessage) => {
    try {
      const message: unknown = JSON.parse(rawMessage.toString());
      if (!isRecord(message) || typeof message['type'] !== 'string') return;
      if (message['type'] === 'session:sync') {
        const id = message['id'];
        const session = message['session'];
        const createdAt = message['createdAt'];
        const participantId =
          typeof message['participantId'] === 'string'
            ? message['participantId']
            : 'default';
        const participant = isRecord(message['participant'])
          ? message['participant']
          : {};
        if (
          typeof id !== 'string' ||
          typeof createdAt !== 'string' ||
          !isPortableSession(session)
        ) {
          sendSocketError(socket, 'Invalid session sync message.');
          return;
        }
        const test = isDebugSessionTestMetadata(message['test'])
          ? message['test']
          : undefined;
        activeSessionId = store.begin(
          id,
          test ? { ...session, test } : session,
          createdAt,
          participantId,
          {
            ...(typeof participant['title'] === 'string'
              ? { title: participant['title'] }
              : {}),
            ...(typeof participant['state'] === 'string' &&
            ['visible', 'hidden', 'blurred'].includes(participant['state'])
              ? {
                  state: participant['state'] as
                    | 'visible'
                    | 'hidden'
                    | 'blurred',
                }
              : {}),
            ...(isEnvironmentProfile(participant['environment'])
              ? { environment: participant['environment'] }
              : {}),
          },
        );
        activeParticipantId = participantId;
        socket.send(
          JSON.stringify({
            type: 'session:ready',
            id: activeSessionId,
            participantId,
          }),
        );
        return;
      }
      if (message['type'] === 'session:event') {
        const id = message['id'];
        if (typeof id !== 'string' || id !== activeSessionId) return;
        store.append(
          id,
          isRecord(message['event']) ? message['event'] : {},
          Array.isArray(message['clips']) ? message['clips'] : [],
          message['truncated'] === true,
          activeParticipantId,
        );
        socket.send(
          JSON.stringify({
            type: 'session:event-saved',
            id,
            sequence: isRecord(message['event'])
              ? message['event']['sequence']
              : undefined,
          }),
        );
        return;
      }
      if (message['type'] === 'session:resume-metadata') {
        const id = message['id'];
        const resume = message['resume'];
        if (
          typeof id !== 'string' ||
          id !== activeSessionId ||
          !isResumeSessionMetadata(resume)
        )
          return;
        if (store.updateResumeMetadata(id, resume))
          socket.send(
            JSON.stringify({ type: 'session:resume-metadata-saved', id }),
          );
        return;
      }
      if (message['type'] === 'session:events') {
        const id = message['id'];
        if (typeof id !== 'string' || id !== activeSessionId) return;
        const events = Array.isArray(message['events'])
          ? message['events'].filter(isRecord)
          : [];
        store.appendBatch(
          id,
          events,
          Array.isArray(message['clips']) ? message['clips'] : [],
          message['truncated'] === true,
          activeParticipantId,
        );
        socket.send(JSON.stringify({ type: 'session:events-saved', id }));
        return;
      }
      if (message['type'] === 'session:participant-state') {
        if (!activeSessionId || !activeParticipantId) return;
        const state = message['state'];
        if (state === 'visible' || state === 'hidden' || state === 'blurred')
          store.updateParticipantState(
            activeSessionId,
            activeParticipantId,
            state,
          );
        return;
      }
      if (message['type'] === 'session:finish') {
        const id = message['id'];
        if (
          typeof id !== 'string' ||
          id !== activeSessionId ||
          !activeParticipantId
        )
          return;
        const status = store.finishParticipant(
          id,
          activeParticipantId,
          'completed',
        );
        socket.send(JSON.stringify({ type: 'session:saved', id, status }));
        activeSessionId = undefined;
        activeParticipantId = undefined;
        socket.close(1000, 'session saved');
      }
    } catch (error) {
      sendSocketError(
        socket,
        error instanceof Error ? error.message : 'Invalid session message.',
      );
    }
  });
  socket.on('close', () => {
    stopListening();
    if (activeSessionId && activeParticipantId)
      store.finishParticipant(
        activeSessionId,
        activeParticipantId,
        'interrupted',
      );
  });
  socket.on('error', () => {
    if (activeSessionId && activeParticipantId)
      store.finishParticipant(
        activeSessionId,
        activeParticipantId,
        'interrupted',
      );
  });
}

function isPortableSession(value: unknown): value is PortableDebugSession {
  return (
    isRecord(value) &&
    value['format'] === 'craft-debug-session' &&
    (value['version'] === PORTABLE_DEBUG_SESSION_VERSION ||
      value['version'] === PREVIOUS_PORTABLE_DEBUG_SESSION_VERSION ||
      value['version'] === LEGACY_PORTABLE_DEBUG_SESSION_VERSION) &&
    (value['referenceCaptureVersion'] === undefined ||
      value['referenceCaptureVersion'] === 1) &&
    (value['transportEventVersion'] === undefined ||
      value['transportEventVersion'] === 1) &&
    (value['replayVersion'] === undefined ||
      (Number.isSafeInteger(value['replayVersion']) &&
        (value['replayVersion'] as number) >= 1)) &&
    typeof value['startUrl'] === 'string' &&
    Array.isArray(value['events']) &&
    Array.isArray(value['clips']) &&
    (value['test'] === undefined ||
      isDebugSessionTestMetadata(value['test'])) &&
    typeof value['truncated'] === 'boolean'
  );
}

function isEnvironmentProfile(
  value: unknown,
): value is StoredEnvironmentProfile {
  return (
    isRecord(value) &&
    (value['userAgent'] === undefined ||
      (typeof value['userAgent'] === 'string' &&
        value['userAgent'].length <= 2_000)) &&
    (value['engine'] === undefined ||
      ['chromium', 'gecko', 'webkit', 'unknown'].includes(
        String(value['engine']),
      ))
  );
}

function normalizeOrigin(origin: string): string {
  try {
    return new URL(origin).origin;
  } catch {
    throw new Error(`Invalid allowed origin: ${origin}`);
  }
}

/**
 * A page can point its own domain at 127.0.0.1 (DNS rebinding) and then read
 * this server as its own origin, without any `Origin` header. It cannot choose
 * the `Host` it sends: an IP address or `localhost` is not a rebound domain.
 */
function isLocalHost(
  host: string | undefined,
  allowedHosts: ReadonlySet<string>,
): boolean {
  if (!host) return false;
  try {
    const { hostname } = new URL(`http://${host}`);
    return (
      allowedHosts.has(hostname) ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.startsWith('[') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(hostname)
    );
  } catch {
    return false;
  }
}

function isAllowedOrigin(
  origin: string | undefined,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  if (!origin) return false;
  try {
    return allowedOrigins.has(new URL(origin).origin);
  } catch {
    return false;
  }
}

function sessionCorsHeaders(
  origin: string | undefined,
  allowedOrigins: ReadonlySet<string>,
): Record<string, string> {
  return {
    ...(origin && isAllowedOrigin(origin, allowedOrigins)
      ? { 'access-control-allow-origin': origin }
      : {}),
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type',
    vary: 'Origin',
  };
}

function logsCorsHeaders(
  origin: string | undefined,
  allowedOrigins: ReadonlySet<string>,
): Record<string, string> {
  return {
    ...(origin && isAllowedOrigin(origin, allowedOrigins)
      ? { 'access-control-allow-origin': origin }
      : {}),
    'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

/** The answer for a recording whose pictures were never asked for. */
function noThumbnails(
  sessionId: string,
  available: boolean,
): Omit<ThumbnailManifest, 'status' | 'updatedAt'> & {
  readonly status: ThumbnailManifest['status'] | 'none';
} {
  return {
    sessionId,
    key: '',
    status: available ? 'none' : 'unavailable',
    total: 0,
    done: 0,
    entries: [],
    ...(available
      ? {}
      : {
          error:
            'Aperçus indisponibles : aucun navigateur pilotable n’est configuré sur le serveur.',
        }),
  };
}

function sendSocketError(socket: WebSocket, message: string): void {
  if (socket.readyState === socket.OPEN)
    socket.send(JSON.stringify({ type: 'session:error', message }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecipeRunEvent(
  value: unknown,
): value is ResumeRecipeRun['events'][number] {
  return (
    isRecord(value) &&
    typeof value['at'] === 'string' &&
    typeof value['kind'] === 'string' &&
    value['kind'].length > 0 &&
    value['kind'].length <= 80 &&
    (value['step'] === undefined ||
      (Number.isInteger(value['step']) && (value['step'] as number) >= 0)) &&
    (value['detail'] === undefined ||
      (typeof value['detail'] === 'string' && value['detail'].length <= 2_000))
  );
}

function recipeRunFailure(
  run: ResumeRecipeRun,
):
  | Readonly<{ failure: Readonly<{ step?: number; detail: string }> }>
  | Record<never, never> {
  const event = [...run.events]
    .reverse()
    .find((item) => item.kind === 'failed');
  if (!event?.detail) return {};
  return {
    failure: {
      ...(event.step === undefined ? {} : { step: event.step }),
      detail: event.detail,
    },
  };
}

function selectedE2eRoot(
  url: URL,
  roots: readonly string[],
): { index: number; path: string } | undefined {
  const rawIndex =
    url.searchParams.get('root') ?? (roots.length === 1 ? '0' : undefined);
  if (rawIndex === undefined || !/^\d+$/.test(rawIndex)) return undefined;
  const index = Number(rawIndex);
  const path = roots[index];
  return path ? { index, path: resolve(path) } : undefined;
}

function listE2eHistories(
  root: string,
): Array<Pick<SessionHistory, 'id' | 'project' | 'keep' | 'runs'>> {
  if (!existsSync(root)) return [];
  const histories: Array<
    Pick<SessionHistory, 'id' | 'project' | 'keep' | 'runs'>
  > = [];
  for (const testEntry of readdirSync(root, { withFileTypes: true })) {
    if (!testEntry.isDirectory() || !validE2eTestId(testEntry.name)) continue;
    for (const projectEntry of readdirSync(join(root, testEntry.name), {
      withFileTypes: true,
    })) {
      if (!projectEntry.isDirectory() || !validE2eProject(projectEntry.name))
        continue;
      const history = readE2eHistory(root, testEntry.name, projectEntry.name);
      if (history)
        histories.push({
          id: history.id,
          project: history.project,
          keep: history.keep,
          runs: history.runs,
        });
    }
  }
  return histories;
}

function validE2eTestId(value: string): boolean {
  return (
    /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(value) &&
    value.length <= 80
  );
}

/** One rule for every endpoint: a Playwright project name that is a safe directory name. */
function validE2eProject(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value);
}

/** The history of one test and project, or undefined when its files are not trusted. */
function readE2eHistory(
  root: string,
  testId: string,
  project: string,
): SessionHistory | undefined {
  const directory = resolve(root, testId, project);
  if (
    !directory.startsWith(`${resolve(root)}/`) ||
    !isPlainDirectory(directory)
  )
    return undefined;
  const path = join(directory, 'history.json');
  if (!isPlainFile(path)) return undefined;
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return isSessionHistory(value) &&
      value.id === testId &&
      value.project === project
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

function readE2eRunSession(
  root: string,
  history: SessionHistory,
  file: string,
): Buffer | undefined {
  if (!history.runs.some((run) => run.file === file)) return undefined;
  const directory = resolve(root, history.id, history.project);
  const path = resolve(directory, file);
  return path.startsWith(`${directory}/`) && isPlainFile(path)
    ? readFileSync(path)
    : undefined;
}

function isPlainDirectory(path: string): boolean {
  return (
    existsSync(path) &&
    !lstatSync(path).isSymbolicLink() &&
    lstatSync(path).isDirectory()
  );
}
function isPlainFile(path: string): boolean {
  return (
    existsSync(path) &&
    !lstatSync(path).isSymbolicLink() &&
    lstatSync(path).isFile()
  );
}

function handleE2eSessionRequest(
  url: URL,
  response: ServerResponse,
  options: LogHttpServerOptions,
  cors: Readonly<Record<string, string>>,
): void {
  const roots = options.e2eSessionRoots ?? [];
  const rootParam = url.searchParams.get('root');
  const candidates =
    rootParam === null
      ? roots.map((path, index) => ({ index, path: resolve(path) }))
      : [selectedE2eRoot(url, roots)].filter(
          (value): value is { index: number; path: string } =>
            value !== undefined,
        );

  if (url.pathname === '/e2e-sessions') {
    if (candidates.length === 0) {
      sendJson(
        response,
        404,
        { error: 'E2E session history root is unavailable.' },
        cors,
      );
      return;
    }
    const sessions = candidates.flatMap((root) =>
      listE2eHistories(root.path).map((history) => ({
        root: root.index,
        ...history,
      })),
    );
    sendJson(
      response,
      200,
      {
        roots: candidates.map((root) => ({
          index: root.index,
          name: basename(root.path),
        })),
        sessions,
      },
      cors,
    );
    return;
  }

  if (url.pathname === '/e2e-sessions/compare') {
    const testId = url.searchParams.get('test') ?? '';
    const project = url.searchParams.get('project') ?? '';
    const sessionId = url.searchParams.get('run') ?? '';
    if (
      !validE2eTestId(testId) ||
      !validE2eProject(project) ||
      !/^[0-9a-f-]{36}$/i.test(sessionId)
    ) {
      sendJson(
        response,
        400,
        { error: 'Invalid E2E comparison request.' },
        cors,
      );
      return;
    }
    const selected = candidates.flatMap((root) => {
      const history = readE2eHistory(root.path, testId, project);
      return history ? [{ root, history }] : [];
    })[0];
    if (!selected || !options.sessionStore) {
      sendJson(
        response,
        404,
        { error: 'E2E comparison history not found.' },
        cors,
      );
      return;
    }
    const observed = options.sessionStore.get(sessionId);
    if (!observed) {
      sendJson(
        response,
        404,
        { error: 'Observed E2E session not found.' },
        cors,
      );
      return;
    }
    const baselines = selected.history.runs.flatMap((run) => {
      const compressed = readE2eRunSession(
        selected.root.path,
        selected.history,
        run.file,
      );
      if (!compressed) return [];
      const source = `/e2e-sessions/${encodeURIComponent(testId)}/${encodeURIComponent(project)}/${encodeURIComponent(run.file)}?root=${selected.root.index}&decompress=1`;
      return [
        {
          source,
          file: run.file,
          markers: run.markers ?? [],
          session: JSON.parse(
            gunzipSync(compressed).toString('utf8'),
          ) as unknown,
        },
      ];
    });
    // The same module as the fixture and the MCP: every reader shows the same findings.
    const comparison = compareSessionTraces(
      normalizeSessionTrace(asPortableSession(observed)),
      baselines.map((baseline) =>
        normalizeSessionTrace(asPortableSession(baseline.session), {
          markers: baseline.markers,
        }),
      ),
    );
    sendJson(
      response,
      200,
      {
        testId,
        project,
        sessionId,
        observed,
        observedSource: `/sessions/${encodeURIComponent(sessionId)}`,
        baselines: baselines.map(({ source, session }) => ({
          source,
          session,
        })),
        comparison,
      },
      cors,
    );
    return;
  }

  const fileMatch = /^\/e2e-sessions\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(
    url.pathname,
  );
  const [testId, project, file] = fileMatch?.slice(1).map(safeDecode) ?? [];
  const root = selectedE2eRoot(url, roots);
  const history =
    root &&
    testId &&
    project &&
    validE2eTestId(testId) &&
    validE2eProject(project)
      ? readE2eHistory(root.path, testId, project)
      : undefined;
  const compressed =
    root && history && file && SESSION_HISTORY_FILE.test(file)
      ? readE2eRunSession(root.path, history, file)
      : undefined;
  if (!compressed) {
    sendJson(
      response,
      404,
      { error: 'E2E session history file not found.' },
      cors,
    );
    return;
  }
  const decompress = url.searchParams.get('decompress') === '1';
  response.writeHead(200, {
    ...cors,
    'content-type': decompress ? 'application/json' : 'application/gzip',
    'cache-control': 'no-store',
  });
  response.end(decompress ? gunzipSync(compressed) : compressed);
}

function safeDecode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

/**
 * Each stored session's normalised steps, computed once per version of the
 * session: a recording only grows while it runs, then stays as it is.
 */
const sessionTraceCache = new Map<
  string,
  {
    updatedAt: string;
    trace: Pick<SessionTrace, 'steps' | 'hash'>;
    launchedByTooling: boolean;
  }
>();

function storedSessionTraces(
  store: DebugSessionStore,
): {
  summary: ReturnType<DebugSessionStore['list']>[number];
  trace: Pick<SessionTrace, 'steps' | 'hash'>;
  launchedByTooling: boolean;
}[] {
  const summaries = store.list();
  const present = new Set(summaries.map((summary) => summary.id));
  for (const id of sessionTraceCache.keys())
    if (!present.has(id)) sessionTraceCache.delete(id);
  return summaries.flatMap((summary) => {
    let cached = sessionTraceCache.get(summary.id);
    if (cached?.updatedAt !== summary.updatedAt) {
      const session = store.get(summary.id);
      if (!session) return [];
      // A session covers what its replay goes through: an unfinished end (a
      // tab closed mid-request, a page loaded again) proves nothing.
      const { steps, hash } = normalizeSessionTrace(
        replayablePart({
          ...asPortableSession(session),
          // A reloaded page is replayed in a tab of its own when there are participants.
          participants:
            isRecord(session) && Array.isArray(session['participants'])
              ? session['participants']
              : [],
        }).session,
      );
      cached = {
        updatedAt: summary.updatedAt,
        trace: { steps, hash },
        launchedByTooling: openedByTooling(bootAddresses(session)),
      };
      sessionTraceCache.set(summary.id, cached);
    }
    return [
      {
        summary,
        trace: cached.trace,
        launchedByTooling: cached.launchedByTooling,
      },
    ];
  });
}

function storedSessionSteps(store: DebugSessionStore): SessionSteps[] {
  return storedSessionTraces(store).map(({ summary, trace }) => ({
    id: summary.id,
    createdAt: summary.createdAt,
    steps: trace.steps,
  }));
}

/**
 * Proposes an app's golden set from the archive. Read-only: the caller keeps
 * the manifest (in the app's `.craft/golden-set.json`) and sends it back as
 * `previous`, so the set does not churn and lost paths stay listed.
 */
async function handleGoldenSetRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: LogHttpServerOptions,
  maxBodySize: number,
  headers: Readonly<Record<string, string>>,
): Promise<void> {
  if (!options.sessionStore) {
    sendJson(
      response,
      404,
      { error: 'Session archive is unavailable.' },
      headers,
    );
    return;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(await readBody(request, maxBodySize));
  } catch {
    sendJson(response, 400, { error: 'Invalid golden-set payload.' }, headers);
    return;
  }
  const origin = isRecord(payload) ? payload['origin'] : undefined;
  const app =
    isRecord(payload) && typeof payload['app'] === 'string'
      ? payload['app']
      : origin;
  const maxSessions = isRecord(payload) ? payload['maxSessions'] : undefined;
  const previous = isRecord(payload) ? payload['previous'] : undefined;
  const priorityUnits = isRecord(payload)
    ? payload['priorityUnits']
    : undefined;
  if (
    typeof origin !== 'string' ||
    typeof app !== 'string' ||
    (maxSessions !== undefined &&
      (typeof maxSessions !== 'number' ||
        !Number.isInteger(maxSessions) ||
        maxSessions < 1 ||
        maxSessions > 500)) ||
    (previous !== undefined && !isGoldenSetManifest(previous)) ||
    (priorityUnits !== undefined &&
      (!Array.isArray(priorityUnits) ||
        !priorityUnits.every((unit) => typeof unit === 'string')))
  ) {
    sendJson(
      response,
      400,
      {
        error:
          'Expected { origin, app?, maxSessions? (1-500), previous? (golden-set manifest), priorityUnits? (string[]) }.',
      },
      headers,
    );
    return;
  }
  const { candidates, skipped } = goldenSetCandidates(
    storedSessionTraces(options.sessionStore).map((stored) => {
      const thumbnails = options.thumbnails?.get(stored.summary.id);
      return thumbnails ? { ...stored, thumbnails } : stored;
    }),
    origin,
  );
  const selection = selectGoldenSet(candidates, {
    app,
    ...(maxSessions === undefined ? {} : { maxSessions }),
    ...(previous === undefined ? {} : { previous }),
    ...(priorityUnits === undefined
      ? {}
      : { priorityUnits: priorityUnits as string[] }),
  });
  sendJson(
    response,
    200,
    { ...selection, candidates: candidates.length, skipped },
    headers,
  );
}

function asPortableSession(value: unknown): PortableSessionForTrace {
  const events =
    isRecord(value) && Array.isArray(value['events'])
      ? value['events'].filter(isRecord)
      : [];
  return { events };
}

function readBody(
  request: IncomingMessage,
  maxBodySize: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    let overflowed = false;

    request.on('data', (chunk: Buffer) => {
      if (overflowed) return;

      size += chunk.length;
      if (size > maxBodySize) {
        overflowed = true;
        chunks.length = 0;
        // Keep draining instead of destroying the socket, otherwise the client
        // sees a connection reset instead of the 413.
        request.resume();
        reject(new Error(`Body exceeds ${maxBodySize} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = NO_CORS_HEADERS,
): void {
  if (response.writableEnded) return;
  response.writeHead(status, {
    ...headers,
    'content-type': 'application/json',
  });
  response.end(JSON.stringify(body));
}

/**
 * A suite run: passed when every session replayed to the end with its clicks
 * proven (a replay that went through on invoked methods proved nothing).
 */
function suiteRunSummary(results: readonly SuiteReplayResult[]) {
  const counts: Record<string, number> = {};
  for (const result of results)
    counts[result.status] = (counts[result.status] ?? 0) + 1;
  return {
    passed: results.every(
      (result) =>
        result.status === 'completed' &&
        result.unprovenInteractions.length === 0,
    ),
    counts,
    results,
  };
}

/** The addresses the app booted at: its components record the route they were created on. */
function bootAddresses(session: unknown): string[] {
  const events =
    isRecord(session) && Array.isArray(session['events'])
      ? session['events']
      : [];
  return events.flatMap((event) => {
    if (!isRecord(event) || event['kind'] !== 'component-lifecycle') return [];
    const payload = isRecord(event['payload']) ? event['payload'] : {};
    return typeof payload['routeUrl'] === 'string' ? [payload['routeUrl']] : [];
  });
}
