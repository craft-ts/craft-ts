/**
 * Local HTTP boundary for the CraftTS review application.
 *
 * The browser owns interaction state. Node owns the queue, evidence bytes and
 * ledger writes: the application can be replaced without moving authority over
 * attestations into a browser tab.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReviewQueue, type ReviewCard, type ReviewItem } from './queue.js';
import type {
  ArchitectureWaiverReviewCard,
  AttestationDevtoolModel,
  OxlintDisableReviewCard,
  FolderLayoutReviewCard,
  RemovalReviewCard,
  TemplateReviewCard,
} from '@craft-ts/dev-tools/attestation-review';
import {
  reviewIterationPaths,
  writeReviewIterationHandoff,
  type ReviewIterationOptions,
  type ReviewIterationResult,
} from './handoff.js';
import { craftStyle, resolveStyleInclude } from '@craft-ts/style/vite';

/**
 * Whether a request may use this server, which writes files and starts agents.
 *
 * - `Host`: a page can point its own domain at 127.0.0.1 (DNS rebinding), but
 *   cannot send another `Host` than that domain.
 * - `Origin` / `Sec-Fetch-Site`: any page of the browser can post here without
 *   reading the answer, which is enough to close a review.
 */
export function isTrustedReviewRequest(
  headers: Readonly<Record<string, string | string[] | undefined>>,
): boolean {
  const { host, origin } = headers;
  if (typeof host !== 'string') return false;
  let hostname: string;
  try {
    ({ hostname } = new URL(`http://${host}`));
  } catch {
    return false;
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) return false;
  if (origin !== undefined && origin !== `http://${host}`) return false;
  return headers['sec-fetch-site'] !== 'cross-site';
}

export type AttestationReviewCard =
  | ReviewCard
  | TemplateReviewCard
  | RemovalReviewCard
  | FolderLayoutReviewCard
  | OxlintDisableReviewCard
  | ArchitectureWaiverReviewCard;

export interface ReviewFinding {
  readonly path: string;
  readonly note: string;
}

export interface ReviewDecisionRequest {
  readonly shape: string;
  readonly id?: string;
  readonly revision?: string;
  readonly verdict: string;
  readonly note?: string;
  readonly retirementReason?: 'superseded' | 'defect' | 'derivation';
  /** Nodes the reviewer pointed at. Checked against the card's attested set. */
  readonly findings?: readonly ReviewFinding[];
  /** Set when the verdict was reached on the screenshot, not a faithful replay. */
  readonly degraded?: boolean;
  /** Added by the server after validating an agent's response. */
  readonly agentReview?: {
    readonly kind: 'agent';
    readonly name: string;
    readonly contextHash: string;
    readonly references: readonly string[];
    readonly rationale: string;
  };
}

export interface TemplateAgentResult {
  readonly id: string;
  readonly outcome: 'accepted' | 'contradiction' | 'needs-human';
  readonly rationale: string;
  readonly references: readonly string[];
}

export interface TemplateAgentDecision extends ReviewDecisionRequest {
  readonly agentReview: NonNullable<ReviewDecisionRequest['agentReview']>;
}

export interface ReviewSessionDecision {
  readonly card: AttestationReviewCard;
  readonly decision: ReviewDecisionRequest;
}

export interface ReviewDecisionReopenRequest {
  readonly shape: string;
  readonly id?: string;
}

export interface ReviewApiQueue {
  /** This local review server can resolve source references for IDE links. */
  readonly sourceLinksAvailable?: true;
  readonly applicationCaptures?: AttestationDevtoolModel['applicationCaptures'];
  readonly items: number;
  readonly decisions: number;
  readonly cards: readonly AttestationReviewCard[];
  /** Validated agent findings for the exact card revision that was reviewed. */
  readonly templateAgentResults?: readonly {
    readonly id: string;
    readonly revision: string;
    readonly outcome: 'accepted' | 'contradiction' | 'needs-human';
    readonly rationale: string;
    readonly references: readonly string[];
  }[];
  readonly templateAgentAvailable?: boolean;
  readonly visualAssets: AttestationDevtoolModel['visualAssets'];
  readonly visualTests: AttestationDevtoolModel['visualTests'];
  readonly templateObligations: AttestationDevtoolModel['templateObligations'];
  readonly folderLayouts?: NonNullable<
    AttestationDevtoolModel['folderLayouts']
  >;
  /** Every deliberate bypass — directives and waivers — whatever its state. */
  readonly bypasses?: NonNullable<AttestationDevtoolModel['bypasses']>;
  /** How far the design system has reached; absent when nothing could say. */
  readonly styleAdoption?: AttestationDevtoolModel['styleAdoption'];
  readonly diagnostics: AttestationDevtoolModel['diagnostics'];
  /** Decisions accepted during this review session, in acceptance order. */
  readonly history: readonly ReviewSessionDecision[];
  /** Git apply action, offered only after this session accepts a layout card. */
  readonly folderLayoutApply?: {
    readonly command: string;
    readonly gitCommands: string;
    readonly moves: number;
    readonly deletions: number;
    readonly manualReviews: number;
    readonly applied: boolean;
  };
  /** Present only when this server knows how to rebuild its source reports. */
  readonly regeneration?: {
    readonly previousDecisions: number;
  };
  /** Present when this session can export rejected cards for a code iteration. */
  readonly iteration?: {
    readonly feedbackPath: string;
    readonly feedbackJsonPath: string;
    readonly promptPath: string;
  };
}

export type ReviewIterationHandoffResponse = ReviewIterationResult;

export interface ReviewCloseResponse {
  readonly closed: true;
  readonly rejectedCards: number;
  readonly promptPath: string;
}

export interface ReviewRegenerationResult {
  readonly cards: readonly AttestationReviewCard[];
  readonly model: Omit<AttestationDevtoolModel, 'cards'>;
  readonly previousDecisions: number;
}

export interface ReviewServerOptions {
  readonly port?: number;
  readonly items?: readonly ReviewItem[];
  /** Pre-built mixed cards for the unified DevTool. */
  readonly cards?: readonly AttestationReviewCard[];
  readonly model?: Omit<AttestationDevtoolModel, 'cards'>;
  /** Source excerpts are resolved only when a reviewer opens one obligation. */
  readonly templateDetailFor?: (subject: string) =>
    | {
        readonly subject: string;
        readonly renderSites?: readonly {
          readonly file: string;
          readonly line: number;
          readonly code: string;
        }[];
        readonly element?: {
          readonly file: string;
          readonly line: number;
          readonly code: string;
        };
        readonly method?: {
          readonly file: string;
          readonly line: number;
          readonly code: string;
        };
      }
    | undefined;
  /** Re-derives cards from the authoritative ledger before reads/decisions. */
  readonly refreshCards?: () => Promise<readonly AttestationReviewCard[]>;
  /** Optional service that judges only the explicitly submitted templates. */
  readonly templateAgent?: {
    readonly name: string;
    readonly run: (
      cards: readonly TemplateReviewCard[],
    ) => Promise<readonly TemplateAgentResult[]>;
  };
  /** Persists server-validated agent decisions in the authoritative ledger. */
  readonly onDecisions?: (
    decisions: readonly TemplateAgentDecision[],
  ) =>
    | void
    | readonly AttestationReviewCard[]
    | Promise<void | readonly AttestationReviewCard[]>;
  /** Re-runs configured producers, then re-derives the complete review model. */
  readonly regenerate?: () => Promise<ReviewRegenerationResult>;
  /** Number shown in the confirmation before the first regeneration. */
  readonly previousDecisions?: number;
  /** Called once per decision, expanded over its cluster by the caller. */
  readonly onDecision?: (
    decision: ReviewDecisionRequest,
  ) =>
    | void
    | readonly AttestationReviewCard[]
    | Promise<void | readonly AttestationReviewCard[]>;
  /** Reverses a session decision in the authoritative store. */
  readonly onReopen?: (
    entry: ReviewSessionDecision,
  ) =>
    | void
    | readonly AttestationReviewCard[]
    | Promise<void | readonly AttestationReviewCard[]>;
  /** Git-backed folder-layout command enabled only after accepting its card. */
  readonly folderLayoutApply?: {
    readonly command: string;
    readonly gitCommands: string;
    readonly moves: number;
    readonly deletions: number;
    readonly manualReviews: number;
    readonly run: () => Promise<void>;
  };
  /** Serves a stored screenshot by hash. */
  readonly imageFor?: (hash: string) => Promise<Uint8Array | undefined>;
  /**
   * Serves a stored frozen document by hash.
   *
   * Same origin as the review application on purpose: the snapshot carries no
   * script of its own, so every interactive thing a reviewer does — dimming the
   * decor, selecting a node — is done by the parent frame reaching into the
   * iframe. A cross-origin frame would make all of that impossible and push the
   * work back into the snapshot, where it would stop being inert.
   */
  readonly snapshotFor?: (hash: string) => Promise<string | undefined>;
  /** Serves the attested digest by evidence hash, so the replay can be checked. */
  readonly digestFor?: (hash: string) => Promise<string | undefined>;
  /** Override used by package tests and embedders. */
  readonly appRoot?: string;
  /** Project paths used to generate the human-to-Codex iteration handoff. */
  readonly iteration?: ReviewIterationOptions;
  /** Called when the browser explicitly ends the review session. */
  readonly onClose?: (handoff?: ReviewIterationResult) => void | Promise<void>;
}

export interface RunningReviewServer {
  readonly url: string;
  readonly server: Server;
  close(): Promise<void>;
}

const MAX_DECISION_BYTES = 64 * 1024;
const REVIEW_VERDICTS = new Set([
  'ok',
  'ok-with-note',
  'known-issue',
  'rejected',
  'blocked',
  'retire',
]);
const SESSION_ACCEPTED_VERDICTS = new Set([
  'ok',
  'ok-with-note',
  'known-issue',
  'retire',
]);

/** Vite still injects its client in middleware mode, even with HMR disabled. */
const REVIEW_VITE_CLIENT = `
export function createHotContext() {
  return { data: {}, accept(){}, acceptExports(){}, dispose(){}, prune(){}, decline(){}, invalidate(){}, on(){}, off(){}, send(){} };
}
const sheets = new Map();
export function updateStyle(id, content) {
  let style = sheets.get(id);
  if (!style) {
    style = document.createElement('style');
    document.head.append(style);
    sheets.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  sheets.get(id)?.remove();
  sheets.delete(id);
}
export function injectQuery(url, query) {
  return url + (url.includes('?') ? '&' : '?') + query;
}
`;

const reviewAppRoot = (): string => {
  const candidate = new URL('../../../attestation-app/', import.meta.url);
  return candidate.protocol === 'file:'
    ? fileURLToPath(candidate)
    : resolve(process.cwd(), 'libs/style-testing/attestation-app');
};

/** The optional peers the packaged review app is written with. */
const REVIEW_APP_PEERS = [
  '@craft-ts/core',
  '@craft-ts/component',
  '@craft-ts/ai',
];

/** Says what to install, rather than let Vite fail on an import of the app. */
const assertReviewAppPeers = (
  appRoot: string,
  aliases: Readonly<Record<string, string>>,
): void => {
  const missing = REVIEW_APP_PEERS.filter(
    (name) => !(name in aliases) && !resolveStyleInclude(appRoot, name),
  );
  if (missing.length > 0) {
    throw new Error(
      `review: the review app needs ${missing.join(', ')}. Install what is listed as dev dependencies.`,
    );
  }
};

const queueValue = (
  cards: readonly AttestationReviewCard[],
  model: ReviewServerOptions['model'],
  regeneration: { readonly previousDecisions: number } | undefined,
  iteration: ReviewServerOptions['iteration'],
  history: readonly ReviewSessionDecision[] = [],
  folderLayoutApply: ReviewServerOptions['folderLayoutApply'],
  folderLayoutApplied: boolean,
  templateAgentAvailable = false,
  templateAgentResults: ReviewApiQueue['templateAgentResults'] = [],
): ReviewApiQueue => ({
  ...(iteration ? { sourceLinksAvailable: true as const } : {}),
  items: cards.reduce((total, card) => total + card.cluster.length, 0),
  decisions: cards.length,
  cards,
  templateAgentAvailable,
  templateAgentResults,
  applicationCaptures: (model?.applicationCaptures ?? []).map((capture) => {
    const accepted = [...history]
      .reverse()
      .find((entry) => entry.card.cluster.includes(capture.subject));
    return accepted
      ? { ...capture, state: 'current' as const, reference: capture.image }
      : capture;
  }),
  visualAssets: model?.visualAssets ?? [],
  visualTests: model?.visualTests ?? [],
  templateObligations: model?.templateObligations ?? [],
  folderLayouts: model?.folderLayouts ?? [],
  bypasses: model?.bypasses ?? [],
  ...(model?.styleAdoption ? { styleAdoption: model.styleAdoption } : {}),
  diagnostics: model?.diagnostics ?? [],
  history,
  ...(folderLayoutApply &&
  history.some(
    (entry) =>
      entry.card.kind === 'folder-layout' &&
      (entry.decision.verdict === 'ok' ||
        entry.decision.verdict === 'ok-with-note'),
  )
    ? {
        folderLayoutApply: {
          command: folderLayoutApply.command,
          gitCommands: folderLayoutApply.gitCommands,
          moves: folderLayoutApply.moves,
          deletions: folderLayoutApply.deletions,
          manualReviews: folderLayoutApply.manualReviews,
          applied: folderLayoutApplied,
        },
      }
    : {}),
  ...(regeneration ? { regeneration } : {}),
  ...(iteration
    ? {
        iteration: reviewIterationPaths(iteration),
      }
    : {}),
});

const writeJson = (
  response: import('node:http').ServerResponse,
  status: number,
  value: unknown,
): void => {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(value));
};

const readJson = async (request: IncomingMessage): Promise<unknown> =>
  await new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    request.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_DECISION_BYTES) {
        reject(new Error('review: decision body is too large.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('review: decision body is not valid JSON.'));
      }
    });
    request.on('error', reject);
  });

const isFinding = (value: unknown): value is ReviewFinding =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as ReviewFinding).path === 'string' &&
  (value as ReviewFinding).path.length > 0 &&
  typeof (value as ReviewFinding).note === 'string';

const isDecision = (value: unknown): value is ReviewDecisionRequest => {
  if (typeof value !== 'object' || value === null) return false;
  const decision = value as Partial<ReviewDecisionRequest>;
  return (
    typeof decision.shape === 'string' &&
    decision.shape.length > 0 &&
    (decision.id === undefined || typeof decision.id === 'string') &&
    (decision.revision === undefined ||
      typeof decision.revision === 'string') &&
    typeof decision.verdict === 'string' &&
    (decision.note === undefined || typeof decision.note === 'string') &&
    (decision.retirementReason === undefined ||
      ['superseded', 'defect', 'derivation'].includes(
        decision.retirementReason,
      )) &&
    (decision.degraded === undefined ||
      typeof decision.degraded === 'boolean') &&
    (decision.findings === undefined ||
      (Array.isArray(decision.findings) && decision.findings.every(isFinding)))
  );
};

const isReopenRequest = (
  value: unknown,
): value is ReviewDecisionReopenRequest => {
  if (typeof value !== 'object' || value === null) return false;
  const request = value as Partial<ReviewDecisionReopenRequest>;
  return (
    typeof request.shape === 'string' &&
    request.shape.length > 0 &&
    (request.id === undefined || typeof request.id === 'string')
  );
};

/**
 * Findings that name a node the card does not attest.
 *
 * The reviewer is shown a whole page, so pointing at a neighbour is an easy
 * mistake. It is refused here rather than stored, because a remark filed
 * against the wrong subject is worse than no remark: it reads as coverage.
 */
export function findingsOutsideCard(
  card: AttestationReviewCard,
  findings: readonly ReviewFinding[],
): readonly string[] {
  if (card.kind !== 'visual') return findings.map((finding) => finding.path);
  const attested = new Set(card.members.flatMap((member) => member.attested));
  return findings
    .filter((finding) => !attested.has(finding.path))
    .map((finding) => finding.path)
    .sort();
}

export async function startReviewServer(
  options: ReviewServerOptions = {},
): Promise<RunningReviewServer> {
  const initial = buildReviewQueue(options.items ?? []);
  let cards: AttestationReviewCard[] = [...(options.cards ?? initial.cards)];
  let history: ReviewSessionDecision[] = [];
  let model = options.model;
  let previousDecisions = options.previousDecisions ?? 0;
  let regenerationRunning = false;
  let folderLayoutApplying = false;
  let folderLayoutApplied = false;
  let templateAgentRunning = false;
  let templateAgentResults: NonNullable<
    ReviewApiQueue['templateAgentResults']
  > = [];
  let closing = false;
  const stopServer: { current?: () => Promise<void> } = {};
  const port = options.port ?? 4320;
  const appRoot = options.appRoot ?? reviewAppRoot();
  const workspaceAliases = {
    '@craft-ts/core/testing': resolve(appRoot, '../../core/src/testing.ts'),
    '@craft-ts/core/devtools': resolve(appRoot, '../../core/src/devtools.ts'),
    '@craft-ts/core/internal': resolve(appRoot, '../../core/src/internal.ts'),
    '@craft-ts/core/server': resolve(appRoot, '../../core/src/server.ts'),
    '@craft-ts/core': resolve(appRoot, '../../core/src/index.ts'),
    '@craft-ts/component': resolve(appRoot, '../../component/src/index.ts'),
    '@craft-ts/style': resolve(appRoot, '../../style/src/index.ts'),
    // The subpath first: an alias matches by prefix.
    '@craft-ts/ai/style': resolve(appRoot, '../../ai/src/style.ts'),
    '@craft-ts/ai': resolve(appRoot, '../../ai/src/index.ts'),
  };
  // Only what exists: an installed review app has no sources to alias, and
  // resolves its packages from node_modules.
  const aliases = Object.fromEntries(
    Object.entries(workspaceAliases).filter(([, path]) => existsSync(path)),
  );
  if (!options.appRoot) assertReviewAppPeers(appRoot, aliases);
  // The sheets of the AI overlay live outside the app root, like any library's.
  const aiSheets = [resolve(appRoot, '../../ai/src'), '@craft-ts/ai'].find(
    (entry) => resolveStyleInclude(appRoot, entry),
  );
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    root: appRoot,
    appType: 'spa',
    plugins: [
      craftStyle({
        alias: aliases,
        include: aiSheets ? [aiSheets] : [],
      }),
    ],
    // The review server is a standalone, deterministic HTTP boundary. Vite's
    // middleware-mode default creates a second HMR WebSocket listener on
    // port 24678, which can collide with a developer's running app and leak
    // a spurious browser error into review-server tests.
    // Nothing is transformed ahead of a request: serving index.html would
    // otherwise start loading `virtual:craft-style.css` in the background —
    // an evaluation of every sheet — and `close()` waits for it.
    server: {
      middlewareMode: true,
      hmr: false,
      ws: false,
      preTransformRequests: false,
    },
    resolve: { alias: aliases, tsconfigPaths: true },
  });

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');

    if (
      url.pathname.startsWith('/api/') &&
      !isTrustedReviewRequest(request.headers)
    ) {
      response.writeHead(403).end();
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/open-in-ide') {
      const root = options.iteration?.rootDir;
      const ide = url.searchParams.get('ide');
      const file = url.searchParams.get('file');
      const line = url.searchParams.get('line');
      if (
        !root ||
        !file ||
        isAbsolute(file) ||
        !['vscode', 'cursor', 'zed'].includes(ide ?? '') ||
        (line !== null && !/^[1-9]\d*$/.test(line))
      ) {
        response.writeHead(400).end();
        return;
      }
      const absolute = resolve(root, file);
      const withinRoot = relative(resolve(root), absolute);
      if (
        !withinRoot ||
        withinRoot === '..' ||
        withinRoot.startsWith(`..${sep}`) ||
        isAbsolute(withinRoot)
      ) {
        response.writeHead(400).end();
        return;
      }
      const encoded = absolute
        .replace(/\\/g, '/')
        .split('/')
        .map((segment, index) =>
          index === 0 && /^[A-Za-z]:$/.test(segment)
            ? segment.toLowerCase()
            : encodeURIComponent(segment),
        )
        .join('/');
      response.writeHead(302, {
        location: `${ide}://file/${encoded}${line ? `:${line}` : ''}`,
        'cache-control': 'no-store',
      });
      response.end();
      return;
    }

    if (request.method === 'GET' && url.pathname === '/@vite/client') {
      response.writeHead(200, {
        'content-type': 'text/javascript; charset=utf-8',
        'cache-control': 'no-store',
      });
      response.end(REVIEW_VITE_CLIENT);
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/review') {
      void (async () => {
        try {
          if (options.refreshCards) cards = [...(await options.refreshCards())];
          writeJson(
            response,
            200,
            queueValue(
              cards,
              model,
              options.regenerate ? { previousDecisions } : undefined,
              options.iteration,
              history,
              options.folderLayoutApply,
              folderLayoutApplied,
              options.templateAgent !== undefined,
              templateAgentResults,
            ),
          );
        } catch (error) {
          writeJson(response, 500, {
            error:
              error instanceof Error ? error.message : 'review refresh failed',
          });
        }
      })();
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/template-detail') {
      const subject = url.searchParams.get('subject');
      if (
        !subject ||
        subject.length > 2048 ||
        !subject.startsWith('template:')
      ) {
        writeJson(response, 400, {
          error: 'review: invalid template subject.',
        });
        return;
      }
      if (
        !model?.templateObligations.some((item) => item.subject === subject)
      ) {
        writeJson(response, 404, {
          error: 'review: unknown template subject.',
        });
        return;
      }
      try {
        const detail = options.templateDetailFor?.(subject);
        if (!detail) {
          writeJson(response, 200, { subject });
          return;
        }
        writeJson(response, 200, detail);
      } catch {
        writeJson(response, 404, {
          error: 'review: template source is unavailable.',
        });
      }
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/template-agent') {
      void (async () => {
        const agent = options.templateAgent;
        if (!agent) {
          writeJson(response, 404, {
            error: 'review: template agent is not configured for this session.',
          });
          return;
        }
        if (templateAgentRunning) {
          writeJson(response, 409, {
            error: 'review: a template agent review is already running.',
          });
          return;
        }
        try {
          if (
            !request.headers['content-type']
              ?.toLowerCase()
              .startsWith('application/json')
          ) {
            throw new Error(
              'review: template agent requests require application/json.',
            );
          }
          const body = await readJson(request);
          const submitted =
            typeof body === 'object' && body !== null
              ? (body as { cards?: unknown }).cards
              : undefined;
          if (
            !Array.isArray(submitted) ||
            submitted.length === 0 ||
            !submitted.every(
              (entry) =>
                typeof entry === 'object' &&
                entry !== null &&
                typeof (entry as { id?: unknown }).id === 'string' &&
                typeof (entry as { revision?: unknown }).revision === 'string',
            )
          ) {
            throw new Error(
              'review: expected template card ids and revisions.',
            );
          }
          const references = submitted as {
            readonly id: string;
            readonly revision: string;
          }[];
          const ids = references.map(({ id }) => id);
          if (new Set(ids).size !== ids.length) {
            throw new Error('review: duplicate template cards were submitted.');
          }
          if (options.refreshCards) cards = [...(await options.refreshCards())];
          const selected = references.map(({ id, revision }) => {
            const card = cards.find((candidate) => candidate.id === id);
            if (
              !card ||
              card.kind !== 'template' ||
              card.revision !== revision ||
              card.state === 'removed'
            ) {
              throw new Error(
                'review: a template card changed; reload before delegating.',
              );
            }
            return card;
          });
          templateAgentRunning = true;
          const rawResults: readonly TemplateAgentResult[] =
            await agent.run(selected);
          if (
            !Array.isArray(rawResults) ||
            rawResults.length !== selected.length
          ) {
            throw new Error(
              'review: the template agent returned an incomplete batch.',
            );
          }
          const resultsById = new Map<string, TemplateAgentResult>();
          for (const result of rawResults) {
            if (
              !result ||
              typeof result.id !== 'string' ||
              !['accepted', 'contradiction', 'needs-human'].includes(
                result.outcome,
              ) ||
              typeof result.rationale !== 'string' ||
              result.rationale.trim().length === 0 ||
              !Array.isArray(result.references) ||
              !result.references.every(
                (reference: unknown) => typeof reference === 'string',
              ) ||
              resultsById.has(result.id)
            ) {
              throw new Error(
                'review: the template agent returned an invalid result.',
              );
            }
            resultsById.set(result.id, result);
          }
          if (selected.some((card) => !resultsById.has(card.id))) {
            throw new Error(
              'review: the template agent returned mismatched cards.',
            );
          }
          if (options.refreshCards) cards = [...(await options.refreshCards())];
          const refreshed = selected.map((original) => {
            const current = cards.find(
              (candidate) => candidate.id === original.id,
            );
            if (
              !current ||
              current.kind !== 'template' ||
              current.revision !== original.revision ||
              current.contextHash !== original.contextHash
            ) {
              throw new Error(
                'review: a template changed while the agent was reviewing it.',
              );
            }
            return current;
          });
          const validatedResults = refreshed.flatMap((card) => {
            const result = resultsById.get(card.id);
            if (!result) return [];
            return [{ ...result, id: card.id, revision: card.revision }];
          });
          const decisions: TemplateAgentDecision[] = refreshed.flatMap(
            (card) => {
              const result = resultsById.get(card.id);
              if (
                !result ||
                result.outcome !== 'accepted' ||
                card.validationPolicy !== 'agent-allowed'
              ) {
                return [];
              }
              return [
                {
                  shape: card.shape,
                  id: card.id,
                  revision: card.revision,
                  verdict: 'ok-with-note',
                  note: result.rationale,
                  agentReview: {
                    kind: 'agent',
                    name: agent.name,
                    contextHash: card.contextHash,
                    references: result.references,
                    rationale: result.rationale,
                  },
                },
              ];
            },
          );
          if (decisions.length > 0 && options.onDecisions) {
            const updated = await options.onDecisions(decisions);
            if (updated) cards = [...updated];
          }
          templateAgentResults = validatedResults;
          writeJson(
            response,
            200,
            queueValue(
              cards,
              model,
              options.regenerate ? { previousDecisions } : undefined,
              options.iteration,
              history,
              options.folderLayoutApply,
              folderLayoutApplied,
              true,
              templateAgentResults,
            ),
          );
        } catch (error) {
          writeJson(response, 400, {
            error: error instanceof Error ? error.message : 'bad request',
          });
        } finally {
          templateAgentRunning = false;
        }
      })();
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/regenerate') {
      void (async () => {
        if (!options.regenerate) {
          writeJson(response, 404, {
            error: 'review: regeneration is not configured for this session.',
          });
          return;
        }
        if (
          !request.headers['content-type']
            ?.toLowerCase()
            .startsWith('application/json')
        ) {
          writeJson(response, 400, {
            error: 'review: regeneration requires application/json.',
          });
          return;
        }
        if (regenerationRunning) {
          writeJson(response, 409, {
            error: 'review: regeneration is already running.',
          });
          return;
        }

        regenerationRunning = true;
        try {
          const regenerated = await options.regenerate();
          cards = [...regenerated.cards];
          model = regenerated.model;
          previousDecisions = regenerated.previousDecisions;
          history = [];
          writeJson(
            response,
            200,
            queueValue(
              cards,
              model,
              { previousDecisions },
              options.iteration,
              history,
              options.folderLayoutApply,
              folderLayoutApplied,
              options.templateAgent !== undefined,
              templateAgentResults,
            ),
          );
        } catch (error) {
          writeJson(response, 500, {
            error:
              error instanceof Error
                ? error.message
                : 'review regeneration failed',
          });
        } finally {
          regenerationRunning = false;
        }
      })();
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/decisions') {
      void (async () => {
        try {
          if (
            !request.headers['content-type']
              ?.toLowerCase()
              .startsWith('application/json')
          ) {
            throw new Error('review: decisions require application/json.');
          }
          const decision = await readJson(request);
          if (!isDecision(decision)) {
            throw new Error('review: expected a shape and a verdict.');
          }
          if (decision.agentReview !== undefined) {
            throw new Error(
              'review: agent authorship is assigned by the server.',
            );
          }
          if (!REVIEW_VERDICTS.has(decision.verdict)) {
            throw new Error(`review: unknown verdict '${decision.verdict}'.`);
          }
          if (
            decision.verdict === 'rejected' &&
            (decision.note === undefined || decision.note.trim().length === 0)
          ) {
            throw new Error('review: rejected decisions require a reason.');
          }
          if (
            decision.verdict === 'retire' &&
            (!decision.retirementReason || !decision.note?.trim())
          ) {
            throw new Error(
              'review: retired obligations require a reason and a comment.',
            );
          }
          if (decision.verdict === 'ok-with-note' && !decision.note?.trim()) {
            throw new Error(
              'review: Accept with note requires a non-empty comment.',
            );
          }
          if (options.refreshCards) cards = [...(await options.refreshCards())];
          const card = cards.find(
            (candidate) =>
              candidate.shape === decision.shape &&
              (decision.id === undefined || candidate.id === decision.id),
          );
          if (!card) {
            throw new Error('review: that diff cluster no longer exists.');
          }
          if (options.cards && decision.revision === undefined) {
            throw new Error('review: a card revision is required.');
          }
          if (
            decision.revision !== undefined &&
            decision.revision !== card.revision
          ) {
            writeJson(response, 409, {
              error: 'review: that card changed; reload it before deciding.',
            });
            return;
          }
          if (card.kind === 'removal' && decision.verdict !== 'retire') {
            throw new Error('review: a removed obligation requires Retire.');
          }
          if (card.kind !== 'removal' && decision.verdict === 'retire') {
            throw new Error(
              'review: Retire only applies to removed obligations.',
            );
          }
          const stray = findingsOutsideCard(card, decision.findings ?? []);
          if (stray.length > 0) {
            throw new Error(
              `review: ${stray.join(', ')} ${stray.length === 1 ? 'is' : 'are'} not attested by this subject. File the remark on the card that covers it.`,
            );
          }
          const refreshed = await options.onDecision?.(decision);
          if (refreshed) cards = [...refreshed];
          else if (
            decision.verdict !== 'rejected' &&
            decision.verdict !== 'blocked'
          ) {
            cards = cards.filter(
              (candidate) => candidate.shape !== decision.shape,
            );
          }
          if (SESSION_ACCEPTED_VERDICTS.has(decision.verdict)) {
            history = [...history, { card, decision }];
          }
          writeJson(
            response,
            200,
            queueValue(
              cards,
              model,
              options.regenerate ? { previousDecisions } : undefined,
              options.iteration,
              history,
              options.folderLayoutApply,
              folderLayoutApplied,
              options.templateAgent !== undefined,
              templateAgentResults,
            ),
          );
        } catch (error) {
          writeJson(response, 400, {
            error: error instanceof Error ? error.message : 'bad request',
          });
        }
      })();
      return;
    }

    if (
      request.method === 'POST' &&
      url.pathname === '/api/folder-layout/apply'
    ) {
      void (async () => {
        if (!options.folderLayoutApply) {
          writeJson(response, 404, {
            error: 'review: Git folder-layout application is not configured.',
          });
          return;
        }
        if (folderLayoutApplying) {
          writeJson(response, 409, {
            error: 'review: folder-layout application is already running.',
          });
          return;
        }
        if (
          !history.some(
            (entry) =>
              entry.card.kind === 'folder-layout' &&
              (entry.decision.verdict === 'ok' ||
                entry.decision.verdict === 'ok-with-note'),
          )
        ) {
          writeJson(response, 409, {
            error:
              'review: accept the folder-layout proposal before applying it.',
          });
          return;
        }
        if (folderLayoutApplied) {
          writeJson(response, 409, {
            error: 'review: this folder-layout proposal was already applied.',
          });
          return;
        }
        folderLayoutApplying = true;
        try {
          await options.folderLayoutApply.run();
          folderLayoutApplied = true;
          writeJson(
            response,
            200,
            queueValue(
              cards,
              model,
              options.regenerate ? { previousDecisions } : undefined,
              options.iteration,
              history,
              options.folderLayoutApply,
              folderLayoutApplied,
              options.templateAgent !== undefined,
              templateAgentResults,
            ),
          );
        } catch (error) {
          writeJson(response, 500, {
            error:
              error instanceof Error
                ? error.message
                : 'Git folder-layout application failed.',
          });
        } finally {
          folderLayoutApplying = false;
        }
      })();
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/decisions/reopen') {
      void (async () => {
        try {
          if (
            !request.headers['content-type']
              ?.toLowerCase()
              .startsWith('application/json')
          ) {
            throw new Error('review: reopening requires application/json.');
          }
          const requestBody = await readJson(request);
          if (!isReopenRequest(requestBody)) {
            throw new Error('review: expected a decision to reopen.');
          }
          const historyIndex = history.findIndex(
            ({ decision }) =>
              decision.shape === requestBody.shape &&
              (requestBody.id === undefined || decision.id === requestBody.id),
          );
          if (historyIndex < 0) {
            throw new Error('review: that session decision no longer exists.');
          }
          const entry = history[historyIndex];
          if (!entry)
            throw new Error('review: that session decision is invalid.');
          if (folderLayoutApplied && entry.card.kind === 'folder-layout') {
            throw new Error(
              'review: an applied folder layout cannot be reopened in this session.',
            );
          }
          const reopened = await options.onReopen?.(entry);
          if (reopened !== undefined) cards = [...reopened];
          else cards = [entry.card, ...cards];
          history = history.filter((_, index) => index !== historyIndex);
          writeJson(
            response,
            200,
            queueValue(
              cards,
              model,
              options.regenerate ? { previousDecisions } : undefined,
              options.iteration,
              history,
              options.folderLayoutApply,
              folderLayoutApplied,
              options.templateAgent !== undefined,
              templateAgentResults,
            ),
          );
        } catch (error) {
          writeJson(response, 400, {
            error: error instanceof Error ? error.message : 'bad request',
          });
        }
      })();
      return;
    }

    if (
      request.method === 'POST' &&
      url.pathname === '/api/iteration-handoff'
    ) {
      void (async () => {
        if (!options.iteration) {
          writeJson(response, 404, {
            error:
              'review: iteration handoff is not configured for this session.',
          });
          return;
        }
        try {
          if (options.refreshCards) cards = [...(await options.refreshCards())];
          const handoff = await writeReviewIterationHandoff(
            cards,
            options.iteration,
          );
          writeJson(response, 200, handoff);
        } catch (error) {
          writeJson(response, 500, {
            error:
              error instanceof Error
                ? error.message
                : 'review iteration handoff failed',
          });
        }
      })();
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/close-review') {
      void (async () => {
        if (!options.iteration) {
          writeJson(response, 404, {
            error:
              'review: iteration handoff is not configured for this session.',
          });
          return;
        }
        if (closing) {
          writeJson(response, 409, {
            error: 'review: the review application is already closing.',
          });
          return;
        }
        closing = true;
        try {
          if (options.refreshCards) cards = [...(await options.refreshCards())];
          const handoff = await writeReviewIterationHandoff(
            cards,
            options.iteration,
          );
          writeJson(response, 200, {
            closed: true,
            rejectedCards: handoff.rejectedCards,
            promptPath: handoff.promptPath,
          } satisfies ReviewCloseResponse);
          // Let the response reach the browser before tearing down the server.
          await new Promise<void>((resolve) => setImmediate(resolve));
          await options.onClose?.(handoff);
          await stopServer.current?.();
        } catch (error) {
          closing = false;
          if (!response.headersSent) {
            writeJson(response, 500, {
              error:
                error instanceof Error ? error.message : 'review close failed',
            });
          }
        }
      })();
      return;
    }

    // An empty, same-origin document for the replay frame to rest on when a
    // card has no snapshot. `about:blank` is refused by the DOM security rules
    // and the refusal breaks the render; a relative path is allowed, cheap,
    // and visible in the network panel for what it is.
    if (request.method === 'GET' && url.pathname === '/api/blank') {
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=31536000, immutable',
        'content-security-policy': "script-src 'none'; object-src 'none'",
      });
      response.end(
        '<!doctype html><meta charset="utf-8"><title>No frozen page</title>',
      );
      return;
    }

    const digestPrefix = '/api/digest/';
    if (request.method === 'GET' && url.pathname.startsWith(digestPrefix)) {
      void (async () => {
        const hash = decodeURIComponent(
          url.pathname.slice(digestPrefix.length),
        );
        if (!/^[a-f0-9]{32}$/.test(hash)) {
          response.writeHead(400).end();
          return;
        }
        const digest = await options.digestFor?.(hash);
        if (digest === undefined) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=31536000, immutable',
        });
        response.end(digest);
      })();
      return;
    }

    const snapshotPrefix = '/api/snapshot/';
    if (request.method === 'GET' && url.pathname.startsWith(snapshotPrefix)) {
      void (async () => {
        const hash = decodeURIComponent(
          url.pathname.slice(snapshotPrefix.length),
        );
        if (!/^[a-f0-9]{32}$/.test(hash)) {
          response.writeHead(400).end();
          return;
        }
        const html = await options.snapshotFor?.(hash);
        if (html === undefined) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=31536000, immutable',
          // The document has no script of its own; this makes sure the browser
          // will not run one if a snapshot ever grows one by accident.
          'content-security-policy': "script-src 'none'; object-src 'none'",
        });
        response.end(html);
      })();
      return;
    }

    const evidencePrefix = '/api/evidence/';
    if (request.method === 'GET' && url.pathname.startsWith(evidencePrefix)) {
      void (async () => {
        const hash = decodeURIComponent(
          url.pathname.slice(evidencePrefix.length),
        );
        if (!/^[a-f0-9]{32}$/.test(hash)) {
          response.writeHead(400).end();
          return;
        }
        const bytes = await options.imageFor?.(hash);
        if (!bytes) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, {
          'content-type': 'image/png',
          'cache-control': 'public, max-age=31536000, immutable',
        });
        response.end(Buffer.from(bytes));
      })();
      return;
    }

    vite.middlewares(request, response, (error: unknown) => {
      if (error) {
        response.writeHead(500, {
          'content-type': 'text/plain; charset=utf-8',
        });
        response.end(
          error instanceof Error ? error.message : 'review app error',
        );
        return;
      }
      response.writeHead(404).end();
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    await vite.close();
    throw error;
  }
  const address = server.address();
  const listeningPort =
    typeof address === 'object' && address !== null ? address.port : port;
  let stopped = false;
  const close = async () => {
    if (stopped) return;
    stopped = true;
    await vite.close();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  };
  stopServer.current = close;
  return {
    url: `http://127.0.0.1:${listeningPort}`,
    server,
    close,
  };
}
