import { provideAppStart } from '@craft-ts/core';
import {
  defaultSendContextRedactor,
  type SendContextReplayExport,
} from './send-context-session';
import {
  ɵisCraftExceptionMarker,
  ɵinjectCraftMethodReplayRegistry,
  ɵinjectCraftPrimitiveRegistry,
  ɵinjectCraftRouterRuntime,
  ɵinjectPersistedStorageSnapshotRegistry,
  ɵregisterCraftMcpBridgeMethod,
} from '@craft-ts/core/internal';
import type { Provider } from './host-runtime';
import {
  buildDebugAppSnapshot,
  type DebugAppSnapshot,
} from './debug-session-app-snapshot';
import { validateDebugSessionExport } from './debug-session-replay';
import {
  captureLiveSnapshot,
  cleanUpCheckpoint,
  CRAFT_RESUME_CHECKPOINT_QUERY_PARAM,
  fetchCheckpoint,
  readLastCheckpointValidity,
  reopenCheckpointFromUrl,
  showResumeNotice,
  validateCheckpoint,
} from './guided-resume-checkpoints';
import { handOff, parseHandoffRequest } from './guided-resume-handoff';
import {
  isGuidedResumeNetworkMocked,
  setGuidedResumeNetwork,
} from './guided-resume-network';
import {
  CRAFT_RESUME_RECIPE_QUERY_PARAM,
  configureResumeRecipeNetwork,
  repairResumeRecipeRun,
  runResumeRecipe,
  ɵclaimResumeRecipeLaunch,
} from './guided-resume-recipes';
import { ɵreviveReplayArgument } from './debug-session-replay-bridge';
import {
  restoreDebugAppSnapshot,
  type DebugSnapshotRestoreOptions,
} from './debug-session-snapshot-launch';

/**
 * Guided resume: an AI, through the function registry MCP, brings this tab to
 * the state a recorded session had at one point. The tab reads the archive
 * from the local log server itself, so nothing but ids crosses the bridge.
 *
 * Methods added to the bridge: `app/launch`, `app/diff`, `app/replay`,
 * `app/writes`, `app/handoff`, and `app/checkpoint/*` for resume points. Once a launch has happened the tab is in guided mode for the
 * rest of its session: writes to another origin are held, the others journaled.
 */
export type CraftGuidedResumeOptions = Readonly<{
  /** The log server that holds the archives; the local one by default. */
  logServerUrl?: string;
}>;

export const CRAFT_GUIDED_RESUME_QUERY_PARAM = 'craft-resume';
/** Identifies the dedicated app tab created by the replay dashboard. */
export const CRAFT_GUIDED_RESUME_REQUEST_QUERY_PARAM = 'craft-resume-request';
const BEFORE_PARAM = 'craft-resume-before';
const PARTICIPANT_PARAM = 'craft-resume-participant';
const MODE_KEY = 'craft-ts.guided-resume.mode';
const JOURNAL_KEY = 'craft-ts.guided-resume.writes';
const LAST_LAUNCH_KEY = 'craft-ts.guided-resume.last-launch';
const REQUEST_KEY = 'craft-ts.guided-resume.request';
const DEFAULT_LOG_SERVER_URL = 'http://127.0.0.1:4319';
const MAX_JOURNAL = 200;
const MAX_DIFFERENCES = 60;
const VALUE_LIMIT = 400;
const REFERENCE_PLACEHOLDER = 'craft-ref:';

export type GuidedResumeWrite = Readonly<{
  at: string;
  method: string;
  url: string;
  /** The server function, when the request calls one. */
  call?: string;
  /**
   * Server functions all go out as POST: one whose name reads like a write
   * (save, create, login…) is a write, the others only read.
   */
  effect: 'read' | 'write';
  transport: 'fetch' | 'xhr' | 'form';
  status: 'allowed' | 'held';
}>;

export type GuidedResumePoint = Readonly<{
  sessionId: string;
  beforeSequence?: number;
  participantId?: string;
  requestId?: string;
}>;

export type GuidedResumeDifference = Readonly<{
  address: string;
  status: 'different' | 'missing' | 'extra';
  expected?: unknown;
  actual?: unknown;
}>;

export function provideCraftGuidedResume(
  options: CraftGuidedResumeOptions = {},
): Provider[] {
  const logServerUrl = (options.logServerUrl ?? DEFAULT_LOG_SERVER_URL).replace(
    /\/$/,
    '',
  );
  return [
    provideAppStart(() => {
      if (typeof window === 'undefined') return;
      // While the dashboard's launch URL is intact: the recipe id leaves it below.
      ɵclaimResumeRecipeLaunch(location.search);
      const restoreOptions: DebugSnapshotRestoreOptions = {
        registry: ɵinjectCraftPrimitiveRegistry(),
        storageRegistry: ɵinjectPersistedStorageSnapshotRegistry(),
        methods: ɵinjectCraftMethodReplayRegistry(),
        reviveArgument: ɵreviveReplayArgument,
      };
      if (
        new URLSearchParams(location.search).has(
          CRAFT_RESUME_RECIPE_QUERY_PARAM,
        )
      )
        writeJson(MODE_KEY, true);
      const craftRouter = ɵinjectCraftRouterRuntime();
      const requestId = ɵguidedResumeRequestId();
      const recipeRuntime = {
        logServerUrl,
        ...(requestId ? { requestId } : {}),
        registry: restoreOptions.registry,
        methods: restoreOptions.methods,
        checkpoint: restoreOptions,
        setNetwork: setGuidedResumeNetwork,
        writeJournal: ɵguidedResumeWriteJournal(logServerUrl),
        navigate: async (url: string) => {
          if (craftRouter) return craftRouter.navigateByUrl(url);
          location.assign(new URL(url, location.href).href);
          return true;
        },
      };
      // The launch URL carries the mode: restoring the recorded origin
      // storage replaces this tab's sessionStorage, mode included.
      if (
        new URLSearchParams(location.search).has(
          CRAFT_GUIDED_RESUME_QUERY_PARAM,
        )
      )
        writeJson(MODE_KEY, true);
      if (readMode()) ɵinstallGuidedResumeWriteBarrier(logServerUrl);
      const archives = (sessionId: string) =>
        fetchArchive(logServerUrl, sessionId);
      ɵregisterCraftMcpBridgeMethod('app/launch', (params) =>
        launch(params, archives),
      );
      ɵregisterCraftMcpBridgeMethod('app/diff', async (params) =>
        diffWithPoint(
          await targetSnapshot(parsePoint(params), archives),
          restoreOptions,
        ),
      );
      ɵregisterCraftMcpBridgeMethod('app/state', (params) =>
        ɵreadGuidedResumeState(restoreOptions, params),
      );
      ɵregisterCraftMcpBridgeMethod('app/replay', (params) =>
        replayMethod(params, restoreOptions),
      );
      ɵregisterCraftMcpBridgeMethod('app/handoff', (params) =>
        handOff(parseHandoffRequest(params), restoreOptions.registry),
      );
      ɵregisterCraftMcpBridgeMethod('app/writes', () => ({
        active: readMode(),
        // Reads are counted, not listed: a poll would bury the writes.
        writes: readJournal().filter(
          (entry) => entry.effect === 'write' || entry.status === 'held',
        ),
        reads: readJournal().filter(
          (entry) => entry.effect === 'read' && entry.status === 'allowed',
        ).length,
        lastLaunch: readJson(LAST_LAUNCH_KEY),
        lastCheckpoint: readLastCheckpointValidity(),
      }));
      ɵregisterCraftMcpBridgeMethod('app/scenario-catalog', async (params) => {
        const query = new URLSearchParams();
        for (const key of ['route', 'operationId', 'scenarioId', 'q']) {
          const value = isRecord(params) ? params[key] : undefined;
          if (typeof value === 'string' && value.trim()) query.set(key, value);
        }
        const response = await fetch(
          `${location.origin}/__craft/scenarios${query.size ? `?${query}` : ''}`,
        );
        const body = (await response.json()) as Record<string, unknown>;
        if (!response.ok)
          throw new Error(
            String(body['error'] ?? `Scenario catalog HTTP ${response.status}`),
          );
        return body;
      });
      ɵregisterCraftMcpBridgeMethod('app/checkpoint/capture', () =>
        captureLiveSnapshot(restoreOptions),
      );
      ɵregisterCraftMcpBridgeMethod('app/checkpoint/validate', async (params) =>
        validateCheckpoint(
          await fetchCheckpoint(logServerUrl, requireId(params)),
          restoreOptions.registry,
        ),
      );
      ɵregisterCraftMcpBridgeMethod('app/checkpoint/cleanup', async (params) =>
        cleanUpCheckpoint(
          await fetchCheckpoint(logServerUrl, requireId(params)),
          restoreOptions.registry,
        ),
      );
      ɵregisterCraftMcpBridgeMethod('app/recipe/run', (params) =>
        runResumeRecipe(params, recipeRuntime),
      );
      ɵregisterCraftMcpBridgeMethod('app/recipe/network', (params) =>
        configureResumeRecipeNetwork(params, recipeRuntime),
      );
      ɵregisterCraftMcpBridgeMethod('app/recipe/repair', (params) =>
        repairResumeRecipeRun(params),
      );
      ɵregisterCraftMcpBridgeMethod(
        'app/checkpoint/restore',
        async (params) => {
          const id = requireId(params);
          const checkpoint = await fetchCheckpoint(logServerUrl, id);
          const route =
            isRecord(checkpoint.snapshot) &&
            typeof checkpoint.snapshot['route'] === 'string'
              ? checkpoint.snapshot['route']
              : '/';
          const url = new URL(route, location.href);
          url.searchParams.set(CRAFT_RESUME_CHECKPOINT_QUERY_PARAM, id);
          setTimeout(() => location.assign(url.href), 50);
          return {
            reloading: true,
            url: url.href,
            next: 'Call checkpoint.validate once the tab is back.',
          };
        },
      );
      if (
        new URLSearchParams(location.search).has(
          CRAFT_RESUME_CHECKPOINT_QUERY_PARAM,
        )
      )
        return reopenCheckpointFromUrl(
          logServerUrl,
          restoreOptions,
          async (id) => {
            writeJson(MODE_KEY, true);
            ɵinstallGuidedResumeWriteBarrier(logServerUrl);
            return runResumeRecipe({ id }, recipeRuntime);
          },
        );
      const recipeId = new URLSearchParams(location.search).get(
        CRAFT_RESUME_RECIPE_QUERY_PARAM,
      );
      if (recipeId) {
        writeJson(MODE_KEY, true);
        setTimeout(() => {
          void runResumeRecipe({ id: recipeId }, recipeRuntime).catch(
            (error) => {
              const message =
                error instanceof Error ? error.message : String(error);
              document.dispatchEvent(
                new CustomEvent('craft-resume-recipe-error', {
                  detail: message,
                }),
              );
              showResumeNotice(`La recette de reprise a échoué : ${message}`);
            },
          );
        }, 0);
        const url = new URL(location.href);
        url.searchParams.delete(CRAFT_RESUME_RECIPE_QUERY_PARAM);
        history.replaceState(
          history.state,
          '',
          `${url.pathname}${url.search}${url.hash}`,
        );
        return;
      }
      return launchFromUrl(archives, restoreOptions);
    }),
  ];
}

/* ── launching on a point ───────────────────────────────────────────────── */

type ArchiveReader = (sessionId: string) => Promise<SendContextReplayExport>;

async function launch(
  params: Readonly<Record<string, unknown>>,
  archives: ArchiveReader,
): Promise<unknown> {
  writeJson(MODE_KEY, true);
  let url: URL;
  let warnings: readonly string[] = [];
  if (params['sessionId'] === undefined) {
    url = new URL('/', location.href);
  } else {
    const point = parsePoint(params);
    const snapshot = await targetSnapshot(point, archives);
    warnings = snapshot.warnings;
    url = new URL(snapshot.route, location.href);
    url.searchParams.set(CRAFT_GUIDED_RESUME_QUERY_PARAM, point.sessionId);
    if (point.beforeSequence !== undefined)
      url.searchParams.set(BEFORE_PARAM, String(point.beforeSequence));
    if (point.participantId !== undefined)
      url.searchParams.set(PARTICIPANT_PARAM, point.participantId);
    if (point.requestId !== undefined)
      url.searchParams.set(
        CRAFT_GUIDED_RESUME_REQUEST_QUERY_PARAM,
        point.requestId,
      );
  }
  // Answer first: the reload closes the bridge socket.
  setTimeout(() => location.assign(url.href), 50);
  return {
    reloading: true,
    url: url.href,
    warnings,
    next: 'Call app.diff once the tab is back (the bridge waits for it).',
  };
}

/** The tab was reloaded by `app/launch`: restore the point before rendering. */
async function launchFromUrl(
  archives: ArchiveReader,
  options: DebugSnapshotRestoreOptions,
): Promise<void> {
  const search = new URLSearchParams(location.search);
  const sessionId = search.get(CRAFT_GUIDED_RESUME_QUERY_PARAM);
  if (!sessionId) return;
  const before = search.get(BEFORE_PARAM);
  const participantId = search.get(PARTICIPANT_PARAM);
  const requestId = search.get(CRAFT_GUIDED_RESUME_REQUEST_QUERY_PARAM);
  const point: GuidedResumePoint = {
    sessionId,
    ...(before !== null && /^\d+$/.test(before)
      ? { beforeSequence: Number(before) }
      : {}),
    ...(participantId ? { participantId } : {}),
    ...(requestId ? { requestId } : {}),
  };
  try {
    const snapshot = await targetSnapshot(point, archives);
    const runId = `${point.sessionId}:${point.beforeSequence ?? 'end'}`;
    const restored = await restoreDebugAppSnapshot(snapshot, runId, options);
    if (restored === 'reloading') return new Promise<void>(() => undefined);
    writeJson(LAST_LAUNCH_KEY, { ...point, warnings: restored.warnings });
    void restored.inFlight?.then((result) =>
      writeJson(LAST_LAUNCH_KEY, {
        ...point,
        warnings: restored.warnings,
        inFlight: result,
      }),
    );
  } catch (error) {
    writeJson(LAST_LAUNCH_KEY, {
      ...point,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  const url = new URL(location.href);
  for (const name of [
    CRAFT_GUIDED_RESUME_QUERY_PARAM,
    BEFORE_PARAM,
    PARTICIPANT_PARAM,
  ])
    url.searchParams.delete(name);
  history.replaceState(
    history.state,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  );
}

function requireId(params: Readonly<Record<string, unknown>>): string {
  const id = params['id'];
  if (typeof id !== 'string' || id.length === 0)
    throw new Error('id is required.');
  return id;
}

function parsePoint(
  params: Readonly<Record<string, unknown>>,
): GuidedResumePoint {
  const sessionId = params['sessionId'];
  if (typeof sessionId !== 'string' || sessionId.length === 0)
    throw new Error('sessionId is required.');
  const before = params['beforeSequence'];
  const participantId = params['participantId'];
  const requestId = params['requestId'];
  return {
    sessionId,
    ...(typeof before === 'number' ? { beforeSequence: before } : {}),
    ...(typeof participantId === 'string' ? { participantId } : {}),
    ...(typeof requestId === 'string' ? { requestId } : {}),
  };
}

async function fetchArchive(
  logServerUrl: string,
  sessionId: string,
): Promise<SendContextReplayExport> {
  const response = await fetch(
    `${logServerUrl}/sessions/${encodeURIComponent(sessionId)}`,
  );
  if (!response.ok)
    throw new Error(
      `Session ${sessionId} not found (HTTP ${response.status}).`,
    );
  const validation = validateDebugSessionExport(await response.text());
  if (!validation.ok) throw new Error(validation.error);
  return validation.session;
}

async function targetSnapshot(
  point: GuidedResumePoint,
  archives: ArchiveReader,
): Promise<DebugAppSnapshot> {
  const archive = await archives(point.sessionId);
  return buildDebugAppSnapshot(
    participantArchive(archive, point),
    point.beforeSequence,
  );
}

/**
 * One recorded tab: the one named, else the one that acted last before the
 * point. A single-tab recording is used as it is.
 */
export function participantArchive(
  archive: SendContextReplayExport,
  point: Pick<GuidedResumePoint, 'beforeSequence' | 'participantId'>,
): SendContextReplayExport {
  const participants = archive.participants ?? [];
  if (participants.length <= 1) return archive;
  const owner =
    point.participantId ??
    archive.events
      .filter(
        (event) =>
          point.beforeSequence === undefined ||
          event.sequence < point.beforeSequence,
      )
      .reduce<
        string | undefined
      >((last, event) => event.participantId ?? last, undefined);
  const participant = participants.find((item) => item.id === owner);
  if (!participant) return archive;
  const { initialSnapshot: _initialSnapshot, ...base } = archive;
  return {
    ...base,
    startUrl: participant.startUrl,
    ...(participant.initialSnapshot
      ? { initialSnapshot: participant.initialSnapshot }
      : {}),
    events: archive.events.filter(
      (event) => event.participantId === participant.id,
    ),
  };
}

/* ── comparing the live tab with the point ─────────────────────────────── */

export function diffWithPoint(
  snapshot: DebugAppSnapshot,
  options: Pick<DebugSnapshotRestoreOptions, 'registry'>,
): unknown {
  const actualRoute = liveRoute();
  const live = byOrdinalFreeAddress(options.registry.capture());
  // Compared on the real values, shown as the agent may read them.
  const shown = agentView(options.registry);
  const expected = byOrdinalFreeAddress(snapshot.primitives);
  const differences: GuidedResumeDifference[] = [];
  let equal = 0;
  for (const [address, value] of expected) {
    if (!live.has(address)) {
      differences.push({
        address,
        status: 'missing',
        expected: summarize(value),
      });
      continue;
    }
    const actual = live.get(address);
    if (equivalent(value, actual)) equal++;
    else
      differences.push({
        address,
        status: 'different',
        expected: summarize(value),
        actual: summarize(shown.get(address)),
      });
  }
  const extra = [...live.keys()].filter((address) => !expected.has(address));
  return {
    route: {
      expected: snapshot.route,
      actual: actualRoute,
      equal: sameRoute(snapshot.route, actualRoute),
    },
    equal,
    differences: differences.slice(0, MAX_DIFFERENCES),
    ...(differences.length > MAX_DIFFERENCES
      ? { omitted: differences.length - MAX_DIFFERENCES }
      : {}),
    extra: extra.slice(0, 20),
    warnings: snapshot.warnings,
  };
}

/**
 * The live state as the recipe runner reads it: primitive values and
 * replayable method addresses, ordinal-free, filtered by an address fragment.
 * Works in any app with the guided resume, with or without a registry bridge,
 * so the AI writes `expect` conditions and `invoke` steps from what is there.
 */
export function ɵreadGuidedResumeState(
  options: Pick<DebugSnapshotRestoreOptions, 'registry' | 'methods'>,
  params: unknown,
): unknown {
  const filter =
    isRecord(params) && typeof params['address'] === 'string'
      ? params['address']
      : '';
  const path =
    isRecord(params) && typeof params['path'] === 'string' && params['path']
      ? params['path']
      : undefined;
  const wanted = (address: string) => !filter || address.includes(filter);
  // Masked before `path` is read: `path: 'token'` must not reach the token.
  const primitives = [...agentView(options.registry)].filter(([address]) =>
    wanted(address),
  );
  const methods = [
    ...new Set(options.methods.addresses().map(ordinalFree)),
  ].filter(wanted);
  return {
    route: liveRoute(),
    primitives: Object.fromEntries(
      primitives
        .slice(0, MAX_DIFFERENCES)
        .map(([address, value]) => [
          address,
          summarize(path ? readValuePath(value, path) : value),
        ]),
    ),
    ...(primitives.length > MAX_DIFFERENCES
      ? { omittedPrimitives: primitives.length - MAX_DIFFERENCES }
      : {}),
    methods: methods.slice(0, MAX_DIFFERENCES),
    ...(methods.length > MAX_DIFFERENCES
      ? { omittedMethods: methods.length - MAX_DIFFERENCES }
      : {}),
  };
}

const REDACTED = '[REDACTED]';
/** What the session capture masking leaves, but an agent must not read either. */
const AGENT_SECRET_KEY = /credential/i;

/**
 * The live state as the agent may read it (`app/state`, `app/diff`): secrets
 * masked like a session capture, a private primitive (one kept out of
 * transfers) withheld, and of a Craft exception's payload only its message,
 * masked. The recipe runner keeps reading the real values, so a local
 * `unmasked: true` condition still proves a sign-in.
 */
function agentView(
  registry: Pick<DebugSnapshotRestoreOptions['registry'], 'capture' | 'list'>,
): Map<string, unknown> {
  const withheld = new Set(
    (registry.list?.() ?? [])
      .filter((entry) => entry.transfer === false)
      .map((entry) => entry.address),
  );
  return byOrdinalFreeAddress(
    Object.fromEntries(
      Object.entries(registry.capture()).map(([address, value]) => [
        address,
        withheld.has(address) ? REDACTED : agentValue(value),
      ]),
    ),
  );
}

function agentValue(value: unknown): unknown {
  if (!ɵisCraftExceptionMarker(value)) return maskSecrets(value);
  const { payload, ...marker } = value;
  const message = isRecord(payload) ? payload['message'] : undefined;
  return {
    ...marker,
    payload:
      typeof payload === 'string'
        ? maskText(payload)
        : typeof message === 'string'
          ? { message: maskText(message) }
          : REDACTED,
  };
}

function maskSecrets(value: unknown): unknown {
  const visit = (current: unknown): unknown => {
    if (Array.isArray(current)) return current.map(visit);
    if (!isRecord(current) || current instanceof Date) return current;
    return Object.fromEntries(
      Object.entries(current).map(([key, item]) => [
        key,
        AGENT_SECRET_KEY.test(key) ? REDACTED : visit(item),
      ]),
    );
  };
  // The capture masking returns a copy, without cycles.
  return visit(defaultSendContextRedactor(value));
}

/** Secrets and email addresses in a text, masked as in a captured error. */
function maskText(text: string): string {
  const masked = defaultSendContextRedactor(new Error(text));
  return isRecord(masked) && typeof masked['message'] === 'string'
    ? masked['message']
    : REDACTED;
}

function readValuePath(value: unknown, path: string): unknown {
  let current = value;
  for (const key of path.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function liveRoute(): string {
  const url = new URL(location.href);
  for (const name of [
    CRAFT_GUIDED_RESUME_QUERY_PARAM,
    CRAFT_GUIDED_RESUME_REQUEST_QUERY_PARAM,
    BEFORE_PARAM,
    PARTICIPANT_PARAM,
  ])
    url.searchParams.delete(name);
  return `${url.pathname}${url.search}${url.hash}`;
}

function sameRoute(left: string, right: string): boolean {
  const normalize = (route: string) => {
    const url = new URL(route, 'http://route.invalid');
    url.searchParams.sort();
    return `${url.pathname.replace(/\/$/, '') || '/'}${url.search}${url.hash}`;
  };
  return normalize(left) === normalize(right);
}

function ordinalFree(address: string): string {
  return address
    .split(' / ')
    .map((part) => part.replace(/#\d+$/, ''))
    .join(' / ');
}

function byOrdinalFreeAddress(
  values: Readonly<Record<string, unknown>>,
): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const [address, value] of Object.entries(values)) {
    const key = ordinalFree(address);
    if (!map.has(key)) map.set(key, value);
  }
  return map;
}

/**
 * Equal as JSON, where a redacted reference of the recording (`craft-ref:…`)
 * stands for any value: the live app has its own ids.
 */
function equivalent(expected: unknown, actual: unknown): boolean {
  if (
    typeof expected === 'string' &&
    expected.startsWith(REFERENCE_PLACEHOLDER)
  )
    return actual !== undefined;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, index) => equivalent(item, actual[index]))
    );
  if (isRecord(expected)) {
    if (!isRecord(actual)) return false;
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    return [...keys].every((key) => equivalent(expected[key], actual[key]));
  }
  if (expected instanceof Date || actual instanceof Date)
    return toJson(expected) === toJson(actual);
  return Object.is(expected, actual) || toJson(expected) === toJson(actual);
}

function summarize(value: unknown): unknown {
  const json = toJson(value);
  if (json === undefined || json.length <= VALUE_LIMIT) return value;
  return `${json.slice(0, VALUE_LIMIT)}… (${json.length} caractères)`;
}

function toJson(value: unknown): string | undefined {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/* ── replaying one recorded gesture ─────────────────────────────────────── */

async function replayMethod(
  params: Readonly<Record<string, unknown>>,
  options: DebugSnapshotRestoreOptions,
): Promise<unknown> {
  const requested = params['address'];
  if (typeof requested !== 'string') throw new Error('address is required.');
  const addresses = options.methods.addresses();
  const wanted = ordinalFree(requested);
  const matches = addresses.includes(requested)
    ? [requested]
    : addresses.filter((address) => ordinalFree(address) === wanted);
  const address = matches.length === 1 ? matches[0] : undefined;
  if (address === undefined)
    throw new Error(
      matches.length === 0
        ? `No live method at ${requested}. Live methods: ${addresses.slice(0, 15).join(', ') || 'none'}.`
        : `${matches.length} live methods match ${requested}: ${matches.join(', ')}. Pass the exact address.`,
    );
  const args = Array.isArray(params['args']) ? params['args'] : [];
  const result = await options.methods.invoke(
    address,
    undefined,
    args.map(options.reviveArgument),
  );
  return {
    address,
    settled: true,
    result: summarize(maskSecrets(result)) ?? null,
  };
}

/* ── the write barrier ──────────────────────────────────────────────────── */

let barrierInstalled = false;

const WRITE_CALL =
  /(?:save|create|add|update|delete|remove|checkout|order|reset|login|logout|sign.?in|sign.?out|register|submit|send|pay)/i;
const SERVER_FUNCTION_HEADER = 'x-craft-function-id';

type OutgoingRequest = Readonly<{
  method: string;
  url: URL;
  header: (name: string) => string | null;
  body: unknown;
  transport: GuidedResumeWrite['transport'];
}>;

/**
 * Writes the resume must not make for real elsewhere are held: a request with
 * a body to another origin than the app's never leaves. Same-origin and
 * loopback writes go through — the app's own backend and the dev tools — and
 * are journaled, so `app/writes` tells what the resume created. `fetch`,
 * `XMLHttpRequest` and native form posts go through the barrier.
 */
export function ɵinstallGuidedResumeWriteBarrier(logServerUrl: string): void {
  if (barrierInstalled) return;
  barrierInstalled = true;
  const quiet = new URL(logServerUrl).origin;
  if (typeof globalThis.fetch === 'function') guardFetch(quiet);
  if (typeof XMLHttpRequest === 'function') guardXhr(quiet);
  if (typeof HTMLFormElement === 'function') guardForms(quiet);
}

/** `true` when the request must not leave; journals what is not a plain read. */
function holdsRequest(request: OutgoingRequest, quiet: string): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return false;
  if (request.url.origin === quiet) return false;
  const held =
    request.url.origin !== location.origin && !isLoopback(request.url.hostname);
  journalRequest(request, held);
  return held;
}

function journalRequest(request: OutgoingRequest, held: boolean): void {
  const call =
    request.header(SERVER_FUNCTION_HEADER) ?? serverFunctionIn(request.body);
  appendJournal({
    at: new Date().toISOString(),
    method: request.method,
    url: `${request.url.origin}${request.url.pathname}`,
    ...(call ? { call } : {}),
    effect: call && !WRITE_CALL.test(call) ? 'read' : 'write',
    transport: request.transport,
    status: held ? 'held' : 'allowed',
  });
  if (held)
    console.warn(
      `[craft guided resume] write held: ${request.method} ${request.url.origin}${request.url.pathname}`,
    );
}

/** A server function call carries its id in the body: `{ id, input }`. */
function serverFunctionIn(body: unknown): string | undefined {
  if (typeof body !== 'string') return undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    return isRecord(parsed) &&
      typeof parsed['id'] === 'string' &&
      'input' in parsed
      ? parsed['id']
      : undefined;
  } catch {
    return undefined;
  }
}

function heldError(method: string, url: URL): TypeError {
  return new TypeError(
    `Écriture retenue par la reprise guidée : ${method} ${url.origin}${url.pathname}`,
  );
}

function guardFetch(quiet: string): void {
  const nativeFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const isRequest =
      typeof Request !== 'undefined' && input instanceof Request;
    const method = (
      init?.method ?? (isRequest ? input.method : 'GET')
    ).toUpperCase();
    const url = new URL(
      isRequest ? input.url : input instanceof URL ? input.href : String(input),
      location.href,
    );
    if (
      isGuidedResumeNetworkMocked() &&
      !isResumeInfrastructureRequest(url, quiet)
    )
      return Promise.reject(
        new TypeError(
          `Reprise mockée : appel réseau non-Craft bloqué (${method} ${url.origin}${url.pathname}).`,
        ),
      );
    const headers = new Headers(
      init?.headers ?? (isRequest ? input.headers : undefined),
    );
    const held = holdsRequest(
      {
        method,
        url,
        header: (name) => headers.get(name),
        body: init?.body,
        transport: 'fetch',
      },
      quiet,
    );
    return held
      ? Promise.reject(heldError(method, url))
      : nativeFetch(input, init);
  };
}

function guardXhr(quiet: string): void {
  const prototype = XMLHttpRequest.prototype;
  const nativeOpen = prototype.open;
  const nativeSetRequestHeader = prototype.setRequestHeader;
  const nativeSend = prototype.send;
  const pending = new WeakMap<
    XMLHttpRequest,
    { method: string; url: URL; headers: Map<string, string> }
  >();
  prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    pending.set(this, {
      method: method.toUpperCase(),
      url: new URL(String(url), location.href),
      headers: new Map(),
    });
    return (nativeOpen as (...args: unknown[]) => void).call(
      this,
      method,
      url,
      ...rest,
    );
  } as typeof prototype.open;
  prototype.setRequestHeader = function (
    this: XMLHttpRequest,
    name: string,
    value: string,
  ) {
    pending.get(this)?.headers.set(name.toLowerCase(), value);
    return nativeSetRequestHeader.call(this, name, value);
  };
  prototype.send = function (
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    const request = pending.get(this);
    if (
      request &&
      (isGuidedResumeNetworkMocked()
        ? !isResumeInfrastructureRequest(request.url, quiet)
        : holdsRequest(
            {
              method: request.method,
              url: request.url,
              header: (name) => request.headers.get(name.toLowerCase()) ?? null,
              body,
              transport: 'xhr',
            },
            quiet,
          ))
    ) {
      // Like a network failure: the request never leaves.
      setTimeout(() => {
        this.dispatchEvent(new ProgressEvent('error'));
        this.dispatchEvent(new ProgressEvent('loadend'));
      });
      return;
    }
    return nativeSend.call(this, body);
  };
}

/**
 * A native form post (Enter in a field, a submit button, `form.submit()`)
 * leaves without `fetch` or XHR. The window hears `submit` after the app's
 * own handlers: a form the app already prevented is a single-page submit, its
 * requests go through the other guards. A GET form only navigates.
 */
function guardForms(quiet: string): void {
  window.addEventListener('submit', (event) => {
    if (event.defaultPrevented || !(event.target instanceof HTMLFormElement))
      return;
    const submitter = (event as SubmitEvent).submitter ?? null;
    if (holdsFormPost(event.target, submitter, quiet)) event.preventDefault();
  });
  const nativeSubmit = HTMLFormElement.prototype.submit;
  // `submit()` fires no event.
  HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
    if (!holdsFormPost(this, null, quiet)) nativeSubmit.call(this);
  };
}

function holdsFormPost(
  form: HTMLFormElement,
  submitter: HTMLElement | null,
  quiet: string,
): boolean {
  const method = (
    submitter?.getAttribute('formmethod') ||
    form.getAttribute('method') ||
    'get'
  ).toLowerCase();
  if (method !== 'post') return false;
  const url = new URL(
    submitter?.getAttribute('formaction') ||
      form.getAttribute('action') ||
      location.href,
    location.href,
  );
  const request: OutgoingRequest = {
    method: 'POST',
    url,
    header: () => null,
    body: undefined,
    transport: 'form',
  };
  if (
    isGuidedResumeNetworkMocked() &&
    !isResumeInfrastructureRequest(url, quiet)
  ) {
    journalRequest(request, true);
    return true;
  }
  return holdsRequest(request, quiet);
}

/**
 * Dev tooling the tab itself calls, even while the mocked network blocks the
 * app: the log server, and the app's own scenario catalog a recipe resolves
 * its references from (a run after a failed mocked run still needs it).
 */
function isResumeInfrastructureRequest(url: URL, quiet: string): boolean {
  return (
    url.origin === quiet ||
    (url.origin === location.origin &&
      (url.pathname === '/__demo/typecheck' ||
        url.pathname === '/__craft/scenarios'))
  );
}

function isLoopback(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

function readMode(): boolean {
  return readJson(MODE_KEY) === true;
}

/**
 * The journal a recipe run relies on to prove it wrote nothing. A run started
 * from the bridge (`app/recipe/run`) may find the tab outside guided mode, or
 * with the mode lost when a restore replaced sessionStorage: activating puts
 * the mode back and installs the barrier, and `isActive` tells whether
 * `app/writes` is journaling right now.
 */
export function ɵguidedResumeWriteJournal(logServerUrl: string): Readonly<{
  activate(): void;
  isActive(): boolean;
}> {
  return {
    activate: () => {
      writeJson(MODE_KEY, true);
      ɵinstallGuidedResumeWriteBarrier(logServerUrl);
    },
    isActive: () => barrierInstalled && readMode(),
  };
}

export function ɵreadGuidedResumeWrites(): readonly GuidedResumeWrite[] {
  return readJournal();
}

function readJournal(): readonly GuidedResumeWrite[] {
  const value = readJson(JOURNAL_KEY);
  return Array.isArray(value) ? (value as GuidedResumeWrite[]) : [];
}

function appendJournal(write: GuidedResumeWrite): void {
  writeJson(JOURNAL_KEY, [...readJournal(), write].slice(-MAX_JOURNAL));
}

/**
 * The request this dedicated tab serves. In-app navigation drops the URL
 * marker the dashboard opened it with; the tab keeps it for its lifetime so
 * recipe progress still reaches the request thread, and puts it back in the
 * URL after a reload so `resume.doctor` finds the tab again.
 */
export function ɵguidedResumeRequestId(): string | undefined {
  const url = new URL(location.href);
  const fromUrl = url.searchParams.get(CRAFT_GUIDED_RESUME_REQUEST_QUERY_PARAM);
  if (fromUrl) {
    writeJson(REQUEST_KEY, fromUrl);
    return fromUrl;
  }
  const remembered = readJson(REQUEST_KEY);
  if (typeof remembered !== 'string' || !remembered) return undefined;
  url.searchParams.set(CRAFT_GUIDED_RESUME_REQUEST_QUERY_PARAM, remembered);
  history.replaceState(history.state, '', url.href);
  return remembered;
}

function readJson(key: string): unknown {
  try {
    const text = window.sessionStorage.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The journal is best effort; the barrier itself does not depend on it.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
