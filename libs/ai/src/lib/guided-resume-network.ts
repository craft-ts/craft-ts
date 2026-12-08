import { craftException, type CraftHttpTraceContext } from '@craft-ts/core';
import { ɵinstallCraftHttpResumeBarrier } from '@craft-ts/core/internal';

export type GuidedResumeMockCase =
  | Readonly<{
      id: string;
      kind: 'success';
      response?: unknown;
      /** Resolved against the connected application's catalog before a run. */
      scenario?: Readonly<{
        operationId: string;
        scenarioId: string;
        catalogVersion: string;
      }>;
      /** Select cases for subsequent calls after this response is returned. */
      nextChoices?: Readonly<Record<string, string>>;
    }>
  | Readonly<{
      id: string;
      kind: 'exception';
      tag: string;
      scope?: string;
      payload?: unknown;
    }>
  | Readonly<{ id: string; kind: 'failure'; message: string }>;

export type GuidedResumeMockEndpoint = Readonly<{
  /** Server-function id or exact `METHOD URL` for a Craft HTTP client call. */
  call: string;
  defaultCaseId?: string;
  cases: readonly GuidedResumeMockCase[];
}>;

export type GuidedResumeNetwork = Readonly<{
  mode: 'functional' | 'mocked';
  mocks: readonly GuidedResumeMockEndpoint[];
}>;

/**
 * Resolve application-owned scenario references before installing a mock
 * profile: a success scenario gives its encoded response, a business error its
 * tagged Craft exception (payload = the failure without its tag, as the server
 * sends it) and a transport failure its message.
 */
export async function resolveGuidedResumeScenarioReferences(
  network: GuidedResumeNetwork,
  origin: string,
  fetcher: typeof fetch = fetch,
): Promise<GuidedResumeNetwork> {
  if (network.mode !== 'mocked') return network;
  const mocks = await Promise.all(
    network.mocks.map(async (mock) => ({
      ...mock,
      cases: await Promise.all(
        mock.cases.map(async (candidate): Promise<GuidedResumeMockCase> => {
          if (candidate.kind !== 'success' || !candidate.scenario)
            return candidate;
          const { operationId, scenarioId, catalogVersion } =
            candidate.scenario;
          const query = new URLSearchParams({ operationId, scenarioId });
          const response = await fetcher(
            `${origin}/__craft/scenarios?${query}`,
          );
          const body = (await response.json()) as Record<string, unknown>;
          if (!response.ok)
            throw new Error(
              String(
                body['error'] ??
                  `Scénario ${operationId}/${scenarioId} introuvable.`,
              ),
            );
          if (
            typeof body['catalogVersion'] !== 'string' ||
            body['catalogVersion'] !== catalogVersion
          )
            throw new Error(
              `Référence périmée pour ${operationId}/${scenarioId} : le catalogue a changé. Rechercher le scénario à nouveau puis réparer la recette.`,
            );
          const failure = body['failure'];
          if (body['category'] !== 'success' && isRecord(failure)) {
            const { tag, ...payload } = failure;
            if (typeof tag === 'string' && tag !== '')
              return { id: candidate.id, kind: 'exception', tag, payload };
            if (typeof failure['message'] === 'string')
              return {
                id: candidate.id,
                kind: 'failure',
                message: failure['message'],
              };
          }
          if (
            body['category'] !== 'success' ||
            typeof body['response'] !== 'string'
          )
            throw new Error(
              `Le scénario ${operationId}/${scenarioId} ne fournit ni réponse de succès encodée ni échec { tag | message }.`,
            );
          return {
            ...candidate,
            response: body['response'],
            scenario: {
              operationId,
              scenarioId,
              catalogVersion: body['catalogVersion'],
            },
          };
        }),
      ),
    })),
  );
  return { ...network, mocks };
}

export type GuidedResumeMockResolution =
  | Readonly<{ active: false }>
  | Readonly<{ active: true; value: unknown }>
  | Readonly<{ active: true; error: Error }>;

let activeNetwork: GuidedResumeNetwork | undefined;
let activeChoices: Record<string, string> = {};
let restoreHttpBarrier: (() => void) | undefined;

/** Replace the current resume network mode. Mock mode always fails closed. */
export function setGuidedResumeNetwork(
  network: GuidedResumeNetwork | undefined,
  choices: Readonly<Record<string, string>> = {},
): void {
  restoreHttpBarrier?.();
  restoreHttpBarrier = undefined;
  activeNetwork = network?.mode === 'mocked' ? network : undefined;
  activeChoices = activeNetwork ? { ...choices } : {};
  if (!activeNetwork) return;

  restoreHttpBarrier = ɵinstallCraftHttpResumeBarrier({
    decide: (context) => {
      const resolution = resolveGuidedResumeMock(context);
      if (!resolution.active)
        return {
          kind: 'held',
          wait: Promise.reject(
            new Error('The mocked resume network is not configured.'),
          ),
        };
      if ('error' in resolution)
        return { kind: 'held', wait: Promise.reject(resolution.error) };
      return { kind: 'recorded', response: resolution.value };
    },
  });
}

/** True while the resumed tab must not let app HTTP calls reach a server. */
export function isGuidedResumeNetworkMocked(): boolean {
  return activeNetwork !== undefined;
}

/** Resolve a recipe's named mock for a Craft HTTP call or return a fail-closed error. */
export function resolveGuidedResumeMock(
  context: CraftHttpTraceContext,
): GuidedResumeMockResolution {
  const network = activeNetwork;
  if (!network) return { active: false };
  const payload = isRecord(context.payload) ? context.payload : undefined;
  const call =
    typeof payload?.['id'] === 'string'
      ? payload['id']
      : `${context.method.toUpperCase()} ${normalizeRequestUrl(context)}`;
  const endpoint = network.mocks.find(
    (mock) => mock.call === call || normalizeMockCall(mock.call) === call,
  );
  if (!endpoint)
    return {
      active: true,
      error: new Error(
        `Mode mocké : aucun jeu de données configuré pour l'appel ${call ?? `${context.method} ${context.url}`}. Aucune requête réelle n'a été envoyée.`,
      ),
    };
  const caseId = activeChoices[endpoint.call];
  const selected = endpoint.cases.find((candidate) => candidate.id === caseId);
  if (!selected)
    return {
      active: true,
      error: new Error(
        `Mode mocké : le cas ${caseId ?? '(aucun)'} n'existe pas pour ${endpoint.call}.`,
      ),
    };

  switch (selected.kind) {
    case 'success': {
      const response = selected.response;
      if (selected.nextChoices)
        Object.assign(activeChoices, selected.nextChoices);
      return { active: true, value: response };
    }
    case 'exception':
      return {
        active: true,
        value: craftException(
          {
            _tag: selected.tag,
            scope:
              selected.scope ??
              (normalizeMockCall(endpoint.call)
                ? 'HttpClient'
                : 'ServerFunction'),
            identifier: endpoint.call,
          },
          selected.payload,
        ),
      };
    case 'failure':
      return { active: true, error: new Error(selected.message) };
  }
}

export function resolveGuidedResumeServerFunctionMock(
  call: string,
  input: unknown,
): GuidedResumeMockResolution {
  return resolveGuidedResumeMock({
    method: 'POST',
    url: '/__server-functions',
    payload: { id: call, input },
  });
}

function normalizeRequestUrl(context: CraftHttpTraceContext): string {
  const url = new URL(context.url, location.origin);
  const params = context.params;
  const entries =
    params instanceof URLSearchParams
      ? [...params.entries()]
      : isRecord(params)
        ? Object.entries(params).flatMap(([key, value]) =>
            Array.isArray(value)
              ? value.map((item) => [key, String(item)] as const)
              : value === undefined || value === null
                ? []
                : [[key, String(value)] as const],
          )
        : [];
  for (const [key, value] of entries)
    if (!url.searchParams.has(key)) url.searchParams.append(key, value);
  url.searchParams.sort();
  return `${url.origin}${url.pathname}${url.search}`;
}

function normalizeMockCall(call: string): string | undefined {
  const separator = call.indexOf(' ');
  if (separator <= 0) return undefined;
  const method = call.slice(0, separator).toUpperCase();
  const target = call.slice(separator + 1);
  try {
    const url = new URL(target, location.origin);
    url.searchParams.sort();
    return `${method} ${url.origin}${url.pathname}${url.search}`;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
