/**
 * What an AI needs to resume a recorded session, read from the archive alone:
 * the story up to a point, the state at that point, and hints on what the
 * point depends on (who was signed in, which entities the screen shows). No
 * application declaration is involved; hints are evidence, the AI decides.
 */

type Event = Readonly<Record<string, unknown>>;

export type ResumeArchive = Readonly<{
  events: readonly Event[];
  startUrl?: string;
  participants?: readonly Readonly<Record<string, unknown>>[];
}>;

export type ResumePointOptions = Readonly<{
  /** The point is just before this event; the end of the session when omitted. */
  beforeSequence?: number;
  /** One archived tab; every tab when omitted. */
  participantId?: string;
}>;

export type ResumeStoryStep = Readonly<{
  sequence: number;
  elapsedMs: number;
  participantId?: string;
  kind: 'interaction' | 'invocation' | 'call' | 'route' | 'error';
  label: string;
  detail?: Readonly<Record<string, unknown>>;
}>;

export type ResumeStory = Readonly<{
  participants: readonly string[];
  steps: readonly ResumeStoryStep[];
  /** Steps left out beyond `limit`, the oldest first. */
  omitted: number;
}>;

export type ResumeTarget = Readonly<{
  beforeSequence?: number;
  route?: string;
  /** Last known value of each primitive, by its address without ordinals. */
  primitives: Readonly<Record<string, unknown>>;
  storageKeys: readonly string[];
  pendingTasks: readonly Readonly<Record<string, unknown>>[];
  /** Calls started and not answered at the point. */
  inFlight: readonly string[];
}>;

export type ResumeIdentityHint = Readonly<{
  role: string;
  id?: string;
  name?: string;
  email?: string;
  /** Where it was read: a call name or a primitive address. */
  source: string;
  sequence: number;
}>;

export type ResumePrerequisites = Readonly<{
  /** Latest first. The first one is the most likely identity at the point. */
  identities: readonly ResumeIdentityHint[];
  session: Readonly<{
    /** `true` when a value holding a token is still set at the point. */
    open: boolean | 'unknown';
    evidence: string;
    /**
     * The condition for `app.handoff` that holds once the live app is signed
     * in again: the recorded token is masked, so only a real one counts.
     */
    signedInWhen?: Readonly<{ address: string; path: string; unmasked: true }>;
  }>;
  /** Route parameters and ids shown by the state at the point. */
  entities: readonly Readonly<{ kind: string; id: string; source: string }>[];
  /** Calls that wrote to the backend before the point (the AI may redo them). */
  writes: readonly Readonly<{
    sequence: number;
    call: string;
    status?: number;
  }>[];
  pendingTasks: readonly Readonly<Record<string, unknown>>[];
  /**
   * Probes ready for `checkpoint.save`: a recorded read that answered who was
   * signed in, sent again with the live token. A point whose session expired
   * then fails its probe instead of passing a bare page load.
   */
  probes: readonly ResumeProbeHint[];
}>;

export type ResumeProbeHint = Readonly<{
  method: string;
  url: string;
  headers?: Readonly<Record<string, string>>;
  body?: unknown;
  expect: Readonly<{ status?: number; match?: readonly string[] }>;
  /** The recorded call it comes from, and what it proves. */
  from: string;
  proves: string;
}>;

export type ResumeRecordedCall = Readonly<{
  sequence: number;
  call: string;
  request: Readonly<{
    method: string;
    url: string;
    headers?: unknown;
    body?: unknown;
  }>;
  response?: Readonly<{ status?: number; body?: unknown }>;
}>;

const SIGN_OUT_CALL = /(?:logout|log.?out|sign.?out)/i;
const TOKEN_KEY = /token|session/i;
const VALUE_LIMIT = 600;

/** The archived steps up to the point, at the level a person would tell them. */
export function resumeStory(
  archive: ResumeArchive,
  options: ResumePointOptions & Readonly<{ limit?: number }> = {},
): ResumeStory {
  const events = eventsUntil(archive, options);
  const calls = callsOf(events);
  const effects = gestureEffects(events);
  const steps: ResumeStoryStep[] = [];
  // Calls already told since the last gesture or route change: a poll that
  // answers the same way again is counted on its first step, not repeated.
  let sinceLastGesture = new Map<string, number>();
  const push = (step: ResumeStoryStep): void => {
    if (step.kind !== 'call') sinceLastGesture = new Map();
    steps.push(step);
  };
  for (const event of events) {
    const base = {
      sequence: num(event['sequence']),
      elapsedMs: elapsedOf(event),
      ...(typeof event['participantId'] === 'string'
        ? { participantId: event['participantId'] }
        : {}),
    };
    const kind = event['kind'];
    const name = typeof event['name'] === 'string' ? event['name'] : '';
    const payload = record(event['payload']);
    if (kind === 'dom') {
      push({
        ...base,
        kind: 'interaction',
        ...interactionOf(event, name, payload, effects),
      });
    } else if (kind === 'craft' && event['phase'] === 'started') {
      const invocation = record(payload['replayInvocation']);
      if (typeof invocation['address'] !== 'string') continue;
      push({
        ...base,
        kind: 'invocation',
        label: invocation['address'],
        detail: {
          args: invocation['args'] ?? [],
          // Called by another invocation: replaying the first one redoes it.
          ...(typeof invocation['parentOperationId'] === 'string'
            ? { nested: true }
            : {}),
        },
      });
    } else if (kind === 'http' && event['phase'] === 'started') {
      const call = calls.get(event);
      if (!call) continue;
      const key = `${call.name} ${call.status ?? ''}`;
      const told = sinceLastGesture.get(key);
      const first = told === undefined ? undefined : steps[told];
      if (told !== undefined && first) {
        const repeated = Number(first.detail?.['repeated'] ?? 1) + 1;
        steps[told] = {
          ...first,
          detail: { ...first.detail, repeated, lastSequence: base.sequence },
        };
        continue;
      }
      sinceLastGesture.set(key, steps.length);
      push({
        ...base,
        kind: 'call',
        label: call.name,
        ...(call.status === undefined
          ? {}
          : { detail: { status: call.status } }),
      });
    } else if (kind === 'route-activation' && event['phase'] === 'succeeded') {
      push({ ...base, kind: 'route', label: `/${name}` });
    } else if (kind === 'error' || (kind === 'exception' && name)) {
      push({
        ...base,
        kind: 'error',
        label: name || String(payload['message'] ?? 'error'),
      });
    }
  }
  const limit = options.limit ?? 200;
  const omitted = Math.max(0, steps.length - limit);
  return {
    participants: [
      ...new Set(
        events.flatMap((event) =>
          typeof event['participantId'] === 'string'
            ? [event['participantId']]
            : [],
        ),
      ),
    ],
    steps: steps.slice(omitted),
    omitted,
  };
}

type GestureEffect = {
  via?: string;
  args?: readonly unknown[];
  navigatesTo?: string;
  /** Values of the route parameters the navigation filled. */
  routeValues?: readonly string[];
};

const SUBJECT_KEY = /^(?:id|key|slug|track)$|(?:Id|_id|Key|Slug)$/;
const SUBJECT_LIMIT = 3;
const SUBJECT_LENGTH = 40;

/**
 * What each gesture caused, by tab and correlation: its first own invocation
 * (not one another invocation made) and the route it navigated to.
 */
function gestureEffects(events: readonly Event[]): Map<string, GestureEffect> {
  const effects = new Map<string, GestureEffect>();
  const routePaths = new Map<string, string>();
  for (const event of events) {
    const payload = record(event['payload']);
    if (
      event['kind'] === 'route-activation' &&
      event['phase'] === 'succeeded' &&
      typeof payload['url'] === 'string' &&
      !routePaths.has(payload['url'])
    )
      routePaths.set(
        payload['url'],
        String(payload['routePath'] ?? event['name'] ?? ''),
      );
  }
  for (const event of events) {
    if (typeof event['correlationId'] !== 'string') continue;
    const key = `${String(event['participantId'] ?? '')}:${event['correlationId']}`;
    const effect = effects.get(key) ?? {};
    const payload = record(event['payload']);
    if (
      event['kind'] === 'craft' &&
      event['phase'] === 'started' &&
      effect.via === undefined
    ) {
      const invocation = record(payload['replayInvocation']);
      if (
        typeof invocation['address'] === 'string' &&
        invocation['parentOperationId'] === undefined
      ) {
        effect.via = invocation['address'];
        effect.args = Array.isArray(invocation['args'])
          ? invocation['args']
          : [];
      }
    } else if (
      event['kind'] === 'navigation' &&
      effect.navigatesTo === undefined &&
      typeof payload['url'] === 'string'
    ) {
      effect.navigatesTo = payload['url'];
    }
    effects.set(key, effect);
  }
  for (const effect of effects.values()) {
    const pattern = effect.navigatesTo
      ? routePaths.get(effect.navigatesTo)
      : undefined;
    if (!effect.navigatesTo || !pattern) continue;
    const actual = (
      routeOf(effect.navigatesTo).replace(/^\//, '').split(/[?#]/)[0] ?? ''
    ).split('/');
    effect.routeValues = pattern
      .replace(/^\//, '')
      .split('/')
      .flatMap((segment, index) =>
        segment.startsWith(':') && actual[index]
          ? [decodeSegment(actual[index])]
          : [],
      );
  }
  return effects;
}

/** A malformed escape keeps the raw segment instead of failing the whole story. */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * A click tells which item it acted on: the row the recorder knew (track key,
 * index, accessible name), else the ids its own invocation received, else the
 * route parameters it navigated to. `Page:button:add-product[croissant]:click`.
 */
function interactionOf(
  event: Event,
  name: string,
  payload: Record<string, unknown>,
  effects: ReadonlyMap<string, GestureEffect>,
): Pick<ResumeStoryStep, 'label' | 'detail'> {
  const value = payload['value'];
  const target = record(payload['target']);
  const track = scalarText(target['track'] ?? payload['track']);
  const index = target['index'] ?? payload['index'];
  const accessibleName = scalarText(
    target['name'] ?? payload['accessibleName'] ?? payload['text'],
  );
  const effect =
    typeof event['correlationId'] === 'string'
      ? effects.get(
          `${String(event['participantId'] ?? '')}:${event['correlationId']}`,
        )
      : undefined;
  // A gesture that only navigated names the item by the route it opened.
  const fromRoute =
    effect?.via === undefined
      ? (effect?.routeValues ?? []).filter((text) => !isMasked(text))
      : [];
  const shown = track
    ? [track]
    : effect?.args
      ? subjectOf(effect.args)
      : fromRoute.slice(0, SUBJECT_LIMIT);
  // Where the row sat in its list when recorded: not the position among the
  // control's instances that `act.match.index` means, so it stays out of `act`.
  const row = {
    ...(track ? { track } : {}),
    ...(typeof index === 'number' ? { index } : {}),
  };
  const act = actOf(name, payload, track);
  const detail = {
    ...(act ? { act } : {}),
    ...(value === undefined || value === null ? {} : { value }),
    ...(shown.length ? { interaction: name, subject: shown } : {}),
    ...(Object.keys(row).length ? { row } : {}),
    ...(accessibleName ? { name: accessibleName } : {}),
    ...(effect?.via && shown.length ? { via: effect.via } : {}),
    ...(!track && !effect?.args && fromRoute.length
      ? { navigatesTo: effect?.navigatesTo }
      : {}),
  };
  return {
    label: shown.length ? withSubject(name, shown) : name,
    ...(Object.keys(detail).length ? { detail } : {}),
  };
}

/**
 * The `act` that repeats a gesture on a named control, ready for `recipe.act`
 * or `page`: a click, a typed value (never a masked one) or a key. Other events
 * (focus, hover…) have none rather than becoming a click.
 */
function actOf(
  name: string,
  payload: Record<string, unknown>,
  track: string | undefined,
): Record<string, unknown> | undefined {
  const id = controlIdOf(name);
  if (!id) return undefined;
  const type =
    typeof payload['action'] === 'string'
      ? payload['action']
      : name.slice(name.lastIndexOf(':') + 1);
  const on = { id, ...(track ? { match: { track } } : {}) };
  const value = payload['value'];
  if (type === 'click') return on;
  if (
    (type === 'input' || type === 'change') &&
    (typeof value === 'number' ||
      typeof value === 'boolean' ||
      (typeof value === 'string' && !isMasked(value)))
  )
    return { ...on, fill: value };
  if (
    type === 'keydown' &&
    typeof payload['key'] === 'string' &&
    payload['key'] !== ''
  )
    return { ...on, press: payload['key'] };
  return undefined;
}

/**
 * The named control of `Component:role:control:event`, the id a recipe `act`
 * step and the `page` tool take; undefined for an unnamed element.
 */
function controlIdOf(name: string): string | undefined {
  const parts = name.split(':');
  return parts.length === 4 && parts[2] ? parts[2] : undefined;
}

/** Ids an invocation received: plain strings, and the id-like field of objects. */
function subjectOf(args: readonly unknown[]): string[] {
  const found: string[] = [];
  for (const arg of args) {
    const text =
      typeof arg === 'string'
        ? arg
        : Object.entries(record(arg))
            .filter(([key]) => SUBJECT_KEY.test(key))
            .map(([, child]) => scalarText(child))
            .find((child) => child !== undefined);
    if (text && !isMasked(text) && !found.includes(text)) found.push(text);
    if (found.length === SUBJECT_LIMIT) break;
  }
  return found.map((text) =>
    text.length > SUBJECT_LENGTH ? `${text.slice(0, SUBJECT_LENGTH)}…` : text,
  );
}

/** `Page:button:add` + `croissant` -> `Page:button:add[croissant]` before the event name. */
function withSubject(name: string, subject: readonly string[]): string {
  const cut = name.lastIndexOf(':');
  const tag = `[${subject.join(',')}]`;
  return cut > 0
    ? `${name.slice(0, cut)}${tag}${name.slice(cut)}`
    : `${name}${tag}`;
}

function scalarText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== ''
    ? value
    : typeof value === 'number'
      ? String(value)
      : undefined;
}

function isMasked(text: string): boolean {
  return text === '[REDACTED]' || text.startsWith('craft-ref:');
}

/** The state at the point, rebuilt the way the replay rebuilds it. */
export function resumeTarget(
  archive: ResumeArchive,
  options: ResumePointOptions = {},
): ResumeTarget {
  const events = eventsUntil(archive, options);
  const values = primitiveValues(events);
  const checkpoint = [...events].reverse().find(isCheckpoint);
  const checkpointPayload = record(checkpoint?.['payload']);
  const lastNavigation = [...events]
    .reverse()
    .find(
      (event) =>
        (event['kind'] === 'navigation' &&
          typeof record(event['payload'])['url'] === 'string') ||
        (event['kind'] === 'route-activation' &&
          event['phase'] === 'succeeded'),
    );
  const route =
    lastNavigation?.['kind'] === 'navigation'
      ? routeOf(String(record(lastNavigation['payload'])['url']))
      : lastNavigation
        ? `/${String(lastNavigation['name'] ?? '')}`
        : typeof record(checkpointPayload['route'])['url'] === 'string'
          ? routeOf(String(record(checkpointPayload['route'])['url']))
          : archive.startUrl
            ? routeOf(archive.startUrl)
            : undefined;
  const calls = callsOf(events);
  return {
    ...(options.beforeSequence === undefined
      ? {}
      : { beforeSequence: options.beforeSequence }),
    ...(route === undefined ? {} : { route }),
    primitives: Object.fromEntries(
      [...values].map(([address, entry]) => [address, summarize(entry.value)]),
    ),
    storageKeys: [...storageKeysOf(events)],
    pendingTasks: Array.isArray(checkpointPayload['pendingTasks'])
      ? (checkpointPayload['pendingTasks'] as unknown[]).map(record)
      : [],
    inFlight: [...calls.values()]
      .filter((call) => call.status === undefined && !call.failed)
      .map((call) => call.name),
  };
}

/** Hints on what the point depends on; each comes with where it was read. */
export function resumePrerequisites(
  archive: ResumeArchive,
  options: ResumePointOptions = {},
): ResumePrerequisites {
  const events = eventsUntil(archive, options);
  const calls = callsOf(events);
  const identities: ResumeIdentityHint[] = [];
  for (const call of calls.values()) {
    if (call.status !== undefined && call.status >= 400) continue;
    for (const identity of identitiesIn(call.responseBody))
      identities.push({
        ...identity,
        source: call.name,
        sequence: call.sequence,
      });
  }
  const values = primitiveValues(events);
  for (const [address, entry] of values)
    for (const identity of identitiesIn(entry.value))
      identities.push({
        ...identity,
        source: address,
        sequence: entry.sequence,
      });
  identities.sort((left, right) => right.sequence - left.sequence);

  const signOut = [...calls.values()]
    .filter((call) => SIGN_OUT_CALL.test(call.name))
    .at(-1);
  const holders = [...values].filter(([, entry]) => holdsToken(entry.value));
  const cleared = [...values].filter(
    ([address, entry]) => TOKEN_KEY.test(address) && entry.value === undefined,
  );
  const latestHolder = holders.sort((a, b) => b[1].sequence - a[1].sequence)[0];
  const latestClear = cleared.sort((a, b) => b[1].sequence - a[1].sequence)[0];
  const session: ResumePrerequisites['session'] =
    signOut && (!latestHolder || signOut.sequence > latestHolder[1].sequence)
      ? { open: false, evidence: `${signOut.name} appelé avant le point.` }
      : latestClear &&
          (!latestHolder || latestClear[1].sequence > latestHolder[1].sequence)
        ? { open: false, evidence: `${latestClear[0]} vidé avant le point.` }
        : latestHolder
          ? {
              open: true,
              evidence: `${latestHolder[0]} garde un jeton au point.`,
            }
          : { open: 'unknown', evidence: 'Aucune valeur portant un jeton.' };
  const holderPath = latestHolder
    ? tokenPath(latestHolder[1].value)
    : undefined;
  const sessionWithCondition: ResumePrerequisites['session'] =
    latestHolder && holderPath
      ? {
          ...session,
          signedInWhen: {
            address: latestHolder[0],
            path: holderPath,
            unmasked: true,
          },
        }
      : session;

  const target = resumeTarget(archive, options);
  const entities: ResumePrerequisites['entities'][number][] = [];
  const routeEvent = [...events]
    .reverse()
    .find(
      (event) =>
        event['kind'] === 'route-activation' && event['phase'] === 'succeeded',
    );
  if (routeEvent && target.route) {
    const pattern = String(routeEvent['name'] ?? '').split('/');
    const actual = (
      target.route.replace(/^\//, '').split(/[?#]/)[0] ?? ''
    ).split('/');
    pattern.forEach((segment, index) => {
      const value = actual[index];
      if (segment.startsWith(':') && value)
        entities.push({
          kind: segment.slice(1),
          id: decodeURIComponent(value),
          source: 'route',
        });
    });
  }
  for (const [address, entry] of values)
    for (const id of idsIn(entry.value).slice(0, 10))
      entities.push({ ...id, source: address });

  return {
    identities: dedupeIdentities(identities).slice(0, 10),
    session: sessionWithCondition,
    entities: dedupeEntities(entities).slice(0, 40),
    writes: [...calls.values()]
      .filter((call) => call.method !== 'GET')
      .map((call) => ({
        sequence: call.sequence,
        call: call.name,
        ...(call.status === undefined ? {} : { status: call.status }),
      })),
    pendingTasks: target.pendingTasks,
    probes: sessionWithCondition.signedInWhen
      ? sessionProbes([...calls.values()], sessionWithCondition.signedInWhen)
      : [],
  };
}

/** Headers a replayed call needs; credentials come from the live state instead. */
const PROBE_HEADER = /^(?:content-type|accept|x-craft-[a-z-]+)$/i;

/**
 * The latest successful read that sent a token and answered an identity,
 * rebuilt with the live token: `{{state <address> <path>}}`.
 */
function sessionProbes(
  calls: readonly Call[],
  signedIn: Readonly<{ address: string; path: string }>,
): ResumeProbeHint[] {
  const live = `{{state ${signedIn.address} ${signedIn.path}}}`;
  const reads = [...calls]
    .reverse()
    .filter(
      (call) =>
        !call.failed &&
        call.status !== undefined &&
        call.status < 300 &&
        call.method === 'GET' &&
        sendsCredential(call),
    );
  // Best: a read that answered who it was. Else any read the token opened.
  const whoAmI = reads.find(
    (call) => identitiesIn(call.responseBody).length > 0,
  );
  const call = whoAmI ?? reads[0];
  if (!call) return [];
  const role = whoAmI ? identitiesIn(whoAmI.responseBody)[0]?.role : undefined;
  let path = call.url;
  try {
    const url = new URL(call.url, 'http://recorded.invalid');
    path = `${url.pathname}${url.search}`;
  } catch {
    // A relative url is already a path.
  }
  const headers = Object.fromEntries([
    ...Object.entries(record(call.headers)).flatMap(([key, value]) =>
      PROBE_HEADER.test(key) && typeof value === 'string'
        ? [[key.toLowerCase(), value]]
        : [],
    ),
    ...(authorizationOf(call.headers) === undefined
      ? []
      : [['authorization', `Bearer ${live}`]]),
  ]);
  return [
    {
      method: call.method,
      url: path,
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(call.requestBody === undefined
        ? {}
        : { body: withLiveToken(call.requestBody, live) }),
      expect: {
        status: call.status,
        ...(role ? { match: [`"role":"${role}"`] } : {}),
      },
      from: call.name,
      proves: role
        ? `la session est ouverte avec le rôle ${role}`
        : 'le jeton de la session est accepté par le serveur',
    },
  ];
}

function authorizationOf(headers: unknown): string | undefined {
  const entry = Object.entries(record(headers)).find(([name]) =>
    /^authorization$/i.test(name),
  );
  return typeof entry?.[1] === 'string' ? entry[1] : undefined;
}

/** A call carries its credential in `Authorization`, or in a `token` of its body. */
function sendsCredential(call: Call): boolean {
  return (
    authorizationOf(call.headers) !== undefined || sendsToken(call.requestBody)
  );
}

function sendsToken(value: unknown, depth = 0): boolean {
  if (depth > 4) return false;
  return Object.entries(record(value)).some(
    ([key, child]) =>
      (/token/i.test(key) && typeof child === 'string') ||
      (typeof child === 'object' && sendsToken(child, depth + 1)),
  );
}

function withLiveToken(value: unknown, live: string): unknown {
  if (Array.isArray(value))
    return value.map((item) => withLiveToken(item, live));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      /token/i.test(key) && typeof child === 'string'
        ? live
        : withLiveToken(child, live),
    ]),
  );
}

/** One recorded request and its answer: by sequence, or the nth call of a name. */
export function resumeRecordedCall(
  archive: ResumeArchive,
  query: Readonly<{ sequence?: number; call?: string; occurrence?: number }>,
): ResumeRecordedCall | undefined {
  const calls = [...callsOf([...archive.events].sort(bySequence)).values()];
  const matches =
    query.sequence !== undefined
      ? calls.filter((call) => call.sequence === query.sequence)
      : calls.filter((call) => call.name === query.call);
  const call = matches[query.occurrence ?? matches.length - 1];
  if (!call) return undefined;
  return {
    sequence: call.sequence,
    call: call.name,
    request: {
      method: call.method,
      url: call.url,
      ...(call.headers === undefined ? {} : { headers: call.headers }),
      ...(call.requestBody === undefined ? {} : { body: call.requestBody }),
    },
    ...(call.status === undefined && call.responseBody === undefined
      ? {}
      : {
          response: {
            ...(call.status === undefined ? {} : { status: call.status }),
            ...(call.responseBody === undefined
              ? {}
              : { body: call.responseBody }),
          },
        }),
  };
}

type Call = {
  sequence: number;
  name: string;
  method: string;
  url: string;
  headers?: unknown;
  requestBody?: unknown;
  status?: number;
  responseBody?: unknown;
  failed?: boolean;
  /** Recorded by a `CraftHttpClient`: its answer is the decoded value itself. */
  decoded?: boolean;
};

/**
 * Every recorded call, in story order. Operation ids restart with each page
 * load, so an answer belongs to the latest start that carries its id.
 */
function callsOf(events: readonly Event[]): Map<Event, Call> {
  const calls = new Map<Event, Call>();
  const open = new Map<string, Call>();
  for (const event of events) {
    if (event['kind'] !== 'http' || typeof event['operationId'] !== 'string')
      continue;
    const key = callKey(event);
    if (event['phase'] === 'started') {
      const payload = record(event['payload']);
      const method = String(
        payload['method'] ??
          event['name'] ??
          (payload['body'] === undefined ? 'GET' : 'POST'),
      ).toUpperCase();
      const url = String(payload['url'] ?? '');
      // A `CraftHttpClient` records its request context (`payload` is the body
      // it sends) and what it handed the app; a recorded fetch, a `body` and a
      // `{ status, body }` answer.
      const decoded = payload['source'] === 'craft-http-client';
      const requestBody = decodeJson(
        decoded ? payload['payload'] : payload['body'],
      );
      const call: Call = {
        sequence: num(event['sequence']),
        name: callName(method, url),
        method,
        url,
        ...(decoded ? { decoded } : {}),
        ...(payload['headers'] === undefined
          ? {}
          : { headers: payload['headers'] }),
        ...(requestBody === undefined ? {} : { requestBody }),
      };
      calls.set(event, call);
      open.set(key, call);
      continue;
    }
    const call = open.get(key);
    if (!call) continue;
    open.delete(key);
    const response = record(event['response']);
    if (call.decoded) {
      if (event['response'] !== undefined)
        call.responseBody = decodeJson(event['response']);
    } else {
      if (typeof response['status'] === 'number')
        call.status = response['status'];
      if ('body' in response) call.responseBody = decodeJson(response['body']);
    }
    if (event['phase'] === 'failed') call.failed = true;
  }
  return calls;
}

/** A call is identified by its tab and its operation. */
function callKey(event: Event): string {
  return `${String(event['participantId'] ?? '')}:${String(event['operationId'])}`;
}

/** A call is named `METHOD /path`. */
function callName(method: string, url: string): string {
  let path = url;
  try {
    path = new URL(url, 'http://craft.invalid').pathname;
  } catch {
    // Keep the archived text.
  }
  return `${method} ${path}`;
}

type PrimitiveValue = { value: unknown; sequence: number };

/** Checkpoint primitives, then every later change; a change to undefined clears. */
function primitiveValues(
  events: readonly Event[],
): Map<string, PrimitiveValue> {
  const values = new Map<string, PrimitiveValue>();
  const set = (address: string, value: unknown, sequence: number) =>
    values.set(ordinalFree(address), { value, sequence });
  for (const event of events) {
    const sequence = num(event['sequence']);
    if (isCheckpoint(event)) {
      for (const [address, value] of Object.entries(
        record(record(event['payload'])['primitives']),
      ))
        set(address, value, sequence);
      continue;
    }
    if (event['kind'] !== 'primitive') continue;
    const state = record(event['state']);
    const changed = record(event['payload'])['address'];
    if (event['name'] === 'primitive-change' && typeof changed === 'string') {
      set(changed, state[changed], sequence);
      continue;
    }
    for (const [address, value] of Object.entries(state))
      set(address, value, sequence);
  }
  return values;
}

function storageKeysOf(events: readonly Event[]): Set<string> {
  const keys = new Set<string>();
  for (const event of events) {
    if (event['kind'] !== 'storage') continue;
    const payload = record(event['payload']);
    const entries = Array.isArray(payload['entries'])
      ? payload['entries']
      : [payload];
    for (const entry of entries) {
      const key = record(entry)['key'];
      if (typeof key === 'string') keys.add(key);
    }
  }
  return keys;
}

function identitiesIn(
  value: unknown,
  depth = 0,
): Omit<ResumeIdentityHint, 'source' | 'sequence'>[] {
  if (depth > 4) return [];
  if (Array.isArray(value))
    return value.length > 3
      ? []
      : value.flatMap((item) => identitiesIn(item, depth + 1));
  const object = record(value);
  const found: Omit<ResumeIdentityHint, 'source' | 'sequence'>[] = [];
  if (typeof object['role'] === 'string') {
    const text = (key: string) =>
      typeof object[key] === 'string' || typeof object[key] === 'number'
        ? String(object[key])
        : undefined;
    const id = text('id') ?? text('userId') ?? text('username');
    const name = text('name');
    const email = text('email');
    found.push({
      role: object['role'],
      ...(id === undefined ? {} : { id }),
      ...(name === undefined ? {} : { name }),
      ...(email === undefined ? {} : { email }),
    });
  }
  for (const [key, child] of Object.entries(object))
    if (key !== 'role' && typeof child === 'object')
      found.push(...identitiesIn(child, depth + 1));
  return found;
}

function dedupeIdentities(
  identities: readonly ResumeIdentityHint[],
): ResumeIdentityHint[] {
  const seen = new Set<string>();
  return identities.filter((identity) => {
    const key = `${identity.role}\0${identity.id ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function holdsToken(value: unknown, depth = 0): boolean {
  if (depth > 3) return false;
  return Object.entries(record(value)).some(
    ([key, child]) =>
      (/token/i.test(key) && typeof child === 'string' && child.length > 0) ||
      (typeof child === 'object' && holdsToken(child, depth + 1)),
  );
}

/** The dot path of the first token-like field, where `holdsToken` found one. */
function tokenPath(value: unknown, depth = 0): string | undefined {
  if (depth > 3) return undefined;
  for (const [key, child] of Object.entries(record(value))) {
    if (/token/i.test(key) && typeof child === 'string' && child.length > 0)
      return key;
    if (typeof child === 'object') {
      const nested = tokenPath(child, depth + 1);
      if (nested) return `${key}.${nested}`;
    }
  }
  return undefined;
}

/** One entity per kind and id: the first place it was seen is enough. */
function dedupeEntities<T extends Readonly<{ kind: string; id: string }>>(
  entities: readonly T[],
): T[] {
  const seen = new Set<string>();
  return entities.filter((entity) => {
    const key = `${entity.kind}:${entity.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function idsIn(value: unknown, depth = 0): { kind: string; id: string }[] {
  if (depth > 3) return [];
  if (Array.isArray(value))
    return value.slice(0, 5).flatMap((item) => idsIn(item, depth + 1));
  return Object.entries(record(value)).flatMap(([key, child]) => {
    if (
      (key === 'id' || /Id$/.test(key)) &&
      (typeof child === 'string' || typeof child === 'number') &&
      !String(child).startsWith('craft-ref:')
    )
      return [
        { kind: key === 'id' ? 'id' : key.slice(0, -2), id: String(child) },
      ];
    return typeof child === 'object' ? idsIn(child, depth + 1) : [];
  });
}

function summarize(value: unknown): unknown {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    return '[non sérialisable]';
  }
  if (text === undefined || text.length <= VALUE_LIMIT) return value;
  return `${text.slice(0, VALUE_LIMIT)}… (${text.length} caractères)`;
}

function eventsUntil(
  archive: ResumeArchive,
  options: ResumePointOptions,
): Event[] {
  return [...archive.events]
    .filter(
      (event) =>
        (options.beforeSequence === undefined ||
          num(event['sequence']) < options.beforeSequence) &&
        (options.participantId === undefined ||
          event['participantId'] === options.participantId),
    )
    .sort(bySequence);
}

function isCheckpoint(event: Event | undefined): boolean {
  return (
    event?.['kind'] === 'snapshot' && event['name'] === 'replay-checkpoint'
  );
}

function routeOf(url: string): string {
  try {
    const parsed = new URL(url, 'http://craft.invalid');
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url;
  }
}

function ordinalFree(address: string): string {
  return address
    .split(' / ')
    .map((part) => part.replace(/#\d+$/, ''))
    .join(' / ');
}

function decodeJson(value: unknown): unknown {
  let current = value;
  for (let depth = 0; depth < 3 && typeof current === 'string'; depth += 1) {
    const text = current.trim();
    if (!/^[[{"]/.test(text)) break;
    try {
      current = JSON.parse(text) as unknown;
    } catch {
      break;
    }
  }
  return current;
}

function elapsedOf(event: Event): number {
  return num(event['globalElapsedMs'] ?? event['elapsedMs']);
}

function bySequence(left: Event, right: Event): number {
  return num(left['sequence']) - num(right['sequence']);
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
