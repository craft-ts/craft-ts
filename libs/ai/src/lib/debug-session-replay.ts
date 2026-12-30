import {
  activateCraftRandomRuntime,
  activateCraftTemporalRuntime,
  SeededCraftRandomRuntime,
  VirtualCraftTemporalRuntime,
  type CraftReplayTarget,
  isCraftReplayTransportEvent,
} from '@craft-ts/core';
import {
  type SendContextEvent,
  type SendContextReplayExport,
} from './send-context-session';
import {
  ɵresolveCraftReplayTarget,
  type ɵCraftReplayTemporalRuntime,
} from '@craft-ts/core/internal';
import { CRAFT_REPLAY_STATE_ATTRIBUTES } from '@craft-ts/style';
import {
  compareReplayScenarioValue,
  readReplayScenarioPath,
  type ReplayScenario,
  type ReplayScenarioTolerance,
  validateReplayScenario,
} from './debug-session-scenario';
import { createDebugSessionNativeControlReplayPresentation } from './debug-session-native-control-replay';
import { migrateDebugSessionExport } from './debug-session-format';
import { followReplayCivilDate, realDateNow } from './replay-civil-date';
export {
  supportsDebugSessionExportVersion,
  supportsDebugSessionReplayVersion,
} from './debug-session-format';
import {
  compileReplayPlan,
  executeReplayPlan,
  isRecordedNavigationStart,
  replayObservationSatisfied,
  type ReplayCommand,
  type ReplayPlan,
  type ReplayTargetResolver,
  validateReplaySnapshot,
} from './debug-session-orchestrator';
import {
  CRAFT_DEBUG_REPLAY_DATE_QUERY_PARAM,
  CRAFT_DEBUG_REPLAY_QUERY_PARAM,
} from './debug-session-replay-signals';

export type ReplayValidation =
  | Readonly<{
      ok: true;
      session: SendContextReplayExport;
    }>
  | Readonly<{ ok: false; error: string }>;

/** Parse the portable format without accepting partial or unknown versions. */
export function validateReplayExport(json: string): ReplayValidation {
  const validation = validateDebugSessionExport(json);
  if (!validation.ok) return validation;
  const stepError = validateReplaySteps(validation.session.events);
  if (stepError) return { ok: false, error: stepError };
  const invocationError = validateReplayInvocations(validation.session.events);
  if (invocationError) return { ok: false, error: invocationError };
  const httpIdentityError = validateConcurrentHttpReplayIdentity(
    validation.session.events,
  );
  if (httpIdentityError) return { ok: false, error: httpIdentityError };
  if (validation.session.truncated) {
    return {
      ok: false,
      error: 'This session is truncated or incomplete and cannot be replayed.',
    };
  }
  if (
    validation.session.clips.some(
      (clip) => isRecord(clip) && clip['truncated'] === true,
    )
  ) {
    return {
      ok: false,
      error: 'A recording clip was truncated; this session cannot be replayed.',
    };
  }
  return validation;
}

function validateReplayInvocations(
  events: readonly SendContextEvent[],
): string | undefined {
  const missingInvocation = events.find((event) => {
    if (event.kind !== 'craft' || event.phase !== 'started') return false;
    const payload = isRecord(event.payload) ? event.payload : undefined;
    return (
      typeof payload?.['host'] === 'string' &&
      payload['host'].startsWith('method:') &&
      !isReplayInvocationEvent(event) &&
      !events.some(
        (trigger) =>
          trigger.kind === 'gesture' &&
          trigger.phase === 'emitted' &&
          trigger.correlationId === event.correlationId &&
          trigger.sequence < event.sequence,
      )
    );
  });
  if (missingInvocation)
    return `L’appel Craft ${missingInvocation.sequence} ne contient pas les données nécessaires au rejeu par invocation. Enregistre une nouvelle session avec la capture des arguments activée.`;

  const unreplayableInvocation = events.find((event) => {
    if (event.kind !== 'craft' || event.phase !== 'started') return false;
    const payload = isRecord(event.payload) ? event.payload : undefined;
    if (
      typeof payload?.['host'] !== 'string' ||
      !payload['host'].startsWith('method:')
    )
      return false;
    const invocation = isRecord(payload['replayInvocation'])
      ? payload['replayInvocation']
      : undefined;
    return (
      Array.isArray(invocation?.['args']) &&
      invocation['args'].some(hasUnreplayableReplayArgument)
    );
  });
  if (unreplayableInvocation)
    return `L’appel Craft ${unreplayableInvocation.sequence} contient un argument non sérialisable ; la session reste inspectable, mais ce replay est refusé.`;
  return undefined;
}

function validateConcurrentHttpReplayIdentity(
  events: readonly SendContextEvent[],
): string | undefined {
  const requests = events.flatMap((started) => {
    if (
      started.kind !== 'http' ||
      started.phase !== 'started' ||
      !started.operationId ||
      !isRecord(started.payload) ||
      started.payload['source'] !== 'craft-http-client'
    )
      return [];
    const finished = events.find(
      (candidate) =>
        candidate.kind === 'http' &&
        candidate.operationId === started.operationId &&
        (candidate.phase === 'succeeded' || candidate.phase === 'failed'),
    );
    if (!finished || !isRecord(started.payload)) return [];
    const timeOf = (event: SendContextEvent) =>
      event.globalElapsedMs ?? event.elapsedMs ?? event.timestamp;
    return [
      {
        identity: stableJson({
          method: started.payload['method'],
          url: started.payload['url'],
          params: started.payload['params'],
          payload: started.payload['payload'],
        }),
        replayKey:
          typeof started.payload['replayKey'] === 'string'
            ? started.payload['replayKey']
            : undefined,
        startedAt: timeOf(started),
        finishedAt: timeOf(finished),
      },
    ];
  });
  const byIdentity = new Map<string, typeof requests>();
  for (const request of requests) {
    const group = byIdentity.get(request.identity) ?? [];
    group.push(request);
    byIdentity.set(request.identity, group);
  }
  for (const group of byIdentity.values()) {
    for (let first = 0; first < group.length; first += 1) {
      for (let second = first + 1; second < group.length; second += 1) {
        const left = group[first]!;
        const right = group[second]!;
        const overlap =
          left.startedAt < right.finishedAt &&
          right.startedAt < left.finishedAt;
        if (
          overlap &&
          (!left.replayKey ||
            !right.replayKey ||
            left.replayKey === right.replayKey)
        )
          return 'Two concurrent Craft HTTP requests have the same method, URL, parameters and body. Give each request a distinct replayKey before replaying this session.';
      }
    }
  }
  return undefined;
}

/** Parse a session for inspection, including retained data from truncated exports. */
export function validateDebugSessionExport(json: string): ReplayValidation {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, error: 'The pasted session is not valid JSON.' };
  }
  if (!isRecord(value))
    return { ok: false, error: 'The session must be a JSON object.' };
  if (value['format'] !== 'craft-debug-session') {
    return {
      ok: false,
      error: 'Cette session ne déclare pas le format craft-debug-session.',
    };
  }
  const normalized = migrateDebugSessionExport(value);
  if (!normalized.ok) return normalized;
  const normalizedValue = normalized.value as unknown as Record<
    string,
    unknown
  >;
  if (
    !Array.isArray(normalizedValue['events']) ||
    !Array.isArray(normalizedValue['clips']) ||
    typeof normalizedValue['truncated'] !== 'boolean'
  ) {
    return {
      ok: false,
      error: 'The session is incomplete and cannot be inspected.',
    };
  }
  if (
    typeof normalizedValue['startUrl'] !== 'string' ||
    typeof normalizedValue['exportedAt'] !== 'number'
  ) {
    return {
      ok: false,
      error: 'The session is missing its start URL or export timestamp.',
    };
  }
  if (
    normalizedValue['randomSeed'] !== undefined &&
    (!Number.isSafeInteger(normalizedValue['randomSeed']) ||
      (normalizedValue['randomSeed'] as number) < 0 ||
      (normalizedValue['randomSeed'] as number) > 0xffff_ffff)
  ) {
    return { ok: false, error: 'The recorded Craft random seed is invalid.' };
  }
  if (normalizedValue['viewport'] !== undefined) {
    const viewport = normalizedValue['viewport'];
    if (
      !isRecord(viewport) ||
      !Number.isSafeInteger(viewport['width']) ||
      !Number.isSafeInteger(viewport['height']) ||
      (viewport['width'] as number) < 1 ||
      (viewport['height'] as number) < 1 ||
      (viewport['width'] as number) > 16_384 ||
      (viewport['height'] as number) > 16_384
    ) {
      return { ok: false, error: 'The recorded viewport is invalid.' };
    }
  }
  if (
    normalizedValue['initialSnapshot'] !== undefined &&
    !isRecord(normalizedValue['initialSnapshot'])
  ) {
    return { ok: false, error: 'The initial primitive snapshot is invalid.' };
  }
  if (normalizedValue['snapshots'] !== undefined) {
    if (!Array.isArray(normalizedValue['snapshots']))
      return { ok: false, error: 'The replay snapshots are invalid.' };
    for (const snapshot of normalizedValue['snapshots']) {
      const validation = validateReplaySnapshot(snapshot);
      if (!validation.ok) return validation;
    }
  }
  const events = normalizedValue['events'];
  if (!events.every(isReplayEvent))
    return { ok: false, error: 'The session contains an invalid event.' };
  const validEvents = events as SendContextEvent[];
  const transportProgress = new Map<
    string,
    { sequence: number; elapsedMs: number; transportId: string; kind: string }
  >();
  for (const event of validEvents) {
    if (event.kind !== 'transport' || isNetworkCoverageFailureEvent(event))
      continue;
    const transportEvent = event.payload;
    if (!isCraftReplayTransportEvent(transportEvent))
      return {
        ok: false,
        error: `Transport event ${event.sequence} is invalid.`,
      };
    if (!transportEvent.replayable)
      return {
        ok: false,
        error: `Transport event ${event.sequence} cannot be replayed: ${transportEvent.reason ?? 'unsupported data'}.`,
      };
    const previous = transportProgress.get(transportEvent.instanceId);
    const eventElapsedMs = event.elapsedMs ?? transportEvent.elapsedMs;
    if (
      !Number.isFinite(eventElapsedMs) ||
      transportEvent.elapsedMs !== eventElapsedMs ||
      (previous &&
        (transportEvent.sequence <= previous.sequence ||
          eventElapsedMs < previous.elapsedMs)) ||
      (previous &&
        (transportEvent.transportId !== previous.transportId ||
          transportEvent.transport !== previous.kind))
    )
      return {
        ok: false,
        error: `Transport instance ${transportEvent.instanceId} has unordered or inconsistent events.`,
      };
    transportProgress.set(transportEvent.instanceId, {
      sequence: transportEvent.sequence,
      elapsedMs: eventElapsedMs,
      transportId: transportEvent.transportId,
      kind: transportEvent.transport,
    });
    if (
      transportEvent.data &&
      new TextEncoder().encode(JSON.stringify(transportEvent.data)).byteLength >
        1_048_576
    )
      return {
        ok: false,
        error: `Transport event ${event.sequence} exceeds the replay payload limit.`,
      };
  }
  const eventIds = new Set<string>();
  let previousSequence = 0;
  for (const event of validEvents) {
    if (
      !Number.isSafeInteger(event.sequence) ||
      event.sequence <= previousSequence ||
      eventIds.has(event.id)
    )
      return {
        ok: false,
        error: 'The session contains duplicate or unordered event identities.',
      };
    eventIds.add(event.id);
    previousSequence = event.sequence;
  }
  return {
    ok: true,
    session: normalizedValue as unknown as SendContextReplayExport,
  };
}

function validateReplaySteps(
  events: readonly SendContextEvent[],
): string | undefined {
  for (const event of events) {
    if (event.kind === 'pending') {
      const payload = isRecord(event.payload) ? event.payload : undefined;
      if (
        (event.phase !== 'started' &&
          event.phase !== 'succeeded' &&
          event.phase !== 'failed') ||
        !payload ||
        !event.operationId ||
        typeof payload['source'] !== 'string' ||
        typeof payload['boundaryId'] !== 'number' ||
        (payload['mode'] !== 'suspended' && payload['mode'] !== 'reloading') ||
        (event.phase === 'started'
          ? payload['transition'] !== 'visible' ||
            typeof payload['fallbackRendered'] !== 'boolean'
          : event.phase === 'succeeded'
            ? payload['transition'] !== 'settled'
            : payload['transition'] !== 'destroyed')
      )
        return `Pending transition event ${event.sequence} has an invalid operation identity or transition.`;
      continue;
    }
    if (event.kind === 'route-load') {
      const payload = isRecord(event.payload) ? event.payload : undefined;
      if (!payload)
        return `Route load event ${event.sequence} is missing its payload.`;
      if (
        event.phase !== 'started' &&
        event.phase !== 'succeeded' &&
        event.phase !== 'failed'
      )
        return `Route load event ${event.sequence} has an invalid event phase.`;
      if (payload['phase'] !== 'component' && payload['phase'] !== 'children')
        return `Route load event ${event.sequence} has an invalid load phase.`;
      if (
        typeof payload['routePath'] !== 'string' ||
        payload['routePath'].length > 2_048
      )
        return `Route load event ${event.sequence} has an invalid routePath (expected a string up to 2048 characters; the root route may be empty).`;
      if (typeof payload['targetUrl'] !== 'string')
        return `Route load event ${event.sequence} has an invalid targetUrl.`;
      if (!event.operationId)
        return `Route load event ${event.sequence} is missing its operationId.`;
      if (
        event.phase === 'started'
          ? payload['outcome'] !== undefined
          : payload['outcome'] !==
            (event.phase === 'succeeded' ? 'loaded' : 'error')
      )
        return `Route load event ${event.sequence} has an invalid outcome for phase "${event.phase}".`;
      continue;
    }
    if (event.kind === 'defer') {
      const payload = isRecord(event.payload) ? event.payload : undefined;
      if (
        (event.phase !== 'started' &&
          event.phase !== 'succeeded' &&
          event.phase !== 'failed') ||
        !payload ||
        typeof payload['targetId'] !== 'string' ||
        payload['targetId'].length === 0 ||
        payload['targetId'].length > 128
      )
        return `Deferred activation event ${event.sequence} has an invalid target identity.`;
      if (
        event.phase !== 'started' &&
        (typeof payload['activationEventId'] !== 'string' ||
          (payload['outcome'] !== 'loaded' && payload['outcome'] !== 'error'))
      )
        return `Deferred result event ${event.sequence} has an invalid outcome.`;
      continue;
    }
    if (event.phase !== 'emitted') continue;
    const payload = isRecord(event.payload) ? event.payload : undefined;
    if (event.kind === 'gesture') {
      const detail =
        payload && isRecord(payload['detail']) ? payload['detail'] : undefined;
      if (
        typeof payload?.['trigger'] !== 'string' ||
        payload['trigger'].length === 0 ||
        payload['trigger'].length > 64 ||
        !event.correlationId ||
        !isCraftReplayTarget(payload['replayTarget']) ||
        (payload['detail'] !== undefined && detail === undefined)
      )
        return `Gesture event ${event.sequence} has invalid trigger or target metadata.`;
    } else if (event.kind === 'dom' || event.kind === 'hover') {
      if (
        !payload ||
        typeof payload['selector'] !== 'string' ||
        payload['selector'].length === 0 ||
        payload['selector'].length > 2_048 ||
        !hasValidSelectorSyntax(payload['selector']) ||
        typeof payload['action'] !== 'string' ||
        payload['action'].length === 0 ||
        payload['action'].length > 64
      )
        return `Interaction event ${event.sequence} has an invalid selector or action.`;
      if (
        payload['replayTarget'] !== undefined &&
        !isCraftReplayTarget(payload['replayTarget'])
      )
        return `Interaction event ${event.sequence} has an invalid Craft target identity.`;
    } else if (event.kind === 'scroll') {
      if (
        !payload ||
        (payload['target'] === 'viewport'
          ? !isFiniteNumber(payload['scrollX']) ||
            !isFiniteNumber(payload['scrollY'])
          : payload['target'] === 'element'
            ? typeof payload['selector'] !== 'string' ||
              payload['selector'].length === 0 ||
              payload['selector'].length > 2_048 ||
              !hasValidSelectorSyntax(payload['selector']) ||
              !isFiniteNumber(payload['scrollLeft']) ||
              !isFiniteNumber(payload['scrollTop'])
            : true)
      )
        return `Scroll event ${event.sequence} has an invalid target or position.`;
    } else if (event.kind === 'viewport') {
      if (!payload || !isValidViewport(payload['width'], payload['height']))
        return `Viewport event ${event.sequence} has invalid dimensions.`;
    }
  }
  const deferActivations = events.filter(
    (event) => event.kind === 'defer' && event.phase === 'started',
  );
  for (const activation of deferActivations) {
    const activationPayload = isRecord(activation.payload)
      ? activation.payload
      : undefined;
    const results = events.filter((candidate) => {
      if (
        candidate.kind !== 'defer' ||
        (candidate.phase !== 'succeeded' && candidate.phase !== 'failed') ||
        !isRecord(candidate.payload)
      )
        return false;
      return candidate.payload['activationEventId'] === activation.id;
    });
    if (results.length !== 1)
      return `Deferred activation event ${activation.sequence} must have exactly one recorded result.`;
    const resultPayload = isRecord(results[0]!.payload)
      ? results[0]!.payload
      : undefined;
    if (
      resultPayload?.['targetId'] !== activationPayload?.['targetId'] ||
      (results[0]!.phase === 'succeeded') !==
        (resultPayload?.['outcome'] === 'loaded')
    )
      return `Deferred activation event ${activation.sequence} has an inconsistent recorded result.`;
  }
  return undefined;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasValidSelectorSyntax(selector: string): boolean {
  if (typeof document === 'undefined') return true;
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

function isValidViewport(width: unknown, height: unknown): boolean {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    (width as number) >= 1 &&
    (height as number) >= 1 &&
    (width as number) <= 16_384 &&
    (height as number) <= 16_384
  );
}

function safeQuerySelector(selector: string): Element | null {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

/**
 * The element a recorded selector names. The recorder cut a path at six
 * levels and anchored it to `body` all the same (`body > div…` for an element
 * under `craft-root`), a selector that never matches: it is read again as a
 * path under `body`, when that names a single element.
 */
function recordedSelectorMatch(selector: string): Element | null {
  const direct = safeQuerySelector(selector);
  if (direct || !selector.startsWith('body > ')) return direct;
  try {
    const matches = document.querySelectorAll(
      `body ${selector.slice('body > '.length)}`,
    );
    return matches.length === 1 ? (matches[0] ?? null) : null;
  } catch {
    return null;
  }
}

function isCraftReplayTarget(value: unknown): value is CraftReplayTarget {
  return (
    isRecord(value) &&
    typeof value['runtimeId'] === 'string' &&
    value['runtimeId'].length > 0 &&
    Array.isArray(value['componentPath']) &&
    value['componentPath'].length === 1 &&
    value['componentPath'].every(
      (segment) =>
        typeof segment === 'string' &&
        segment.length > 0 &&
        segment.length <= 128,
    ) &&
    (value['stability'] === undefined ||
      value['stability'] === 'stable' ||
      value['stability'] === 'unstable') &&
    Array.isArray(value['localTargetPath']) &&
    value['localTargetPath'].length <= 128 &&
    value['localTargetPath'].every(
      (segment) =>
        typeof segment === 'number' &&
        Number.isSafeInteger(segment) &&
        segment >= 0,
    ) &&
    (value['fallback'] === undefined ||
      (isRecord(value['fallback']) &&
        (value['fallback']['selector'] === undefined ||
          (typeof value['fallback']['selector'] === 'string' &&
            value['fallback']['selector'].length <= 2_048)) &&
        (value['fallback']['clientX'] === undefined ||
          isFiniteNumber(value['fallback']['clientX'])) &&
        (value['fallback']['clientY'] === undefined ||
          isFiniteNumber(value['fallback']['clientY']))))
  );
}

async function waitForCraftReplayTarget(
  target: CraftReplayTarget,
  timeoutMs = 10_000,
  aborted?: () => boolean,
  /**
   * Stops waiting once this selector has matched for a second while the
   * address still has not: the element is on screen under another address.
   */
  fallbackSelector?: string,
): Promise<ReturnType<typeof ɵresolveCraftReplayTarget>> {
  const deadline = performance.now() + timeoutMs;
  let selectorSeenAt: number | undefined;
  let result = ɵresolveCraftReplayTarget(target);
  while (
    result.status === 'missing' &&
    performance.now() < deadline &&
    !aborted?.()
  ) {
    if (fallbackSelector !== undefined) {
      if (!(recordedSelectorMatch(fallbackSelector) instanceof HTMLElement))
        selectorSeenAt = undefined;
      else if (selectorSeenAt === undefined) selectorSeenAt = performance.now();
      else if (performance.now() - selectorSeenAt >= 1_000) break;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    result = ɵresolveCraftReplayTarget(target);
  }
  return result;
}

async function waitForReplayTarget(
  selector: string,
  timeoutMs = 10_000,
  aborted?: () => boolean,
): Promise<HTMLElement | null> {
  const deadline = performance.now() + timeoutMs;
  let target = safeQuerySelector(selector);
  if (target instanceof HTMLElement || timeoutMs <= 0)
    return target instanceof HTMLElement ? target : null;
  while (performance.now() < deadline && !aborted?.()) {
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    target = safeQuerySelector(selector);
    if (target instanceof HTMLElement) return target;
  }
  return null;
}

function isReplayDestinationCurrent(href: unknown): boolean {
  if (typeof href !== 'string') return false;
  try {
    const recorded = new URL(href, location.href);
    const current = new URL(location.href);
    if (recorded.origin !== current.origin) return false;
    for (const marker of [
      CRAFT_DEBUG_REPLAY_QUERY_PARAM,
      CRAFT_DEBUG_REPLAY_DATE_QUERY_PARAM,
    ]) {
      recorded.searchParams.delete(marker);
      current.searchParams.delete(marker);
    }
    return (
      recorded.pathname === current.pathname &&
      (!recorded.search || recorded.search === current.search) &&
      (!recorded.hash || recorded.hash === current.hash)
    );
  } catch {
    return false;
  }
}

/** The Craft elements of the DOM events a recorded call receives. */
function replayedEventTargets(call: SendContextEvent): CraftReplayTarget[] {
  const targets: CraftReplayTarget[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!isRecord(value)) return;
    const event = value['$craftReplayEvent'];
    if (isRecord(event) && isCraftReplayTarget(event['replayTarget']))
      targets.push(event['replayTarget']);
    else Object.values(value).forEach(visit);
  };
  const invocation = isRecord(call.payload)
    ? call.payload['replayInvocation']
    : undefined;
  if (isRecord(invocation)) visit(invocation['args']);
  return targets;
}

/**
 * An argument the replay cannot pass again. A value redacted at recording (a
 * password given to a sign-in) is not one: the replayed app never reaches a
 * live server, and the recorded request it matches was redacted the same way
 * (`matchesRedacted`), so the recorded answer is served. An e-mail redacted
 * as `[REDACTED_EMAIL]` is not tolerated by that matching, so it still is.
 */
function hasUnreplayableReplayArgument(value: unknown): boolean {
  if (value === '[REDACTED_EMAIL]') return true;
  if (Array.isArray(value)) return value.some(hasUnreplayableReplayArgument);
  if (!isRecord(value)) return false;
  if ('$craftReplayUnsupported' in value) return true;
  const event = value['$craftReplayEvent'];
  if (isRecord(event) && event['replayTarget'] !== undefined) {
    if (
      !isCraftReplayTarget(event['replayTarget']) ||
      event['replayTarget']['stability'] === 'unstable'
    )
      return true;
  }
  return Object.values(value).some(hasUnreplayableReplayArgument);
}

function isReplayEvent(value: unknown): value is SendContextEvent {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    value['id'].length > 0 &&
    value['id'].length <= 200 &&
    typeof value['sequence'] === 'number' &&
    Number.isFinite(value['sequence']) &&
    typeof value['timestamp'] === 'number' &&
    Number.isFinite(value['timestamp']) &&
    (value['elapsedMs'] === undefined ||
      (typeof value['elapsedMs'] === 'number' &&
        Number.isFinite(value['elapsedMs']) &&
        value['elapsedMs'] >= 0)) &&
    typeof value['kind'] === 'string' &&
    (value['phase'] === 'started' ||
      value['phase'] === 'emitted' ||
      value['phase'] === 'succeeded' ||
      value['phase'] === 'failed')
  );
}

export function isNetworkCoverageFailureEvent(
  event: SendContextEvent,
): boolean {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  return (
    event.kind === 'transport' &&
    event.phase === 'failed' &&
    typeof event.name === 'string' &&
    event.name.startsWith('network-coverage:') &&
    typeof payload?.['api'] === 'string' &&
    typeof payload['reason'] === 'string'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `service:cart / state:lines / method:add` and `… / state:lines#1` share `service:cart / state:lines`. */
/** A recorded or observed call's address, without instance counters. */
function invocationAddress(event: SendContextEvent): string {
  const invocation = isRecord(event.payload)
    ? event.payload['replayInvocation']
    : undefined;
  const address =
    isRecord(invocation) && typeof invocation['address'] === 'string'
      ? invocation['address']
      : '';
  return address.replace(/#\d+/g, '');
}

function ownerOfAddress(address: string): string {
  return address.replace(/#\d+/g, '').split(' / ').slice(0, -1).join(' / ');
}

function stateOwner(event: SendContextEvent): string {
  const address = isRecord(event.payload)
    ? event.payload['address']
    : undefined;
  return typeof address === 'string' ? ownerOfAddress(address) : '';
}

/** One turn of the task queue, without the timers a replay may virtualize. */
function nextReplayTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}

/** The live values at the addresses a recorded state names, for a readable gap. */
/**
 * Reads the state until it matches what was recorded, or the settle time is
 * over: what the code computes can take more than a few tasks to land (a
 * sign-in's answer decoded, a navigation, a lazy page created). At least
 * `minTurns` tasks; past them only while time goes on (a frozen clock stops
 * there). Never the replay's own (virtual) timers.
 */
async function settleReplayState(
  expected: unknown,
  read: () => unknown,
  settleTimeoutMs: number | undefined,
  minTurns = 50,
): Promise<unknown> {
  const startedAt = performance.now();
  const settleUntil =
    startedAt + Math.max(0, Math.min(settleTimeoutMs ?? 2500, 30_000));
  let actual = read();
  for (let turn = 0; hasReplayStateDifference(expected, actual); turn += 1) {
    const now = performance.now();
    // A clock still where it was after 50 tasks is frozen: time will not
    // run out, so stop there.
    const frozen = turn >= 50 && now === startedAt;
    if (turn >= minTurns && (now >= settleUntil || frozen)) break;
    await nextReplayTask();
    actual = read();
  }
  return actual;
}

function pickReplayState(expected: unknown, actual: unknown): unknown {
  if (!isRecord(expected) || !isRecord(actual)) return actual;
  return Object.fromEntries(
    Object.keys(expected)
      .filter((key) => key in actual)
      .map((key) => [key, actual[key]]),
  );
}

function hasReplayStateDifference(expected: unknown, actual: unknown): boolean {
  if (isRecord(expected) && isRecord(actual)) {
    // Route transitions add and remove registry entries while a checkpoint is
    // captured. Compare only primitive addresses that exist on both sides.
    const sharedKeys = Object.keys(expected).filter((key) => key in actual);
    if (
      sharedKeys.every((key) =>
        replaySnapshotValueMatches(expected[key], actual[key]),
      )
    )
      return false;
    // A page the replay created once more or once less than the recording
    // holds the same primitive under another instance number.
    return !sameStateIgnoringOrdinals(expected, actual);
  }
  return !replaySnapshotValueMatches(expected, actual);
}

/**
 * The same values per primitive once the instance numbers are left out of the
 * addresses (`page#93` and `page#87` are one page): for each address on both
 * sides, the values that are there match one for one.
 */
function sameStateIgnoringOrdinals(
  expected: Readonly<Record<string, unknown>>,
  actual: Readonly<Record<string, unknown>>,
): boolean {
  const byAddress = (state: Readonly<Record<string, unknown>>) => {
    const grouped = new Map<string, unknown[]>();
    for (const [address, value] of Object.entries(state)) {
      const key = withoutInstanceNumbers(address);
      const values = grouped.get(key) ?? [];
      if (value !== null && value !== undefined) values.push(value);
      grouped.set(key, values);
    }
    return grouped;
  };
  const expectedValues = byAddress(expected);
  const actualValues = byAddress(actual);
  for (const [address, wanted] of expectedValues) {
    const found = actualValues.get(address);
    if (!found) continue;
    if (wanted.length !== found.length) return false;
    const left = [...found];
    for (const value of wanted) {
      const index = left.findIndex((candidate) =>
        replaySnapshotValueMatches(value, candidate),
      );
      if (index < 0) return false;
      left.splice(index, 1);
    }
  }
  return true;
}

function withoutInstanceNumbers(address: string): string {
  return address
    .split(' / ')
    .map((part) => part.replace(/#\d+$/, ''))
    .join(' / ');
}

/**
 * The recording's civil time at `firstTime`: an event carries both its
 * position on the replay's timeline and the wall clock it was recorded at
 * (`timestamp`). Absent when no event says.
 */
export function recordedDateOrigin(
  events: readonly SendContextEvent[],
  timeOf: (event: SendContextEvent) => number,
  firstTime: number,
): Readonly<{ dateOrigin?: number }> {
  const anchor = events.find(
    (event) =>
      typeof event.timestamp === 'number' && Number.isFinite(timeOf(event)),
  );
  return anchor
    ? { dateOrigin: anchor.timestamp - timeOf(anchor) + firstTime }
    : {};
}

/** What the recording shows before the first action, for its participant. */
function eventsBeforeAction(
  events: readonly SendContextEvent[],
  first: SendContextEvent,
  timeOf: (event: SendContextEvent) => number,
): SendContextEvent[] {
  return events
    .filter(
      (event) =>
        event.sequence < first.sequence &&
        (first.participantId === undefined ||
          event.participantId === first.participantId) &&
        timeOf(event) <= timeOf(first),
    )
    .sort((left, right) => left.sequence - right.sequence);
}

function routeTrace(
  event: SendContextEvent,
): Record<string, unknown> | undefined {
  return event.kind === 'navigation' &&
    event.phase === 'started' &&
    isRecord(event.payload)
    ? event.payload
    : undefined;
}

function isRecordedGuardStage(event: SendContextEvent): boolean {
  const trace = routeTrace(event);
  return (
    trace?.['kind'] === 'routeStage' &&
    (trace['stage'] === 'guard' || trace['stage'] === 'holdUntil')
  );
}

/**
 * How the recording shows the page being activated before the first action:
 * what a replay launch waits for when its page is not there yet.
 */
function recordedStartupActivation(
  events: readonly SendContextEvent[],
  first: SendContextEvent,
  timeOf: (event: SendContextEvent) => number,
) {
  const before = eventsBeforeAction(events, first, timeOf);
  const activations = before.filter(
    (event) => event.kind === 'route-activation',
  );
  const failed = (event: SendContextEvent): boolean =>
    isRecord(event.payload) && event.payload['outcome'] === 'failed';
  const activated = activations.find((event) => !failed(event));
  const end = activated ?? activations.at(-1);
  return (
    end && {
      at: timeOf(end),
      activates: activated !== undefined,
      fails: activations.some(failed),
      guarded: before.some(isRecordedGuardStage),
    }
  );
}

const isRouterOutletCreation = (event: SendContextEvent): boolean =>
  event.name === 'create:CraftRouterOutlet';

/**
 * The recorded instant at which the delays armed while the page mounted
 * started, to rebase the clock of a replay launch on. `undefined` when the
 * archive does not say when the page was mounted: no instant is guessed.
 */
function recordedMountInstant(
  events: readonly SendContextEvent[],
  first: SendContextEvent,
  timeOf: (event: SendContextEvent) => number,
  pageActivated: boolean,
): number | undefined {
  const before = eventsBeforeAction(events, first, timeOf);
  const activation = before.find((event) => event.kind === 'route-activation');
  const precedesActivation = (event: SendContextEvent): boolean =>
    activation === undefined || event.sequence < activation.sequence;
  // A startup guard the live page is still waiting on was armed when the
  // route chain left, long before the page it holds back was created.
  if (!pageActivated) {
    const guard = before.find(
      (event) => isRecordedGuardStage(event) && precedesActivation(event),
    );
    if (guard) {
      const chain = before.find(
        (event) =>
          routeTrace(event)?.['kind'] === 'routeChain' &&
          event.sequence < guard.sequence,
      );
      return timeOf(chain ?? guard);
    }
  }
  const load = before
    .filter(
      (event) =>
        event.kind === 'route-load' &&
        event.phase === 'succeeded' &&
        precedesActivation(event),
    )
    .at(-1);
  const creations = before.filter(
    (event) =>
      event.kind === 'component-lifecycle' &&
      event.name?.startsWith('create:') === true &&
      (load === undefined || event.sequence > load.sequence) &&
      precedesActivation(event),
  );
  // A first load records no `route-load`: its page is what the innermost
  // router outlet created, possibly long after the shell around it.
  const creation =
    creations
      .filter(
        (event, index) =>
          !isRouterOutletCreation(event) &&
          index > 0 &&
          isRouterOutletCreation(creations[index - 1]),
      )
      .at(-1) ?? creations[0];
  const mount = creation ?? activation;
  return mount && timeOf(mount);
}

/** Milliseconds since 1970 between 2000 and 2100: a date the code read from its clock. */
const EPOCH_MS_RANGE = [946_684_800_000, 4_102_444_800_000] as const;
/**
 * How far two read dates may be apart and still be the same moment of the
 * recording: a real timer fires a few milliseconds late each time and drifts,
 * the replay's virtual clock does not.
 */
export const REPLAY_CLOCK_TOLERANCE_MS = 2_000;

function isEpochMs(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= EPOCH_MS_RANGE[0] &&
    value <= EPOCH_MS_RANGE[1]
  );
}

function replaySnapshotValueMatches(
  expected: unknown,
  actual: unknown,
): boolean {
  // A date read from the clock: the same moment within the timers' drift.
  if (isEpochMs(expected) && isEpochMs(actual))
    return Math.abs(expected - actual) <= REPLAY_CLOCK_TOLERANCE_MS;
  // Session exports replace repeated references and over-deep values with
  // these markers. They describe serialization limits, not the live value.
  if (
    expected === '[Circular]' ||
    expected === '[Depth limit]' ||
    expected === '[REDACTED]'
  )
    return true;
  const expectedReference =
    typeof expected === 'string' && isCraftReferencePlaceholder(expected);
  const actualReference =
    typeof actual === 'string' && isCraftReferencePlaceholder(actual);
  // Older archives kept raw ids in checkpoint state while HTTP events already
  // replaced those ids with opaque references. If either side is opaque, the
  // checkpoint cannot prove equality; two recorded references still compare
  // exactly so a changed reference remains visible.
  if (expectedReference || actualReference)
    return expectedReference && actualReference ? expected === actual : true;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((value, index) =>
        replaySnapshotValueMatches(value, actual[index]),
      )
    );
  if (isRecord(expected) && isRecord(actual)) {
    // A key can be a reference too (an id the recording made opaque, used as
    // a map key): a key missing on one side pairs with an unused reference
    // key on the other, as a reference value would.
    const spareActual = Object.keys(actual).filter(
      (key) => !(key in expected) && isCraftReferencePlaceholder(key),
    );
    const spareAnyActual = Object.keys(actual).filter(
      (key) => !(key in expected),
    );
    return Object.keys(expected).every((key) => {
      if (key in actual)
        return replaySnapshotValueMatches(expected[key], actual[key]);
      const pair = isCraftReferencePlaceholder(key)
        ? spareAnyActual.shift()
        : spareActual.shift();
      return (
        pair !== undefined &&
        replaySnapshotValueMatches(expected[key], actual[pair])
      );
    });
  }
  return stableJson(expected) === stableJson(actual);
}

export type ReplayDifference = Readonly<{
  eventId: string;
  expected: unknown;
  actual: unknown;
  tolerances?: readonly ReplayScenarioTolerance[];
  recovery?: ReplayRecovery;
  skip?: Readonly<{ checkpointEventId: string; index: number }>;
}>;
export type ReplayRecovery = Readonly<{
  href?: string;
  state?: unknown;
}>;
export type ReplaySkip = Readonly<{
  recovery: ReplayRecovery;
  nextIndex: number;
  from: number;
  checkpointEventId: string;
}>;
export type ReplayController = Readonly<{
  /** The explicit command/observation plan compiled before the first action. */
  plan(): ReplayPlan;
  /**
   * With a launch clock, bring the page from its mount to the first recorded
   * action, one recorded moment at a time: the clock first, then what the
   * recording delivered at that moment. Does nothing otherwise.
   */
  advanceStartup(): Promise<void>;
  clock: VirtualCraftTemporalRuntime;
  index(): number;
  playing(): boolean;
  step(): Promise<ReplayDifference | undefined>;
  forceAndContinue(): Promise<ReplayRecovery | undefined>;
  skipToCheckpoint(): Promise<
    | Readonly<{ from: number; to: number; checkpointEventId: string }>
    | undefined
  >;
  play(): void;
  /**
   * Stop waiting: the next interaction starts now, and the recorded timeline
   * shifts so that the ones after it keep their spacing. Only while playing.
   */
  skipWait(): void;
  pause(): void;
  stop(): void;
}>;

export type ReplayDiagnosticReport = Readonly<{
  commandId: string;
  expectedCount: number;
  observedCount: number;
  missing: readonly string[];
  unexpected: readonly string[];
}>;

/** How long a navigation may take once the timeline reached its recorded end. */
const REPLAY_NAVIGATION_LIMIT_MS = 10_000;

/**
 * Replays app DOM events only. It never relaxes the browser's network boundary:
 * fetch interception is installed separately and unmatched requests reject.
 */
/** Mouse gestures whose handlers read a position, a button or a click count. */
const MOUSE_ACTIONS = new Set(['click', 'dblclick', 'auxclick', 'contextmenu']);

export function createReplayController(
  session: SendContextReplayExport,
  options: Readonly<{
    /** Shared wall-clock origin used to synchronize participants from one archive. */
    timelineOriginMs?: number;
    /** Resume after a target page reload without replaying completed actions. */
    startIndex?: number;
    /**
     * The clock installed before the page mounted. The controller rebases it on
     * the recorded mount instant and runs on it instead of creating its own.
     */
    launch?: Readonly<{
      clock: ɵCraftReplayTemporalRuntime;
      /** Whether the page already activated its route. */
      pageActivated: boolean;
      /**
       * The latest activation the page published. Given when a router mounts
       * the page: the clock then waits for it on the recorded mount.
       */
      activation?():
        | Readonly<{ outcome: 'activated' | 'failed'; error?: string }>
        | undefined;
      /** Give the clock up: the archive does not say when the page mounted. */
      release(): void;
    }>;
    /**
     * The routes the page activated since this replay started. Given when a
     * router mounts the page: the replay then waits, before it completes, for
     * those the recording activated after its first action.
     */
    publishedActivations?(): readonly Readonly<{
      routePath: string;
      routeCollection?: string;
    }>[];
    onDifference?: (event: SendContextEvent) => ReplayDifference | undefined;
    onError?: (message: string) => void;
    onWarning?: (message: string) => void;
    observedEvents?: () => readonly SendContextEvent[];
    readState?: () => unknown;
    /** Applies recorded primitive checkpoints at their original timeline position. */
    restoreState?: (state: unknown, event?: SendContextEvent) => void;
    /**
     * Check each recorded state change caused by an interaction against the
     * live state (`readState`) once the replayed calls settled, and report a
     * gap when they differ, instead of restoring it. Restoring keeps a replay
     * going whatever the front does; checking tells when it no longer
     * produces the recorded state.
     */
    verifyRecordedState?: boolean;
    /**
     * Where the recorded primitive changes come from during the replay.
     * `'recorded'` (default) restores them, so the replay reaches the screen
     * that was seen whatever the code does now: right for debugging.
     * `'recomputed'` lets the code being replayed produce every change it can —
     * queries, mutations and async processes (their transports are the
     * recorded ones), and the states owned by the methods it replays — and
     * checks them before the next action instead: right for a regression
     * suite. A state only a handler the replay does not run can change (a
     * field typed into) is still restored. Needs `readState`; implies
     * `verifyRecordedState`.
     */
    stateSource?: 'recorded' | 'recomputed';
    /** Advances async replay adapters alongside the recorded event timeline. */
    onTimelineAdvance?: (elapsedMs: number) => void | Promise<void>;
    prepare?: () => void | Promise<void>;
    onReplayDifference?: (difference: ReplayDifference) => void;
    onProgress?: (
      index: number,
      total: number,
      state: string,
      nextDelayMs?: number,
    ) => void;
    onInteraction?: (event: SendContextEvent, target: HTMLElement) => void;
    /** Activate a recorded deferNode by its stable semantic identity. */
    onDeferActivation?: (
      event: SendContextEvent,
      targetId: string,
    ) => Promise<'loaded' | 'error'>;
    /** Invoke the recorded Craft method roots associated with this visual step. */
    invokeRecordedMethod?: (event: SendContextEvent) => void | Promise<void>;
    /**
     * Explicit opt-in for the isolated pre-invocation DOM replay path
     * (`'legacy-dom'`). `'interaction'` keeps the invocation replay's
     * boundaries (recorded transports, no live network) but dispatches each
     * recorded action on its element instead of calling the recorded methods
     * or driving the router: the app's own handlers run, and the root calls
     * recorded after the action must come out of them, or the replay stops on
     * a gap. An element it cannot find falls back to the invocation replay,
     * with an `[Interaction non prouvée]` warning.
     */
    mode?: 'invocation' | 'legacy-dom' | 'diagnostic' | 'interaction';
    /**
     * How long `'interaction'` waits for an action's element, and how long any
     * replay waits for the element a recorded call receives (default 10 s).
     */
    interactionTargetTimeoutMs?: number;
    /** Non-blocking comparison of legacy playback with the compiled plan. */
    onDiagnostic?: (report: ReplayDiagnosticReport) => void;
    /** Apply a recorded navigation through the application's router. */
    navigateToRecordedRoute?: (
      url: string,
      options?: Readonly<{
        replaceUrl?: boolean;
        skipLocationChange?: boolean;
      }>,
    ) => void | Promise<void>;
    /**
     * Abandon the navigations `navigateToRecordedRoute` still waits for: the
     * replay stopped before they ended.
     */
    cancelRecordedNavigations?: () => void;
    onScroll?: (event: SendContextEvent) => void;
    onViewport?: (event: SendContextEvent) => void | Promise<void>;
    forceRecovery?: (recovery: ReplayRecovery) => void | Promise<void>;
    /** Explicit sidecar contract for checkpoint assertions in test replay. */
    scenario?: ReplayScenario;
    /** Maximum time to wait for an expected async invocation; defaults to 2500 ms. */
    settleTimeoutMs?: number;
    /**
     * `Date` in the page follows the hour of the recording while the replay
     * runs (on by default, when the recording says its hour).
     */
    followRecordedDate?: boolean;
    /** Resolve routes and registered Craft targets in the running application. */
    resolveTarget?: ReplayTargetResolver;
  }> = {},
): ReplayController {
  if (options.scenario) {
    const validation = validateReplayScenario(JSON.stringify(options.scenario));
    if (!validation.ok) throw new Error(validation.error);
  }
  const orchestrationPlan = compileReplayPlan(
    session,
    options.resolveTarget,
    hasValidSelectorSyntax,
  );
  const recordedSteps = getReplaySteps(session.events);
  const eventBySequence = new Map(
    session.events.map((event) => [event.sequence, event]),
  );
  const plannedSteps = orchestrationPlan.commands
    .filter((command) => command.kind !== 'restore-snapshot')
    .flatMap((command) => {
      const event = eventBySequence.get(command.sequence);
      return event ? [event] : [];
    });
  const plannedSequences = new Set(plannedSteps.map((event) => event.sequence));
  const legacySyntheticSteps = recordedSteps.filter(
    (event) =>
      isRecord(event.payload) &&
      event.payload['interactionName'] === 'legacy-source$:pointerdown' &&
      !plannedSequences.has(event.sequence),
  );
  const interactions = [...plannedSteps, ...legacySyntheticSteps].sort(
    (left, right) => left.sequence - right.sequence,
  );
  // Invocation is the default. The old event-dispatch implementation is only
  // available through an explicit compatibility mode and is never selected as
  // a fallback when a recorded method cannot be identified.
  const useInvocationReplay = options.mode !== 'legacy-dom';
  const dispatchesInteractions = options.mode === 'interaction';
  /**
   * Wait for an element: none in invocation replay, where it is only a cue.
   * Dispatching needs it: a first screen can take seconds to render what the
   * person clicked, and an element still missing after the wait is a finding.
   */
  const targetWaitMs = dispatchesInteractions
    ? (options.interactionTargetTimeoutMs ?? 10_000)
    : useInvocationReplay
      ? 0
      : undefined;
  const timeOf = (event: SendContextEvent): number =>
    options.timelineOriginMs !== undefined &&
    typeof event.globalElapsedMs === 'number'
      ? event.globalElapsedMs
      : (event.elapsedMs ?? event.timestamp);
  const firstTime =
    options.timelineOriginMs ??
    timeOf(
      interactions[0] ??
        session.events[0] ??
        ({ timestamp: 0 } as SendContextEvent),
    );
  const startingCursor = Math.min(
    interactions.length,
    Math.max(0, Math.floor(options.startIndex ?? 0)),
  );
  // Resumed further on, the page is placed on the previous action.
  const resumedFrom = interactions[startingCursor - 1];
  const launchInstant =
    options.launch && interactions[0]
      ? resumedFrom
        ? timeOf(resumedFrom)
        : recordedMountInstant(
            session.events,
            interactions[0],
            timeOf,
            options.launch.pageActivated,
          )
      : undefined;
  const launchClock =
    launchInstant === undefined ? undefined : options.launch?.clock;
  if (options.launch && !launchClock) {
    if (options.launch.clock.pendingTasks().length > 0)
      options.onWarning?.(
        "L'archive ne dit pas quand la page a été montée : les délais armés au chargement peuvent différer.",
      );
    options.launch.release();
  }
  // The recording's civil time where the clock starts: the code under replay
  // reads the hour of the recording (`dateNow()`), not the time since 1970.
  const dateOrigin = recordedDateOrigin(
    session.events,
    timeOf,
    launchInstant ?? firstTime,
  );
  if (launchClock && launchInstant !== undefined)
    launchClock.rebase(launchInstant, dateOrigin.dateOrigin);
  const clock =
    launchClock ?? new VirtualCraftTemporalRuntime(firstTime, dateOrigin);
  // The launch clock is already active, and stays its installer's to restore.
  const restoreTemporalRuntime = launchClock
    ? () => undefined
    : activateCraftTemporalRuntime(clock);
  // Code that reads `Date` itself reads the hour of the recording too.
  const restoreDate =
    dateOrigin.dateOrigin !== undefined && options.followRecordedDate !== false
      ? followReplayCivilDate(() => clock.dateNow())
      : () => undefined;
  const restoreClock = (): void => {
    restoreDate();
    restoreTemporalRuntime();
  };
  const restoreRandom =
    typeof session.randomSeed === 'number'
      ? activateCraftRandomRuntime(
          new SeededCraftRandomRuntime(session.randomSeed),
        )
      : () => undefined;
  const baselineEvents = options.observedEvents?.().length ?? 0;
  const observedRouteOperationIds = new Map<string, string>();
  const usedObservedRouteOperationIds = new Set<string>();
  const ambiguousRouteOperationIds = new Set<string>();
  let prepared = false;
  let cursor = startingCursor;
  let running = false;
  let terminated = false;
  let playbackEpoch: number | undefined;
  if (cursor > 0 && cursor < interactions.length) {
    playbackEpoch =
      performance.now() - (timeOf(interactions[cursor]!) - firstTime);
  }
  let playbackPaused = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let playbackWaitTimer: ReturnType<typeof setTimeout> | undefined;
  let resolvePlaybackWait: (() => void) | undefined;
  let playbackStepInFlight = false;
  // Bumped by `skipWait`; a wait that started earlier gives up when it changes.
  let skipGeneration = 0;
  const skippable = (): (() => boolean) | undefined => {
    // Only invocation replay has a fallback for a target that never shows up.
    if (!useInvocationReplay) return undefined;
    const generation = skipGeneration;
    return () => skipGeneration !== generation;
  };
  const playbackResumeWaiters: Array<() => void> = [];
  let restoreFetch: (() => void) | undefined;
  let recordedResponseResolver: RecordedResponseResolver | undefined;
  const pendingInvocationTasks: Promise<void>[] = [];
  let pendingInvocationError: unknown;
  let restoreReplayScrollBlock: (() => void) | undefined;
  const nativeControlPresentation =
    createDebugSessionNativeControlReplayPresentation();
  type ReplayVisualState = keyof typeof CRAFT_REPLAY_STATE_ATTRIBUTES;
  const replayVisualTargetsByPointer = new Map<
    number,
    Map<string, { element: Element; state: ReplayVisualState }>
  >();
  const warnedReplayVisualTargets = new Set<string>();
  const replayVisualReferenceCounts = new Map<
    Element,
    Map<ReplayVisualState, number>
  >();
  const clearReplayVisualState = (): void => {
    for (const [element, states] of replayVisualReferenceCounts) {
      for (const state of states.keys())
        element.removeAttribute(CRAFT_REPLAY_STATE_ATTRIBUTES[state]);
    }
    replayVisualReferenceCounts.clear();
    replayVisualTargetsByPointer.clear();
  };
  const syncReplayVisualState = (event: SendContextEvent): void => {
    if (event.kind !== 'hover' || !isRecord(event.payload)) return;
    const payload = event.payload;
    const pointerId =
      typeof payload['pointerId'] === 'number' ? payload['pointerId'] : 1;
    const activeTargets =
      replayVisualTargetsByPointer.get(pointerId) ??
      new Map<string, { element: Element; state: ReplayVisualState }>();
    const legacyTargets = Array.isArray(payload['craftHoverTargets'])
      ? payload['craftHoverTargets'].map((target) =>
          isRecord(target) ? { ...target, state: 'hover' } : target,
        )
      : [];
    const targets = Array.isArray(payload['craftStateTargets'])
      ? payload['craftStateTargets']
      : legacyTargets;
    for (const value of targets) {
      if (!isRecord(value)) continue;
      if (
        typeof value['state'] !== 'string' ||
        !Object.prototype.hasOwnProperty.call(
          CRAFT_REPLAY_STATE_ATTRIBUTES,
          value['state'],
        )
      )
        continue;
      const state = value['state'] as ReplayVisualState;
      const attribute = CRAFT_REPLAY_STATE_ATTRIBUTES[state];
      const selector =
        typeof value['selector'] === 'string' ? value['selector'] : undefined;
      const replayTarget = isCraftReplayTarget(value['replayTarget'])
        ? value['replayTarget']
        : undefined;
      const identity = replayTarget
        ? JSON.stringify(replayTarget)
        : (selector ?? '');
      if (!identity) continue;
      const key = `${state}:${identity}`;

      if (payload['action'] === 'enter') {
        if (activeTargets.has(key)) continue;
        const resolution = replayTarget
          ? ɵresolveCraftReplayTarget(replayTarget)
          : undefined;
        const element =
          resolution?.status === 'resolved'
            ? resolution.element
            : !replayTarget && selector
              ? safeQuerySelector(selector)
              : null;
        if (!element) {
          if (!warnedReplayVisualTargets.has(key)) {
            warnedReplayVisualTargets.add(key);
            const targetDescription = replayTarget
              ? `Craft target is ${resolution?.status ?? 'missing'}`
              : `selector was not found: ${selector}`;
            options.onWarning?.(
              `Replay CSS ${state} target ${targetDescription}; skipped visual state restoration.`,
            );
          }
          continue;
        }
        activeTargets.set(key, { element, state });
        const states = replayVisualReferenceCounts.get(element) ?? new Map();
        const references = states.get(state) ?? 0;
        states.set(state, references + 1);
        replayVisualReferenceCounts.set(element, states);
        element.setAttribute(attribute, '');
      } else if (payload['action'] === 'leave') {
        const active = activeTargets.get(key);
        if (!active) continue;
        activeTargets.delete(key);
        const states = replayVisualReferenceCounts.get(active.element);
        const references = states?.get(state) ?? 0;
        if (references <= 1) {
          states?.delete(state);
          active.element.removeAttribute(attribute);
        } else {
          states?.set(state, references - 1);
        }
        if (states?.size === 0)
          replayVisualReferenceCounts.delete(active.element);
      }
    }
    if (activeTargets.size > 0)
      replayVisualTargetsByPointer.set(pointerId, activeTargets);
    else replayVisualTargetsByPointer.delete(pointerId);
  };
  const pendingScrollEvents = new Map<EventTarget, () => void>();
  const writeAndWaitForScroll = (
    target: EventTarget,
    write: () => void,
  ): Promise<void> =>
    new Promise((resolve) => {
      const finish = () => {
        pendingScrollEvents.delete(target);
        clearTimeout(timeout);
        resolve();
      };
      const timeout = setTimeout(finish, 100);
      pendingScrollEvents.set(target, finish);
      write();
    });
  if (useInvocationReplay && typeof window !== 'undefined') {
    const blockApplicationScrollHandlers = (event: Event) => {
      const eventTarget = event.target;
      if (eventTarget instanceof EventTarget)
        pendingScrollEvents.get(eventTarget)?.();
      if (eventTarget === document) pendingScrollEvents.get(window)?.();
      event.stopImmediatePropagation();
    };
    window.addEventListener('scroll', blockApplicationScrollHandlers, true);
    restoreReplayScrollBlock = () =>
      window.removeEventListener(
        'scroll',
        blockApplicationScrollHandlers,
        true,
      );
  }
  let pendingRecovery:
    | Readonly<{ recovery: ReplayRecovery; nextIndex: number }>
    | undefined;
  let pendingSkip: ReplaySkip | undefined;
  const recomputesState =
    options.stateSource === 'recomputed' &&
    options.readState !== undefined &&
    !options.scenario;
  // Owners of the methods the last replayed step called: the state changes
  // that follow it, until the next action, come out of those calls.
  let lastReplayedOwners: ReadonlySet<string> = new Set();
  // The last action ran through the app's own handlers: every state change
  // after it comes out of the code under replay.
  let lastActionDispatched = false;
  let recomputedExpectation:
    | { state: Record<string, unknown>; event: SendContextEvent }
    | undefined;
  /** Whether the code being replayed produces this recorded change itself. */
  const isRecomputedChange = (
    change: SendContextEvent,
    replayedOwners: ReadonlySet<string>,
  ): boolean => {
    if (!recomputesState) return false;
    const kind = isRecord(change.payload)
      ? change.payload['primitiveKind']
      : undefined;
    if (kind === 'query' || kind === 'mutation' || kind === 'asyncProcess')
      return true;
    if (kind === 'state' && lastActionDispatched) return true;
    return kind === 'state' && replayedOwners.has(stateOwner(change));
  };
  /** Navigations replayed and not yet checked against the archive. */
  let navigationsInFlight: ReplayedNavigation[] = [];
  /** Changes recorded while a page was loading, restored once it is there. */
  let heldChanges: SendContextEvent[] = [];
  const flushHeldChanges = (): void => {
    for (const change of heldChanges.splice(0))
      options.restoreState?.(change.state, change);
  };
  const restoreRecordedState = (change: SendContextEvent): void => {
    if (navigationsInFlight.some((navigation) => !navigation.settled)) {
      heldChanges.push(change);
      return;
    }
    flushHeldChanges();
    options.restoreState?.(change.state, change);
  };
  /** Restore a recorded change, or expect it from the code under `'recomputed'`. */
  const applyRecordedChange = (
    change: SendContextEvent,
    replayedOwners: ReadonlySet<string> = lastReplayedOwners,
  ): void => {
    if (!isRecomputedChange(change, replayedOwners)) {
      restoreRecordedState(change);
      return;
    }
    recomputedExpectation = {
      state: {
        ...recomputedExpectation?.state,
        ...(isRecord(change.state) ? change.state : {}),
      },
      event: change,
    };
  };
  /**
   * Compare the changes expected since the last check with the live state,
   * once the replayed work has settled (a bounded number of tasks, never the
   * replay's own virtual timers). A gap stops the replay; forcing it restores
   * the expected state and goes on from the same action.
   */
  const checkRecomputedState = async (): Promise<
    ReplayDifference | undefined
  > => {
    const expectation = recomputedExpectation;
    recomputedExpectation = undefined;
    if (!expectation || !options.readState) return undefined;
    const actual = await settleReplayState(
      expectation.state,
      options.readState,
      options.settleTimeoutMs,
    );
    if (!hasReplayStateDifference(expectation.state, actual)) return undefined;
    const recovery: ReplayRecovery = { state: expectation.state };
    pendingRecovery = { recovery, nextIndex: cursor };
    pendingSkip = undefined;
    stop();
    return {
      eventId: expectation.event.id,
      expected: expectation.state,
      actual: pickReplayState(expectation.state, actual),
      recovery,
    };
  };
  /** The navigation waits in progress: playback holds or releases their limit. */
  const navigationWaits = new Set<
    (playback: 'playing' | 'paused' | 'stopped') => void
  >();
  /**
   * Wait for a replayed navigation whose recorded end the timeline reached.
   * Its limit counts from here, and not while playback is paused. `false` when
   * the replay was stopped first.
   */
  const awaitRecordedNavigation = (
    navigation: Promise<void>,
    url: string,
    activation: SendContextEvent | undefined,
  ): Promise<boolean> =>
    new Promise((resolve, reject) => {
      let remaining = REPLAY_NAVIGATION_LIMIT_MS;
      let armedAt = 0;
      let limit: ReturnType<typeof setTimeout> | undefined;
      const hold = (): void => {
        if (limit === undefined) return;
        clearTimeout(limit);
        limit = undefined;
        remaining = Math.max(0, remaining - (performance.now() - armedAt));
      };
      const finish = (settle: () => void): void => {
        hold();
        navigationWaits.delete(onPlayback);
        settle();
      };
      const arm = (): void => {
        if (limit !== undefined) return;
        armedAt = performance.now();
        limit = setTimeout(
          () =>
            finish(() =>
              reject(
                new Error(
                  `La navigation vers ${url} n'est pas terminée. Horloge du replay : ${clock.now()} ms. Fin enregistrée : ${
                    activation
                      ? `${timeOf(activation)} ms`
                      : "aucune activation dans l'archive"
                  }. Délais Craft en attente : ${clock.pendingTasks().length}.`,
                ),
              ),
            ),
          remaining,
        );
      };
      const onPlayback = (playback: 'playing' | 'paused' | 'stopped'): void => {
        if (playback === 'playing') arm();
        else if (playback === 'paused') hold();
        else finish(() => resolve(false));
      };
      navigationWaits.add(onPlayback);
      // Paused while the step in flight got here: counting waits for `play`.
      if (!(playbackStepInFlight && playbackPaused)) arm();
      navigation.then(
        () => finish(() => resolve(true)),
        (error: unknown) => finish(() => reject(error)),
      );
    });
  const trackNavigation = (
    navigation: Promise<void>,
    url: string,
    start: SendContextEvent | undefined,
  ): void => {
    const tracked: ReplayedNavigation = {
      url,
      end: start ? recordedNavigationEnd(session.events, start) : {},
      done: navigation.then(
        () => {
          tracked.settled = { outcome: 'activated' };
        },
        (error: unknown) => {
          const message =
            error instanceof Error ? error.message : String(error);
          tracked.settled = {
            outcome: /superseded/i.test(message) ? 'superseded' : 'failed',
            message,
          };
        },
      ),
    };
    navigationsInFlight.push(tracked);
  };
  /**
   * Run the Craft tasks a loading page is waiting on (a guard's delay), one at
   * a time and never past the next recorded action.
   */
  const runPendingCraftTasks = async (
    navigation: ReplayedNavigation,
    following: SendContextEvent | undefined,
    waiting: () => boolean,
  ): Promise<void> => {
    while (waiting() && !navigation.settled) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (!waiting() || navigation.settled) return;
      if (playbackStepInFlight && playbackPaused) continue;
      const task = clock.pendingTasks()[0];
      if (task && (!following || task.dueAt <= timeOf(following)))
        await clock.advanceTo(Math.max(clock.now(), task.dueAt));
    }
  };
  /** Why the replayed outcome is not the recorded one, if it is not. */
  const navigationMismatch = (
    navigation: ReplayedNavigation,
  ): string | undefined => {
    const { url, end, settled } = navigation;
    if (!settled) return undefined;
    const { outcome, message } = settled;
    if (end.outcome === undefined)
      return outcome === 'activated' ? undefined : message;
    if (outcome === end.outcome) {
      if (outcome === 'failed')
        options.onWarning?.(
          `La navigation vers ${url} a échoué, comme pendant l'enregistrement : ${message}`,
        );
      return undefined;
    }
    // Replaced by a navigation to the same page: that page is there.
    if (
      end.outcome === 'superseded' &&
      outcome === 'activated' &&
      end.successorUrl === url
    )
      return undefined;
    return `La navigation vers ${url} n'a pas la même issue que pendant l'enregistrement. Issue enregistrée : ${
      NAVIGATION_OUTCOME_LABELS[end.outcome]
    } ; au replay : ${NAVIGATION_OUTCOME_LABELS[outcome]}${
      message ? ` (${message})` : ''
    }.`;
  };
  /**
   * Wait for the routes the recording activated after its first action, those
   * nested in a navigation included: their page still has work to do, and
   * completing gives it back the live services. Run the Craft tasks it waits
   * on meanwhile. `false` when the replay stopped.
   */
  const awaitRecordedActivations = async (): Promise<boolean> => {
    const published = options.publishedActivations;
    // Where this controller started: a reloaded page only activates from there.
    const from = interactions[startingCursor];
    if (!published || !from) return true;
    const routeKey = (route: unknown): string | undefined =>
      isRecord(route) && typeof route['routePath'] === 'string'
        ? JSON.stringify([route['routeCollection'], route['routePath']])
        : undefined;
    // The pointer can already be over a page that loads: its first action is
    // then recorded before its activation. A page activated before the session
    // reached it published that activation too early to be collected here.
    const startup = options.launch?.pageActivated
      ? session.events.find((event) => event.kind === 'route-activation')
      : undefined;
    const missing = (): string | undefined => {
      const seen = published().map(routeKey);
      for (const event of session.events) {
        if (
          event.kind !== 'route-activation' ||
          event === startup ||
          event.sequence <= from.sequence ||
          !isRecord(event.payload)
        )
          continue;
        const key = routeKey(event.payload);
        if (key === undefined) continue;
        const index = seen.indexOf(key);
        if (index < 0) return String(event.payload['routePath']);
        seen.splice(index, 1);
      }
      return undefined;
    };
    let waited = 0;
    for (let route = missing(); route !== undefined; route = missing()) {
      if (waited >= REPLAY_NAVIGATION_LIMIT_MS) {
        options.onWarning?.(
          `La route « ${route} », activée pendant l'enregistrement, ne l'est toujours pas après ${REPLAY_NAVIGATION_LIMIT_MS} ms : le replay se termine sans l'attendre.`,
        );
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (terminated) return false;
      if (playbackStepInFlight && playbackPaused) continue;
      waited += 20;
      const task = clock.pendingTasks()[0];
      if (task) await clock.advanceTo(Math.max(clock.now(), task.dueAt));
    }
    return true;
  };
  /**
   * End a step: check the navigations that settled, and wait for those whose
   * recorded end comes before `following`, the next recorded action (all of
   * them when the replay is about to complete). `false` when the replay stopped.
   */
  const settleNavigations = async (
    following: SendContextEvent | undefined,
  ): Promise<boolean> => {
    const fail = (message: string): false => {
      stop(true);
      options.onError?.(message);
      return false;
    };
    for (const navigation of [...navigationsInFlight]) {
      const { end } = navigation;
      if (!navigation.settled) {
        if (
          following &&
          // Its successor settles it, when that one is replayed.
          (end.outcome === 'superseded' ||
            (end.event && end.event.sequence >= following.sequence))
        )
          continue;
        if (end.event) {
          const reached = timeOf(end.event);
          if (!(await waitForPlaybackTime(reached))) return false;
          await clock.advanceTo(Math.max(clock.now(), reached));
          recordedResponseResolver?.advanceTo(reached);
          await options.onTimelineAdvance?.(reached);
        }
        let waiting = true;
        const tasks = runPendingCraftTasks(
          navigation,
          following,
          () => waiting,
        );
        try {
          const settled = await awaitRecordedNavigation(
            navigation.done,
            navigation.url,
            end.event?.kind === 'route-activation' ? end.event : undefined,
          );
          if (!settled) return false;
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error));
        } finally {
          waiting = false;
        }
        await tasks;
      }
      const mismatch = navigationMismatch(navigation);
      if (mismatch !== undefined) return fail(mismatch);
      navigationsInFlight = navigationsInFlight.filter(
        (candidate) => candidate !== navigation,
      );
    }
    if (following === undefined && !(await awaitRecordedActivations()))
      return false;
    if (navigationsInFlight.every((navigation) => navigation.settled))
      flushHeldChanges();
    return true;
  };
  const stop = (reset = false, resetClock = true): void => {
    if (running) playbackPaused = true;
    running = false;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (playbackWaitTimer !== undefined) clearTimeout(playbackWaitTimer);
    playbackWaitTimer = undefined;
    resolvePlaybackWait?.();
    resolvePlaybackWait = undefined;
    if (reset) playbackResumeWaiters.splice(0).forEach((resume) => resume());
    for (const onPlayback of [...navigationWaits])
      onPlayback(reset ? 'stopped' : 'paused');
    if (reset) {
      navigationsInFlight = [];
      heldChanges = [];
      options.cancelRecordedNavigations?.();
      recordedResponseResolver?.dispose();
      recordedResponseResolver = undefined;
      restoreFetch?.();
      restoreFetch = undefined;
      restoreReplayScrollBlock?.();
      restoreReplayScrollBlock = undefined;
      nativeControlPresentation.dispose();
      if (resetClock) clearReplayVisualState();
      restoreClock();
      restoreRandom();
      // Resetting cancels the tasks: those of the launch clock are the page's.
      if (resetClock && !launchClock) clock.reset(firstTime);
      playbackEpoch = undefined;
      playbackPaused = false;
      terminated = true;
    }
  };
  const installRecordedFetchReplay = (): void => {
    if (restoreFetch || !useInvocationReplay || typeof window === 'undefined')
      return;
    recordedResponseResolver = createRecordedResponseResolver(
      session,
      options.scenario,
    );
    recordedResponseResolver.enableTimeline();
    restoreFetch = installReplayNetworkGuard(
      recordedResponseResolver,
      (request) => {
        stop(true);
        options.onError?.(
          `Replay stopped: no recorded response for ${request.method} ${request.url}`,
        );
      },
    );
  };
  // Install before preparation and before the first visual step. Loaders
  // triggered by route preparation must already receive recorded fetch results.
  if (!orchestrationPlan.issues.some((issue) => issue.blocking !== false))
    installRecordedFetchReplay();
  const waitForPlaybackTime = async (
    recordedTime: number,
  ): Promise<boolean> => {
    if (!running) return true;
    while (!terminated) {
      if (!running) {
        await new Promise<void>((resolve) =>
          playbackResumeWaiters.push(resolve),
        );
        continue;
      }
      if (playbackEpoch === undefined) return true;
      const remaining = Math.max(
        0,
        recordedTime - firstTime - (performance.now() - playbackEpoch),
      );
      if (remaining === 0) return true;
      await new Promise<void>((resolve) => {
        resolvePlaybackWait = resolve;
        playbackWaitTimer = setTimeout(() => {
          playbackWaitTimer = undefined;
          resolvePlaybackWait = undefined;
          resolve();
        }, remaining);
      });
    }
    return false;
  };
  const restorePrimitiveChangesBetweenSteps = async (
    event: SendContextEvent,
    includeTrailing = false,
  ): Promise<boolean> => {
    const followingInteraction = interactions[cursor + 1];
    if (!followingInteraction && !includeTrailing) return true;
    const changes = session.events
      .filter(
        (candidate) =>
          candidate.sequence > event.sequence &&
          (followingInteraction === undefined ||
            candidate.sequence < followingInteraction.sequence) &&
          candidate.kind === 'primitive' &&
          candidate.name === 'primitive-change' &&
          candidate.state !== undefined,
      )
      .sort((left, right) => left.sequence - right.sequence);
    for (const change of changes) {
      if (!(await waitForPlaybackTime(timeOf(change)))) return false;
      await clock.advanceTo(Math.max(clock.now(), timeOf(change)));
      recordedResponseResolver?.advanceTo(timeOf(change));
      await options.onTimelineAdvance?.(timeOf(change));
      applyRecordedChange(change);
    }
    return true;
  };
  const advanceRouteLoadTimeline = async (
    event: SendContextEvent,
  ): Promise<boolean> => {
    const followingInteraction = interactions[cursor + 1];
    const changes = session.events
      .filter(
        (candidate) =>
          candidate.sequence > event.sequence &&
          (followingInteraction === undefined ||
            candidate.sequence < followingInteraction.sequence) &&
          candidate.kind === 'primitive' &&
          candidate.state !== undefined,
      )
      .sort((left, right) => left.sequence - right.sequence);
    for (const change of changes) {
      if (!(await waitForPlaybackTime(timeOf(change)))) return false;
      const elapsedMs = Math.max(clock.now(), timeOf(change));
      await clock.advanceTo(elapsedMs);
      recordedResponseResolver?.advanceTo(elapsedMs);
      await options.onTimelineAdvance?.(elapsedMs);
    }
    return true;
  };
  const step = async (): Promise<ReplayDifference | undefined> => {
    if (terminated) return undefined;
    const blockingIssues = orchestrationPlan.issues.filter(
      (issue) => issue.blocking !== false,
    );
    if (blockingIssues.length > 0) {
      options.onError?.(
        `Replay preflight failed: ${blockingIssues
          .map((issue) => issue.message)
          .join(' ')}`,
      );
      stop(true);
      return undefined;
    }
    // What the previous action produced is checked before the next one runs.
    const recomputedDifference = await checkRecomputedState();
    if (recomputedDifference) return recomputedDifference;
    const event = interactions[cursor];
    if (!event) {
      stop(true, false);
      return undefined;
    }
    const plannedCommand = orchestrationPlan.commands.find(
      (command) => command.sequence === event.sequence,
    );
    const observedBeforeIds = new Set(
      (options.observedEvents?.() ?? []).map((candidate) => candidate.id),
    );
    const legacySyntheticStep =
      isRecord(event.payload) &&
      event.payload['interactionName'] === 'legacy-source$:pointerdown';
    if (!plannedCommand && !legacySyntheticStep) {
      stop(true);
      options.onError?.(
        `Replay preflight did not produce a command for event ${event.id}.`,
      );
      return undefined;
    }
    if (!prepared) {
      prepared = true;
      try {
        await options.prepare?.();
        for (const priorEvent of interactions.slice(0, cursor))
          syncReplayVisualState(priorEvent);
      } catch (error) {
        stop(true);
        options.onError?.(
          error instanceof Error ? error.message : String(error),
        );
        return undefined;
      }
    }
    // A recorded action whose handler navigated is planned as the navigation
    // it led to. Dispatched, the action is clicked like any other: its handler
    // makes its calls (an item added, choices forgotten) and navigates itself.
    // Driving the router instead skipped the handler and lost its calls.
    const navigatesThroughHandler =
      dispatchesInteractions && event.kind === 'dom';
    if (plannedCommand?.kind === 'navigate' && !navigatesThroughHandler) {
      const payload =
        event.kind === 'navigation' && isRecord(event.payload)
          ? event.payload
          : plannedCommand.payload;
      const url = payload['url'];
      if (typeof url !== 'string' || !options.navigateToRecordedRoute) {
        stop(true);
        options.onError?.(
          typeof url !== 'string'
            ? `Replay navigation event ${event.sequence} has no recorded URL.`
            : 'Replay cannot apply a recorded navigation in this application.',
        );
        return undefined;
      }
      const navigationEvent =
        event.kind === 'navigation'
          ? event
          : session.events
              .filter((candidate) => {
                if (
                  candidate.kind !== 'navigation' ||
                  candidate.phase !== 'started' ||
                  (event.participantId !== undefined &&
                    candidate.participantId !== event.participantId) ||
                  !isRecord(candidate.payload)
                )
                  return false;
                return candidate.payload['url'] === url;
              })
              .sort(
                (left, right) =>
                  Math.abs(left.sequence - event.sequence) -
                  Math.abs(right.sequence - event.sequence),
              )[0];
      const navigationTime = navigationEvent
        ? timeOf(navigationEvent)
        : plannedCommand.atMs;
      if (!(await waitForPlaybackTime(navigationTime))) return undefined;
      await clock.advanceTo(Math.max(clock.now(), navigationTime));
      recordedResponseResolver?.advanceTo(navigationTime);
      await options.onTimelineAdvance?.(navigationTime);
      const recordedOptions = isRecord(payload['navigationOptions'])
        ? payload['navigationOptions']
        : {};
      // A new navigation runs guards, which may read the state.
      flushHeldChanges();
      try {
        const navigation = Promise.resolve(
          options.navigateToRecordedRoute(url, {
            ...(typeof recordedOptions['replaceUrl'] === 'boolean'
              ? { replaceUrl: recordedOptions['replaceUrl'] }
              : {}),
            ...(typeof recordedOptions['skipLocationChange'] === 'boolean'
              ? { skipLocationChange: recordedOptions['skipLocationChange'] }
              : {}),
          }),
        );
        // Kept in flight: the actions recorded while it loads replay meanwhile.
        trackNavigation(navigation, url, navigationEvent);
        if (!(await advanceRouteLoadTimeline(event))) return undefined;
      } catch (error) {
        stop(true);
        options.onError?.(
          error instanceof Error ? error.message : String(error),
        );
        return undefined;
      }
      if (!(await restorePrimitiveChangesBetweenSteps(event, true)))
        return undefined;
      if (!(await settleNavigations(interactions[cursor + 1])))
        return undefined;
      cursor += 1;
      if (cursor >= interactions.length) {
        stop(true, false);
        options.onProgress?.(cursor, interactions.length, 'completed');
      } else {
        options.onProgress?.(
          cursor,
          interactions.length,
          running ? 'playing' : 'paused',
          nextPlaybackDelayMs(),
        );
      }
      return undefined;
    }
    if (event.kind === 'defer' && event.phase === 'started') {
      const payload = isRecord(event.payload) ? event.payload : {};
      const targetId = payload['targetId'];
      flushHeldChanges();
      if (typeof targetId !== 'string' || !options.onDeferActivation) {
        stop(true);
        options.onError?.(
          typeof targetId !== 'string'
            ? `Deferred node identity is invalid at event ${event.sequence}.`
            : 'Replay cannot activate a deferred node in this application.',
        );
        return undefined;
      }
      await clock.advanceTo(Math.max(clock.now(), timeOf(event)));
      recordedResponseResolver?.advanceTo(timeOf(event));
      await options.onTimelineAdvance?.(timeOf(event));
      const expected = session.events.find((candidate) => {
        if (
          candidate.kind !== 'defer' ||
          (candidate.phase !== 'succeeded' && candidate.phase !== 'failed') ||
          !isRecord(candidate.payload)
        )
          return false;
        return candidate.payload['activationEventId'] === event.id;
      });
      const expectedOutcome = isRecord(expected?.payload)
        ? expected.payload['outcome']
        : undefined;
      const activationResult = Promise.resolve()
        .then(() => options.onDeferActivation!(event, targetId))
        .then(
          (outcome) => ({ outcome }),
          (error: unknown) => ({ error }),
        );
      try {
        // Deferred loaders can consume recorded HTTP, worker, and Craft timer
        // results. Advance those causal events while the loader is in flight,
        // through its recorded settlement point.
        const causalEvents = session.events
          .filter(
            (candidate) =>
              candidate.sequence > event.sequence &&
              (expected === undefined ||
                candidate.sequence <= expected.sequence),
          )
          .sort((left, right) => left.sequence - right.sequence);
        for (const causalEvent of causalEvents) {
          if (!(await waitForPlaybackTime(timeOf(causalEvent))))
            return undefined;
          await clock.advanceTo(Math.max(clock.now(), timeOf(causalEvent)));
          recordedResponseResolver?.advanceTo(timeOf(causalEvent));
          await options.onTimelineAdvance?.(timeOf(causalEvent));
          if (
            causalEvent.kind === 'primitive' &&
            causalEvent.name === 'primitive-change' &&
            causalEvent.state !== undefined
          )
            applyRecordedChange(causalEvent);
          await Promise.resolve();
          await Promise.resolve();
        }
        const result = await activationResult;
        if ('error' in result) throw result.error;
        const outcome = result.outcome;
        if (expectedOutcome === 'error' && outcome === 'error')
          options.onWarning?.(
            `Le chargement différé ${targetId} a échoué comme pendant l’enregistrement.`,
          );
        else if (expectedOutcome && expectedOutcome !== outcome)
          options.onWarning?.(
            `Le nœud différé ${targetId} a produit ${outcome} au lieu de ${String(expectedOutcome)} pendant l’enregistrement.`,
          );
      } catch (error) {
        stop(true);
        options.onError?.(
          error instanceof Error ? error.message : String(error),
        );
        return undefined;
      }
      if (!(await restorePrimitiveChangesBetweenSteps(event, true)))
        return undefined;
      if (!(await settleNavigations(interactions[cursor + 1])))
        return undefined;
      cursor += 1;
      if (cursor >= interactions.length) {
        stop(true, false);
        options.onProgress?.(cursor, interactions.length, 'completed');
      } else {
        options.onProgress?.(
          cursor,
          interactions.length,
          running ? 'playing' : 'paused',
          nextPlaybackDelayMs(),
        );
      }
      return undefined;
    }
    if (event.kind === 'viewport') {
      const payload = isRecord(event.payload) ? event.payload : {};
      if (
        !Number.isSafeInteger(payload['width']) ||
        !Number.isSafeInteger(payload['height']) ||
        (payload['width'] as number) < 1 ||
        (payload['height'] as number) < 1 ||
        (payload['width'] as number) > 16_384 ||
        (payload['height'] as number) > 16_384
      ) {
        stop(true);
        options.onError?.(
          `Replay viewport event ${event.sequence} is invalid.`,
        );
        return undefined;
      }
      await clock.advanceTo(Math.max(clock.now(), timeOf(event)));
      if (playbackEpoch === undefined && cursor === startingCursor && running)
        playbackEpoch = performance.now();
      try {
        await options.onViewport?.(event);
      } catch (error) {
        stop(true);
        options.onError?.(
          error instanceof Error ? error.message : String(error),
        );
        return undefined;
      }
      if (!(await restorePrimitiveChangesBetweenSteps(event, true)))
        return undefined;
      if (!(await settleNavigations(interactions[cursor + 1])))
        return undefined;
      cursor += 1;
      if (cursor >= interactions.length) {
        stop(true, false);
        options.onProgress?.(cursor, interactions.length, 'completed');
      } else {
        options.onProgress?.(
          cursor,
          interactions.length,
          running ? 'playing' : 'paused',
          nextPlaybackDelayMs(),
        );
      }
      return undefined;
    }
    if (event.kind === 'scroll') {
      await clock.advanceTo(Math.max(clock.now(), timeOf(event)));
      const payload = isRecord(event.payload) ? event.payload : {};
      const scrollSettlers: Promise<void>[] = [];
      if (
        payload['target'] === 'viewport' &&
        typeof payload['scrollX'] === 'number' &&
        typeof payload['scrollY'] === 'number'
      ) {
        if (
          window.scrollX !== payload['scrollX'] ||
          window.scrollY !== payload['scrollY']
        ) {
          scrollSettlers.push(
            writeAndWaitForScroll(window, () =>
              window.scrollTo({
                left: payload['scrollX'] as number,
                top: payload['scrollY'] as number,
                behavior: 'instant',
              }),
            ),
          );
        }
      } else if (
        payload['target'] === 'element' &&
        typeof payload['selector'] === 'string' &&
        typeof payload['scrollLeft'] === 'number' &&
        typeof payload['scrollTop'] === 'number'
      ) {
        // Scroll restoration is presentation-only. Resolve it once and skip
        // stale selectors instead of waiting for an element from a previous
        // route to appear and holding up semantic replay actions.
        const candidate = safeQuerySelector(payload['selector']);
        const scroller = candidate instanceof HTMLElement ? candidate : null;
        if (!scroller) {
          options.onWarning?.(
            `Replay scroll target is invalid or not found; skipped scroll restoration: ${payload['selector']}`,
          );
        } else if (
          scroller.scrollLeft !== payload['scrollLeft'] ||
          scroller.scrollTop !== payload['scrollTop']
        ) {
          scrollSettlers.push(
            writeAndWaitForScroll(scroller, () => {
              scroller.scrollLeft = payload['scrollLeft'] as number;
              scroller.scrollTop = payload['scrollTop'] as number;
            }),
          );
        }
      } else {
        options.onWarning?.(
          `Replay scroll event ${event.sequence} is invalid; skipped scroll restoration.`,
        );
      }
      await Promise.all(scrollSettlers);
      if (playbackEpoch === undefined && cursor === startingCursor && running)
        playbackEpoch = performance.now();
      options.onScroll?.(event);
      if (!(await restorePrimitiveChangesBetweenSteps(event, true)))
        return undefined;
      if (!(await settleNavigations(interactions[cursor + 1])))
        return undefined;
      cursor += 1;
      if (cursor >= interactions.length) {
        stop(true, false);
        options.onProgress?.(cursor, interactions.length, 'completed');
      } else {
        options.onProgress?.(
          cursor,
          interactions.length,
          running ? 'playing' : 'paused',
          nextPlaybackDelayMs(),
        );
      }
      return undefined;
    }
    const observedBefore = options.observedEvents?.().length ?? baselineEvents;
    const payload = isRecord(event.payload) ? event.payload : {};
    const href = typeof payload['href'] === 'string' ? payload['href'] : '';
    const destinationMatches = (
      recordedUrl: string,
      interactionHref: string,
    ): boolean => {
      if (!interactionHref) return false;
      try {
        const recordedDestination = new URL(recordedUrl, session.startUrl);
        const clickedDestination = new URL(interactionHref, session.startUrl);
        return (
          recordedDestination.pathname === clickedDestination.pathname &&
          recordedDestination.search === clickedDestination.search &&
          recordedDestination.hash === clickedDestination.hash
        );
      } catch {
        return false;
      }
    };
    const navigationMatchesHref = (
      candidate: SendContextEvent,
      interactionHref: string,
    ): boolean =>
      candidate.kind === 'navigation' &&
      candidate.phase === 'started' &&
      candidate.name === 'NavigationStart' &&
      isRecord(candidate.payload) &&
      typeof candidate.payload['url'] === 'string' &&
      destinationMatches(candidate.payload['url'], interactionHref);
    const routeLoadMatchesHref = (
      candidate: SendContextEvent,
      interactionHref: string,
    ): boolean =>
      candidate.kind === 'route-load' &&
      isRecord(candidate.payload) &&
      typeof candidate.payload['targetUrl'] === 'string' &&
      destinationMatches(candidate.payload['targetUrl'], interactionHref);
    const navigationForInteraction = (candidate: SendContextEvent): boolean =>
      navigationMatchesHref(candidate, href);
    const routeLoadForInteraction = (candidate: SendContextEvent): boolean =>
      routeLoadMatchesHref(candidate, href);
    const followingInteraction = interactions.find(
      (candidate) => candidate.sequence > event.sequence,
    );
    const followingPayload = isRecord(followingInteraction?.payload)
      ? followingInteraction.payload
      : {};
    const followingHref =
      typeof followingPayload['href'] === 'string'
        ? followingPayload['href']
        : '';
    const intervalEvents = session.events.filter((candidate) => {
      const insideSequenceInterval =
        candidate.sequence > event.sequence &&
        (followingInteraction === undefined ||
          candidate.sequence < followingInteraction.sequence);
      const belongsToFollowingNavigation =
        navigationMatchesHref(candidate, followingHref) ||
        routeLoadMatchesHref(candidate, followingHref);
      const belongsToThisNavigation =
        navigationForInteraction(candidate) ||
        routeLoadForInteraction(candidate);
      const inCausalInterval =
        (insideSequenceInterval && !belongsToFollowingNavigation) ||
        belongsToThisNavigation;
      const gestureMatches =
        event.kind !== 'gesture' ||
        (candidate.correlationId === event.correlationId &&
          (candidate.kind === 'craft' || candidate.kind === 'http'));
      const domCallMatches =
        event.kind !== 'dom' ||
        (candidate.kind !== 'craft' && candidate.kind !== 'http') ||
        !event.correlationId ||
        candidate.correlationId === event.correlationId;
      const replayRelevantEvent =
        candidate.kind === 'craft' ||
        (useInvocationReplay &&
          candidate.kind === 'custom' &&
          candidate.phase === 'emitted' &&
          candidate.source === 'source$') ||
        (candidate.kind === 'transport' &&
          !isNetworkCoverageFailureEvent(candidate)) ||
        (useInvocationReplay && candidate.kind === 'route-load') ||
        (useInvocationReplay && candidate.kind === 'pending') ||
        (useInvocationReplay && candidate.kind === 'http') ||
        candidate.state !== undefined ||
        (useInvocationReplay &&
          (isReplayInvocationEvent(candidate) ||
            navigationForInteraction(candidate)));
      return (
        inCausalInterval &&
        // Non-comparable Craft calls still mark lifecycle boundaries. In
        // particular, resource calls can be emitted when an async query
        // settles; keep their recorded timestamp in the interval so the
        // replay clock does not finish before that work has had a chance to
        // settle. Only comparable calls participate in result comparison.
        gestureMatches &&
        domCallMatches &&
        replayRelevantEvent
      );
    });
    const expectedCalls = intervalEvents.filter(
      (candidate) => candidate.kind === 'craft' && isComparable(candidate),
    );
    const recovery = (state?: unknown): ReplayRecovery => ({
      ...(typeof payload['href'] === 'string' ? { href: payload['href'] } : {}),
      ...(state === undefined ? {} : { state }),
    });
    const reportDifference = (
      difference: Omit<ReplayDifference, 'recovery'>,
      recoveryState: unknown,
      nextIndex: number,
    ): ReplayDifference => {
      const target = recovery(recoveryState);
      const canRecover =
        target.href !== undefined || target.state !== undefined;
      const completeDifference = {
        ...difference,
        ...(canRecover ? { recovery: target } : {}),
      };
      pendingRecovery = canRecover
        ? { recovery: target, nextIndex }
        : undefined;
      const differenceEvent = session.events.find(
        (candidate) => candidate.id === difference.eventId,
      );
      pendingSkip = differenceEvent
        ? findCompatibleSkip(
            session,
            differenceEvent.sequence,
            options.readState?.(),
            cursor,
          )
        : undefined;
      if (pendingSkip) {
        Object.assign(completeDifference, {
          skip: {
            checkpointEventId: pendingSkip.checkpointEventId,
            index: pendingSkip.nextIndex,
          },
        });
      }
      stop();
      return completeDifference;
    };
    if (event.kind === 'hover' && payload['action'] === 'leave') {
      // A route change can remove the hovered node before its pointerout step
      // reaches the dashboard. Leaving is only marker cleanup, so it does not
      // need the old target to remain in the new route's DOM.
      await clock.advanceTo(Math.max(clock.now(), timeOf(event)));
      syncReplayVisualState(event);
      options.onInteraction?.(event, document.body);
      if (!(await restorePrimitiveChangesBetweenSteps(event, true)))
        return undefined;
      if (!(await settleNavigations(interactions[cursor + 1])))
        return undefined;
      cursor += 1;
      if (cursor >= interactions.length) {
        stop(true, false);
        options.onProgress?.(cursor, interactions.length, 'completed');
      } else {
        options.onProgress?.(
          cursor,
          interactions.length,
          running ? 'playing' : 'paused',
          nextPlaybackDelayMs(),
        );
      }
      return undefined;
    }
    const isGesture = event.kind === 'gesture';
    if (
      (!isGesture &&
        (typeof payload['selector'] !== 'string' ||
          typeof payload['action'] !== 'string')) ||
      (isGesture && !isCraftReplayTarget(payload['replayTarget']))
    ) {
      stop(true);
      options.onError?.(
        `Interaction ${event.sequence} has no replayable target or action.`,
      );
      return undefined;
    }
    const action = isGesture ? 'gesture' : String(payload['action']);
    // A navigation can complete just before its progress message reaches the
    // dashboard. After the target reloads, the recorded link no longer exists
    // in the DOM. Treat that link action as consumed when its destination is
    // already the current route, then continue from the next timeline event.
    if (
      (payload['action'] === 'click' || payload['action'] === 'pointerdown') &&
      isReplayDestinationCurrent(payload['href'])
    ) {
      await clock.advanceTo(Math.max(clock.now(), timeOf(event)));
      if (!(await restorePrimitiveChangesBetweenSteps(event))) return undefined;
      if (!(await settleNavigations(interactions[cursor + 1])))
        return undefined;
      cursor += 1;
      options.onProgress?.(
        cursor,
        interactions.length,
        running ? 'playing' : 'paused',
        nextPlaybackDelayMs(),
      );
      return undefined;
    }
    let target: HTMLElement | null;
    const replayTarget = isCraftReplayTarget(payload['replayTarget'])
      ? payload['replayTarget']
      : undefined;
    if (options.scenario) {
      // Scenario runs treat DOM targets as diagnostic unless an explicit
      // visual assertion checks them after the causal replay has completed.
      const resolution = resolveScenarioInteractionTarget(event, replayTarget);
      target = resolution.element ?? document.body ?? document.documentElement;
      if (!resolution.element)
        options.onWarning?.(
          `Scenario replay skipped an informative target (${resolution.status}) for event ${event.id}.`,
        );
    } else if (isGesture && replayTarget) {
      const resolution = ɵresolveCraftReplayTarget(replayTarget);
      target =
        resolution.status === 'resolved' &&
        resolution.element instanceof HTMLElement
          ? resolution.element
          : document.body;
      if (resolution.status !== 'resolved')
        options.onWarning?.(
          `Replay geste ${String(payload['trigger'])}: cible ${resolution.status}; aucun gestionnaire natif ne sera appelé.`,
        );
    } else if (replayTarget) {
      // Hover is presentation only, so a late or missing DOM target should
      // fall back to the recorded coordinates promptly. Waiting for a target
      // that may never render stalls single-step playback without adding any
      // causal value.
      const resolution =
        event.kind === 'hover'
          ? ɵresolveCraftReplayTarget(replayTarget)
          : await waitForCraftReplayTarget(
              replayTarget,
              // Invocation replay does not dispatch the native interaction;
              // an unresolved element is only a visual cue. Do not spend ten
              // seconds waiting for a target that cannot affect app state.
              targetWaitMs,
              skippable(),
              dispatchesInteractions && typeof payload['selector'] === 'string'
                ? payload['selector']
                : undefined,
            );
      target =
        resolution.status === 'resolved' &&
        resolution.element instanceof HTMLElement
          ? resolution.element
          : null;
      // A dispatched interaction can fall back on the recorded selector: the
      // render address carries component ordinals that vary with creation
      // order, while the element is on screen. Its handlers then run, and the
      // call oracle checks they made the recorded calls, so a wrong match is
      // a reported gap, never a silent pass.
      const selectorMatch =
        !target &&
        dispatchesInteractions &&
        event.kind !== 'hover' &&
        resolution.status === 'missing' &&
        typeof payload['selector'] === 'string'
          ? recordedSelectorMatch(payload['selector'])
          : null;
      if (selectorMatch instanceof HTMLElement) {
        target = selectorMatch;
        options.onWarning?.(
          `[Cible retrouvée par sélecteur] ${event.name ?? event.sequence} (${String(payload['selector'])}) : adresse Craft introuvable, action déclenchée sur l’élément du sélecteur enregistré.`,
        );
      }
      if (!target && event.kind === 'hover') {
        options.onWarning?.(
          `Replay Craft hover target is ${resolution.status}; showing the recorded coordinates instead.`,
        );
      } else if (!target && useInvocationReplay) {
        if (resolution.status === 'foreign-runtime') {
          stop(true);
          options.onError?.(
            `Replay Craft target is ${resolution.status}; the interaction cannot be replayed safely.`,
          );
          return undefined;
        }
        // Invocation replay reproduces Craft calls separately from DOM input.
        // A target with an unstable render identity cannot safely be resolved
        // to an element, but its native interaction is only a visual cue here;
        // keep the timeline moving and use the recorded coordinates.
        target = document.body;
        options.onWarning?.(
          dispatchesInteractions
            ? `[Interaction non prouvée] Cible Craft ${resolution.status} pour ${event.name ?? event.sequence} : action rejouée par invocation, sans ses gestionnaires.`
            : `Replay Craft target is ${resolution.status}; showing the recorded coordinates instead.`,
        );
      } else if (!target) {
        stop(true);
        options.onError?.(
          `Replay Craft target is ${resolution.status}; the interaction was not dispatched.`,
        );
        return undefined;
      }
    } else if (event.kind === 'hover') {
      // Unowned DOM keeps the explicit selector fallback. Craft-owned targets
      // never silently fall through to a potentially different CSS match.
      const candidate = safeQuerySelector(payload['selector'] as string);
      target = candidate instanceof HTMLElement ? candidate : null;
      if (!target)
        options.onWarning?.(
          `Replay hover target selector was not found: ${payload['selector']}. Showing the recorded coordinates instead.`,
        );
    } else {
      try {
        document.querySelector(payload['selector'] as string);
      } catch {
        stop(true);
        options.onError?.(
          `Replay target selector is invalid or not found: ${payload['selector']}`,
        );
        return undefined;
      }
      target = await waitForReplayTarget(
        payload['selector'] as string,
        // A missing CSS selector in invocation replay is a journal note, not
        // a reason to stall the recorded Craft calls behind this visual cue.
        targetWaitMs,
        skippable(),
      );
      if (!target) {
        if (useInvocationReplay) {
          // Native interactions are presentation cues during invocation replay:
          // their handlers are deliberately not dispatched. A positional CSS
          // selector can drift when runtime-only DOM (such as the loop-guard
          // alert) is added, so keep the timeline moving and show the recorded
          // coordinates instead of treating that missing cue as a replay gap.
          target = document.body;
          options.onWarning?.(
            dispatchesInteractions
              ? `[Interaction non prouvée] Sélecteur introuvable pour ${event.name ?? event.sequence} (${payload['selector']}) : action rejouée par invocation, sans ses gestionnaires.`
              : `Replay target selector was not found: ${payload['selector']}. Showing the recorded coordinates instead.`,
          );
        } else {
          stop(true);
          options.onError?.(
            `Replay target selector is invalid or not found: ${payload['selector']}`,
          );
          return undefined;
        }
      }
    }
    await clock.advanceTo(Math.max(clock.now(), timeOf(event)));
    recordedResponseResolver?.advanceTo(timeOf(event));
    await options.onTimelineAdvance?.(timeOf(event));
    if (event.kind === 'hover') {
      // Hover is a visual cue only. Dispatching pointer events here would run
      // application handlers a second time; the recorded Craft calls remain
      // the sole source of their effects during invocation replay.
      nativeControlPresentation.sync(event, target ?? document.body);
      syncReplayVisualState(event);
      options.onInteraction?.(event, target ?? document.body);
      if (!(await restorePrimitiveChangesBetweenSteps(event))) return undefined;
      if (
        interactions[cursor + 1] &&
        !(await settleNavigations(interactions[cursor + 1]))
      )
        return undefined;
      cursor += 1;
      if (cursor >= interactions.length) {
        // A visual-only hover can be the final replay step even when the
        // preceding click started async route work. Drain the Craft calls
        // causally linked to that click before declaring playback complete.
        const trailingEvents = session.events.filter(
          (candidate) =>
            candidate.sequence > event.sequence &&
            (candidate.kind === 'craft' ||
              candidate.kind === 'http' ||
              candidate.state !== undefined),
        );
        for (const trailingEvent of trailingEvents) {
          if (!(await waitForPlaybackTime(timeOf(trailingEvent)))) break;
          await clock.advanceTo(Math.max(clock.now(), timeOf(trailingEvent)));
          recordedResponseResolver?.advanceTo(timeOf(trailingEvent));
          await options.onTimelineAdvance?.(timeOf(trailingEvent));
          if (
            trailingEvent.kind === 'primitive' &&
            trailingEvent.name === 'primitive-change' &&
            trailingEvent.state !== undefined
          )
            applyRecordedChange(trailingEvent);
          await Promise.resolve();
        }
        if (!(await settleNavigations(undefined))) return undefined;
        await Promise.all(pendingInvocationTasks);
        if (pendingInvocationError !== undefined) throw pendingInvocationError;
        const trailingDifference = await checkRecomputedState();
        if (trailingDifference) return trailingDifference;
        stop(true, false);
        options.onProgress?.(cursor, interactions.length, 'completed');
      } else {
        options.onProgress?.(
          cursor,
          interactions.length,
          running ? 'playing' : 'paused',
          nextPlaybackDelayMs(),
        );
      }
      return undefined;
    }
    if (!target) return undefined;
    installRecordedFetchReplay();
    // The element was found: its handlers run, nothing is invoked for them.
    // A field whose text was not recorded (values are kept only when the app
    // opts in, never for a password) cannot be typed again: dispatching its
    // input would run the handler on an empty field and report a false gap.
    // Its state is restored from the recording instead, and the journal says so.
    const typedValueMissing =
      dispatchesInteractions &&
      (action === 'input' || action === 'change') &&
      typeof payload['value'] !== 'string' &&
      typeof payload['checked'] !== 'boolean' &&
      (target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement);
    if (typedValueMissing)
      options.onWarning?.(
        `[Saisie non enregistrée] ${action} (${String(payload['selector'] ?? event.name ?? event.sequence)}) : valeur restaurée depuis l'enregistrement, gestionnaires non exécutés.`,
      );
    const dispatchNatively =
      dispatchesInteractions &&
      !isGesture &&
      target !== document.body &&
      !typedValueMissing;
    if (dispatchesInteractions && isGesture)
      options.onWarning?.(
        `[Interaction non prouvée] Geste ${String(payload['trigger'])} rejoué par invocation, sans ses gestionnaires.`,
      );
    lastActionDispatched = dispatchNatively;
    if (typeof payload['value'] === 'string' && 'value' in target) {
      (target as HTMLInputElement).value = payload['value'];
      // The value is restored for presentation only. State changes are restored
      // from the recorded primitive snapshot or produced by a Craft invocation.
      // A dispatched interaction replays the recorded input or change itself
      // (once): the other one has its own recorded event when a handler
      // listens to it, so firing it here would run that handler twice.
      if (!useInvocationReplay && !dispatchNatively) {
        for (const type of ['input', 'change'])
          if (type !== action)
            target.dispatchEvent(new Event(type, { bubbles: true }));
      }
    }
    if (
      typeof payload['checked'] === 'boolean' &&
      target instanceof HTMLInputElement &&
      (target.type === 'checkbox' || target.type === 'radio')
    ) {
      target.checked = payload['checked'];
    }
    const init: KeyboardEventInit & MouseEventInit & PointerEventInit = {
      bubbles: true,
      cancelable: true,
      ...(typeof payload['key'] === 'string'
        ? { key: payload['key'], code: payload['code'] as string | undefined }
        : {}),
      ...(typeof payload['button'] === 'number'
        ? { button: payload['button'] }
        : {}),
      ...(typeof payload['clientX'] === 'number'
        ? { clientX: payload['clientX'] }
        : {}),
      ...(typeof payload['clientY'] === 'number'
        ? { clientY: payload['clientY'] }
        : {}),
      ...(typeof payload['pointerId'] === 'number'
        ? { pointerId: payload['pointerId'] }
        : {}),
      ...(typeof payload['pointerType'] === 'string'
        ? { pointerType: payload['pointerType'] }
        : {}),
      ...(typeof payload['isPrimary'] === 'boolean'
        ? { isPrimary: payload['isPrimary'] }
        : {}),
    };
    const scrollSettlers: Promise<void>[] = [];
    if (
      typeof payload['scrollX'] === 'number' &&
      typeof payload['scrollY'] === 'number' &&
      (window.scrollX !== payload['scrollX'] ||
        window.scrollY !== payload['scrollY'])
    ) {
      scrollSettlers.push(
        writeAndWaitForScroll(window, () =>
          window.scrollTo({
            left: payload['scrollX'] as number,
            top: payload['scrollY'] as number,
            behavior: 'instant',
          }),
        ),
      );
    }
    if (Array.isArray(payload['scrollAncestors'])) {
      for (const scrollState of payload['scrollAncestors']) {
        if (
          !isRecord(scrollState) ||
          typeof scrollState['selector'] !== 'string' ||
          typeof scrollState['scrollLeft'] !== 'number' ||
          typeof scrollState['scrollTop'] !== 'number'
        )
          continue;
        // The event's ancestor scroll positions are also cosmetic. Do not
        // block a real interaction while waiting for a stale ancestor.
        const candidate = safeQuerySelector(scrollState['selector']);
        const scroller = candidate instanceof HTMLElement ? candidate : null;
        if (!scroller) {
          options.onWarning?.(
            `Replay scroll target selector is invalid or not found; skipped scroll restoration: ${scrollState['selector']}`,
          );
          continue;
        }
        if (
          scroller.scrollLeft !== scrollState['scrollLeft'] ||
          scroller.scrollTop !== scrollState['scrollTop']
        ) {
          scrollSettlers.push(
            writeAndWaitForScroll(scroller, () => {
              scroller.scrollLeft = scrollState['scrollLeft'] as number;
              scroller.scrollTop = scrollState['scrollTop'] as number;
            }),
          );
        }
      }
    }
    await Promise.all(scrollSettlers);
    nativeControlPresentation.sync(event, target, options.onWarning);
    options.onInteraction?.(event, target);
    const native = action.startsWith('key')
      ? new KeyboardEvent(action, init)
      : action.startsWith('pointer') && typeof PointerEvent !== 'undefined'
        ? new PointerEvent(action, init)
        : action.startsWith('mouse') || MOUSE_ACTIONS.has(action)
          ? new MouseEvent(action, {
              ...init,
              // The click count a handler reads to tell a double click apart.
              detail: action === 'dblclick' ? 2 : action === 'click' ? 1 : 0,
            })
          : new Event(action, init);
    // What runs now must not read a state still held back by a loading page.
    flushHeldChanges();
    let navigationTask: Promise<void> | undefined;
    let replayInvocationsBySequence: Map<number, SendContextEvent> | undefined;
    // Preparation can reload or restore the target and take much longer than
    // any recorded gap. The interaction timeline begins when the first action
    // is dispatched, so setup time must not consume its recorded delays.
    if (cursor === startingCursor && running)
      playbackEpoch = performance.now() - (timeOf(event) - firstTime);
    if ((!useInvocationReplay && !isGesture) || dispatchNatively) {
      // The browser sets a field and fires its event in the same task. Here
      // the scroll and the timeline were awaited in between: a render of the
      // app (a select's options marking the state's choice) can have put the
      // previous value back. The recorded one is set again, right before.
      if (
        typeof payload['value'] === 'string' &&
        'value' in target &&
        (target as HTMLInputElement).value !== payload['value']
      )
        (target as HTMLInputElement).value = payload['value'];
      if (
        typeof payload['checked'] === 'boolean' &&
        target instanceof HTMLInputElement &&
        (target.type === 'checkbox' || target.type === 'radio')
      )
        target.checked = payload['checked'];
      target.dispatchEvent(native);
    } else if (useInvocationReplay) {
      const navigation =
        intervalEvents.find(
          (candidate) =>
            candidate.kind === 'navigation' &&
            candidate.phase === 'started' &&
            typeof candidate.payload === 'object' &&
            candidate.payload !== null &&
            typeof (candidate.payload as Record<string, unknown>)['url'] ===
              'string',
        ) ??
        session.events.find((candidate) =>
          navigationMatchesHref(candidate, href),
        );
      if (navigation) {
        const payload = navigation.payload as Record<string, unknown>;
        const recordedOptions = isRecord(payload['navigationOptions'])
          ? payload['navigationOptions']
          : {};
        const navigationOptions = {
          ...(typeof recordedOptions['replaceUrl'] === 'boolean'
            ? { replaceUrl: recordedOptions['replaceUrl'] }
            : {}),
          ...(typeof recordedOptions['skipLocationChange'] === 'boolean'
            ? { skipLocationChange: recordedOptions['skipLocationChange'] }
            : {}),
        };
        // Start routing without holding the replay timeline. Guards, resolvers,
        // or loaders can wait on virtual time and recorded events that follow
        // NavigationStart; awaiting the router here would deadlock those waits.
        const navigationUrl = String(payload['url']);
        navigationTask = Promise.resolve().then(() =>
          options.navigateToRecordedRoute?.(navigationUrl, navigationOptions),
        );
        // Checked once the interval is over, or later if it is still loading.
        trackNavigation(navigationTask, navigationUrl, navigation);
      } else {
        const replayCalls =
          plannedCommand?.kind === 'invoke'
            ? rootReplayInvocationEvents(intervalEvents)
            : [];
        const sourceEmissionWithoutInvocation = intervalEvents.some(
          (candidate) =>
            candidate.kind === 'custom' &&
            candidate.phase === 'emitted' &&
            candidate.source === 'source$' &&
            !isReplayInvocationEvent(candidate),
        );
        const documentReloads = intervalEvents.filter(
          isDocumentReloadInvocation,
        );
        const mismatchedCorrelations = intervalEvents.filter(
          (candidate) =>
            (candidate.kind === 'craft' || candidate.kind === 'http') &&
            event.correlationId !== undefined &&
            candidate.correlationId !== event.correlationId,
        );
        const deferredActivationRecorded = session.events.some(
          (candidate) =>
            candidate.kind === 'defer' &&
            candidate.phase === 'started' &&
            candidate.sequence > event.sequence &&
            (followingInteraction === undefined ||
              candidate.sequence < followingInteraction.sequence ||
              (candidate.id === followingInteraction.id &&
                followingInteraction.kind === 'defer')),
        );
        const routeLoadRecorded =
          intervalEvents.some((candidate) => candidate.kind === 'route-load') ||
          (typeof followingHref === 'string' &&
            session.events.some((candidate) =>
              routeLoadMatchesHref(candidate, followingHref),
            ));
        const recordedWriteRequests = intervalEvents.filter((candidate) => {
          if (
            candidate.kind !== 'http' ||
            candidate.phase !== 'started' ||
            !event.correlationId ||
            candidate.correlationId !== event.correlationId ||
            !isRecord(candidate.payload) ||
            candidate.payload['source'] !== 'browser-fetch'
          )
            return false;
          const method =
            typeof candidate.payload['method'] === 'string'
              ? candidate.payload['method'].toUpperCase()
              : 'GET';
          if (method === 'GET' || method === 'HEAD') return false;
          return session.events.some(
            (terminal) =>
              terminal.kind === 'http' &&
              terminal.operationId === candidate.operationId &&
              (terminal.phase === 'succeeded' || terminal.phase === 'failed'),
          );
        });
        if (replayCalls.length === 0 && isGesture)
          options.onWarning?.(
            `[Invocation non exécutée] Appui long enregistré (${String(payload['trigger'])}, corrélation ${event.correlationId ?? 'absente'}), mais aucun appel Craft rejouable n'est associé. Le handler natif n'a pas été exécuté.`,
          );
        else if (
          replayCalls.length === 0 &&
          sourceEmissionWithoutInvocation &&
          target !== document.body
        )
          // Older recordings contain source$ emissions without replay metadata.
          // Dispatch their recorded native action once to preserve behavior.
          target.dispatchEvent(native);
        else if (documentReloads.length > 0)
          options.onWarning?.(
            `Document reload recorded for ${event.name ?? event.sequence} is a session boundary and was not executed during replay. Resume from a new recording after the page reload.`,
          );
        else if (mismatchedCorrelations.length > 0)
          options.onWarning?.(
            `[Corrélation incompatible] Interaction ${event.name ?? event.sequence}, corrélation ${event.correlationId ?? 'absente'}; ${mismatchedCorrelations.length} appel(s) de l’intervalle portent une autre corrélation et n’ont pas été rejoués.`,
          );
        else if (replayCalls.length === 0 && recordedWriteRequests.length > 0)
          // Older recordings may contain a correlated, completed write but no
          // replayInvocation metadata for the query or mutation that issued it.
          // Dispatch only with recorded write evidence; invocation replay's
          // network guard supplies the captured response and blocks live I/O.
          target.dispatchEvent(native);
        else if (
          replayCalls.length === 0 &&
          !deferredActivationRecorded &&
          !routeLoadRecorded &&
          documentReloads.length === 0 &&
          action === 'click'
        )
          options.onWarning?.(
            `[Invocation non exécutée] Aucun appel Craft ni activation différée enregistrés après le clic ${event.name ?? event.sequence} (corrélation ${event.correlationId ?? 'absente'}).`,
          );
        replayInvocationsBySequence = new Map(
          replayCalls.map((call) => [call.sequence, call]),
        );
      }
    }
    let expectedCallIndex = 0;
    let settleDeadline =
      realDateNow() +
      Math.max(0, Math.min(options.settleTimeoutMs ?? 2500, 30_000));
    const observedCalls = () =>
      options
        .observedEvents?.()
        .slice(observedBefore)
        .filter(
          (candidate) => candidate.kind === 'craft' && isComparable(candidate),
        ) ?? [];
    const waitForObservedCall = async (index: number): Promise<boolean> => {
      while (
        realDateNow() < settleDeadline &&
        observedCalls().length <= index
      ) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return observedCalls().length > index;
    };
    const waitForObservedRouteLoad = async (
      expected: SendContextEvent,
    ): Promise<SendContextEvent | undefined> => {
      const expectedPayload = isRecord(expected.payload)
        ? expected.payload
        : undefined;
      if (!expectedPayload) return undefined;
      const expectedOperationId = expected.operationId;
      const findObserved = (): SendContextEvent | undefined => {
        const routeCandidates =
          options
            .observedEvents?.()
            // Route loaders can run while the replay target resumes bootstrap,
            // before the first interaction starts. Keep those observations in
            // the run-wide comparison window instead of dropping them at each
            // interaction boundary.
            .slice(baselineEvents)
            .filter((candidate) => {
              const actualPayload = isRecord(candidate.payload)
                ? candidate.payload
                : undefined;
              return (
                candidate.kind === 'route-load' &&
                candidate.phase === expected.phase &&
                actualPayload?.['replay'] === true &&
                actualPayload['routePath'] === expectedPayload['routePath'] &&
                (expectedPayload['phase'] === undefined ||
                  actualPayload['phase'] === expectedPayload['phase']) &&
                (expectedPayload['targetUrl'] === undefined ||
                  actualPayload['targetUrl'] === expectedPayload['targetUrl'])
              );
            }) ?? [];
        const commandCandidates = expectedOperationId
          ? routeCandidates.filter((candidate) => {
              const actualPayload = isRecord(candidate.payload)
                ? candidate.payload
                : undefined;
              return (
                actualPayload?.['replayCommandOperationId'] ===
                expectedOperationId
              );
            })
          : [];
        const candidates =
          commandCandidates.length > 0 ? commandCandidates : routeCandidates;
        if (
          candidates.length === 0 &&
          (navigationTask || navigationsInFlight.length > 0) &&
          options.navigateToRecordedRoute
        )
          return undefined;
        if (!candidates?.length) return undefined;
        const pairedOperationId = expectedOperationId
          ? observedRouteOperationIds.get(expectedOperationId)
          : undefined;
        if (pairedOperationId) {
          return candidates.find(
            (candidate) => candidate.operationId === pairedOperationId,
          );
        }
        const available = candidates.filter(
          (candidate) =>
            !candidate.operationId ||
            !usedObservedRouteOperationIds.has(candidate.operationId),
        );
        const distinctAvailable = new Set(
          available.flatMap((candidate) =>
            candidate.operationId ? [candidate.operationId] : [],
          ),
        );
        if (expectedOperationId && distinctAvailable.size > 1) {
          ambiguousRouteOperationIds.add(expectedOperationId);
          return undefined;
        }
        const observed = available[0];
        if (expectedOperationId && observed?.operationId) {
          observedRouteOperationIds.set(
            expectedOperationId,
            observed.operationId,
          );
          usedObservedRouteOperationIds.add(observed.operationId);
        }
        return observed;
      };
      const deadline = realDateNow() + 2_500;
      while (realDateNow() < deadline) {
        const observed = findObserved();
        if (observed) return observed;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return undefined;
    };
    const missingRouteStarts: SendContextEvent[] = [];
    const observedPendingOperationIds = new Map<string, string>();
    const usedObservedPendingOperationIds = new Set<string>();
    const ambiguousPendingOperationIds = new Set<string>();
    const waitForObservedPending = async (
      expected: SendContextEvent,
    ): Promise<SendContextEvent | undefined> => {
      const expectedPayload = isRecord(expected.payload)
        ? expected.payload
        : undefined;
      if (!expectedPayload) return undefined;
      const deadline = realDateNow() + 2_500;
      while (realDateNow() < deadline) {
        const candidates =
          options
            .observedEvents?.()
            .slice(observedBefore)
            .filter((candidate) => {
              const payload = isRecord(candidate.payload)
                ? candidate.payload
                : undefined;
              return (
                candidate.kind === 'pending' &&
                candidate.phase === expected.phase &&
                payload?.['replay'] === true &&
                payload['source'] === expectedPayload['source'] &&
                payload['mode'] === expectedPayload['mode']
              );
            }) ?? [];
        const pairedOperationId = expected.operationId
          ? observedPendingOperationIds.get(expected.operationId)
          : undefined;
        const available = pairedOperationId
          ? []
          : candidates.filter(
              (candidate) =>
                !candidate.operationId ||
                !usedObservedPendingOperationIds.has(candidate.operationId),
            );
        const distinctAvailable = new Set(
          available.flatMap((candidate) =>
            candidate.operationId ? [candidate.operationId] : [],
          ),
        );
        if (expected.operationId && distinctAvailable.size > 1) {
          ambiguousPendingOperationIds.add(expected.operationId);
          return undefined;
        }
        const observed = pairedOperationId
          ? candidates.find(
              (candidate) => candidate.operationId === pairedOperationId,
            )
          : candidates.find(
              (candidate) =>
                !candidate.operationId ||
                !usedObservedPendingOperationIds.has(candidate.operationId),
            );
        if (observed) {
          if (
            expected.phase === 'started' &&
            expected.operationId &&
            observed.operationId
          )
            observedPendingOperationIds.set(
              expected.operationId,
              observed.operationId,
            );
          if (observed.operationId)
            usedObservedPendingOperationIds.add(observed.operationId);
          return observed;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return undefined;
    };
    let lastExpectedState: unknown;
    const verifiedState: Record<string, unknown> = {};
    // Owners (service and state, without instance counters) of the methods
    // this step replays: only their state is checked under verifyRecordedState.
    const replayedMethodOwners = new Set(
      intervalEvents.flatMap((candidate) => {
        const invocation = isRecord(candidate.payload)
          ? candidate.payload['replayInvocation']
          : undefined;
        return candidate.kind === 'craft' &&
          candidate.phase === 'started' &&
          isRecord(invocation) &&
          typeof invocation['address'] === 'string'
          ? [ownerOfAddress(invocation['address'])]
          : [];
      }),
    );
    let verifiedEvent: SendContextEvent | undefined;
    lastReplayedOwners = replayedMethodOwners;
    /**
     * The root calls recorded after a dispatched action that its handlers did
     * not make. Looked at before the state they produce: a missing call is the
     * cause, and a state gap its consequence.
     */
    const missingRecordedCalls = async (
      recorded: readonly SendContextEvent[],
    ): Promise<Omit<ReplayDifference, 'recovery'> | undefined> => {
      if (!dispatchNatively || !options.observedEvents) return undefined;
      const expectedCalls = [
        ...new Set(rootReplayInvocationEvents(recorded).map(invocationAddress)),
      ];
      const observedAddresses = () =>
        new Set(
          (options.observedEvents?.() ?? [])
            .slice(observedBefore)
            .filter(isReplayInvocationEvent)
            .map(invocationAddress),
        );
      let observed = observedAddresses();
      while (
        expectedCalls.some((address) => !observed.has(address)) &&
        realDateNow() < settleDeadline
      ) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        observed = observedAddresses();
      }
      const missing = expectedCalls.filter((address) => !observed.has(address));
      if (missing.length === 0) return undefined;
      return {
        eventId: event.id,
        expected: { calls: expectedCalls },
        actual: { calls: [...observed].sort(), missing },
      };
    };
    for (const intervalEvent of intervalEvents) {
      if (intervalEvent.kind === 'route-load') {
        if (!(await waitForPlaybackTime(timeOf(intervalEvent))))
          return undefined;
        await clock.advanceTo(Math.max(clock.now(), timeOf(intervalEvent)));
        const observed = await waitForObservedRouteLoad(intervalEvent);
        const expectedPayload = isRecord(intervalEvent.payload)
          ? intervalEvent.payload
          : {};
        const actualPayload = isRecord(observed?.payload)
          ? observed.payload
          : {};
        if (!observed && intervalEvent.phase === 'started') {
          missingRouteStarts.push(intervalEvent);
        } else if (
          !observed &&
          intervalEvent.phase === 'succeeded' &&
          (navigationTask || navigationsInFlight.length > 0) &&
          options.navigateToRecordedRoute
        ) {
          // The router promise is the authoritative terminal result when this
          // route's lazy loader does not publish a replay observation. Let the
          // timeline advance before awaiting guards and resolvers below.
        } else if (
          !observed ||
          expectedPayload['outcome'] !== actualPayload['outcome']
        ) {
          const category = observed
            ? 'Résultat différent'
            : intervalEvent.operationId &&
                ambiguousRouteOperationIds.has(intervalEvent.operationId)
              ? 'Corrélation ambiguë'
              : 'Observation absente';
          options.onWarning?.(
            `[${category}] Chargement de route ${intervalEvent.operationId ?? intervalEvent.sequence} (${String(expectedPayload['routePath'])}) ${intervalEvent.phase}: attendu ${String(expectedPayload['outcome'] ?? 'started')} · corrélation ${intervalEvent.correlationId ?? 'absente'}; observé ${String(actualPayload['outcome'] ?? 'absent')} · opération ${observed?.operationId ?? 'absente'} · corrélation ${observed?.correlationId ?? 'absente'}.`,
          );
        }
        continue;
      }
      if (intervalEvent.kind === 'pending') {
        if (!(await waitForPlaybackTime(timeOf(intervalEvent))))
          return undefined;
        await clock.advanceTo(Math.max(clock.now(), timeOf(intervalEvent)));
        const observed = await waitForObservedPending(intervalEvent);
        const expectedPending = isRecord(intervalEvent.payload)
          ? intervalEvent.payload
          : {};
        const actualPending = isRecord(observed?.payload)
          ? observed.payload
          : {};
        if (
          !observed ||
          expectedPending['transition'] !== actualPending['transition'] ||
          (intervalEvent.phase === 'started' &&
            expectedPending['fallbackRendered'] !==
              actualPending['fallbackRendered'])
        )
          options.onWarning?.(
            `[${observed ? 'Résultat différent' : intervalEvent.operationId && ambiguousPendingOperationIds.has(intervalEvent.operationId) ? 'Corrélation ambiguë' : 'Observation absente'}] Transition pending ${intervalEvent.operationId ?? intervalEvent.sequence} (${String(expectedPending['source'] ?? 'unknown')}) ${intervalEvent.phase}: attendu ${String(expectedPending['transition'])}${intervalEvent.phase === 'started' ? `, fallback affiché ${String(expectedPending['fallbackRendered'])}` : ''} · corrélation ${intervalEvent.correlationId ?? 'absente'}; observé ${observed ? `${String(actualPending['transition'])}${intervalEvent.phase === 'started' ? `, fallback affiché ${String(actualPending['fallbackRendered'])}` : ''} · opération ${observed.operationId ?? 'absente'} · corrélation ${observed.correlationId ?? 'absente'}` : 'plusieurs opérations candidates ou aucune observation'}.`,
          );
        continue;
      }
      // Start each recorded root call only when the timeline reaches its
      // recorded position. The visual click above never dispatches to the app,
      // and overlapping asynchronous roots can otherwise reorder state changes.
      if (
        replayInvocationsBySequence?.has(intervalEvent.sequence) &&
        options.invokeRecordedMethod
      ) {
        const recordedCall = replayInvocationsBySequence.get(
          intervalEvent.sequence,
        )!;
        // The call is handed the element of its recorded event: a page just
        // reloaded may not have rendered it yet. Waiting here holds the
        // timeline, so the clock stays put until the call is made. An element
        // still missing is reported by the call itself.
        for (const target of replayedEventTargets(recordedCall)) {
          if (ɵresolveCraftReplayTarget(target).status !== 'missing') continue;
          const waitStartedAt = realDateNow();
          await waitForCraftReplayTarget(
            target,
            options.interactionTargetTimeoutMs,
            () => terminated,
          );
          if (terminated) return undefined;
          // The time spent waiting is not time the calls took to settle.
          settleDeadline += realDateNow() - waitStartedAt;
        }
        flushHeldChanges();
        pendingInvocationTasks.push(
          Promise.resolve()
            .then(() => options.invokeRecordedMethod!(recordedCall))
            .then(() => undefined)
            .catch((error: unknown) => {
              pendingInvocationError ??= error;
            }),
        );
      }
      const isCraftCall =
        intervalEvent.kind === 'craft' && isComparable(intervalEvent);
      // Keep the target's virtual timers aligned with the recording's wall
      // time. Advancing straight to a query's recorded success would resolve
      // craftSleep immediately and reveal its value too early during playback.
      if (!(await waitForPlaybackTime(timeOf(intervalEvent)))) return undefined;
      await clock.advanceTo(Math.max(clock.now(), timeOf(intervalEvent)));
      recordedResponseResolver?.advanceTo(timeOf(intervalEvent));
      await options.onTimelineAdvance?.(timeOf(intervalEvent));
      const isRecordedPrimitiveChange =
        intervalEvent.kind === 'primitive' &&
        intervalEvent.name === 'primitive-change' &&
        intervalEvent.state !== undefined;
      const ownedByReplayedMethod =
        isRecordedPrimitiveChange &&
        ((options.verifyRecordedState === true &&
          options.readState !== undefined &&
          !options.scenario &&
          replayedMethodOwners.has(stateOwner(intervalEvent))) ||
          isRecomputedChange(intervalEvent, replayedMethodOwners));
      if (ownedByReplayedMethod) {
        // The replay calls this method itself: its state must come out of the
        // call, so it is checked, not restored. Checked once the interval is
        // over (below): the effect may wait on a later recorded response.
        if (isRecord(intervalEvent.state))
          Object.assign(verifiedState, intervalEvent.state);
        verifiedEvent = intervalEvent;
      } else if (isRecordedPrimitiveChange && options.restoreState) {
        restoreRecordedState(intervalEvent);
      } else if (
        intervalEvent.state !== undefined &&
        options.readState &&
        !options.scenario
      ) {
        lastExpectedState = intervalEvent.state;
        // A recorded snapshot of the state can follow an answer still on its
        // way in the replay.
        const actualState = await settleReplayState(
          intervalEvent.state,
          options.readState,
          options.settleTimeoutMs,
          0,
        );
        if (hasReplayStateDifference(intervalEvent.state, actualState)) {
          const missingCalls = await missingRecordedCalls(
            intervalEvents.filter(
              (candidate) => candidate.sequence < intervalEvent.sequence,
            ),
          );
          if (missingCalls)
            return reportDifference(
              missingCalls,
              intervalEvent.state,
              cursor + 1,
            );
          return reportDifference(
            {
              eventId: intervalEvent.id,
              expected: intervalEvent.state,
              actual: actualState,
            },
            intervalEvent.state,
            cursor + 1,
          );
        }
      } else if (intervalEvent.state !== undefined && !options.scenario) {
        lastExpectedState = intervalEvent.state;
        const difference = options.onDifference?.(intervalEvent);
        if (difference) {
          return reportDifference(difference, intervalEvent.state, cursor + 1);
        }
      }
      if (isCraftCall) {
        if (!(await waitForObservedCall(expectedCallIndex))) break;
        expectedCallIndex += 1;
      }
    }
    if (!(await settleNavigations(followingInteraction))) return undefined;
    // A button whose handler no longer calls the method, or calls another one,
    // stops here.
    const missingCalls = await missingRecordedCalls(intervalEvents);
    if (missingCalls)
      return reportDifference(missingCalls, undefined, cursor + 1);
    if (verifiedEvent && options.readState) {
      // Replayed calls and the responses they consumed may still be settling.
      const actualState = await settleReplayState(
        verifiedState,
        options.readState,
        options.settleTimeoutMs,
      );
      if (hasReplayStateDifference(verifiedState, actualState))
        return reportDifference(
          {
            eventId: verifiedEvent.id,
            expected: verifiedState,
            actual: pickReplayState(verifiedState, actualState),
          },
          verifiedState,
          cursor + 1,
        );
    }
    for (const missingStart of missingRouteStarts) {
      const payload = isRecord(missingStart.payload)
        ? missingStart.payload
        : {};
      const operationId = missingStart.operationId;
      const operationObserved =
        Boolean(
          (navigationTask || navigationsInFlight.length > 0) &&
            options.navigateToRecordedRoute,
        ) ||
        options
          .observedEvents?.()
          .slice(observedBefore)
          .some((candidate) => {
            const candidatePayload = isRecord(candidate.payload)
              ? candidate.payload
              : undefined;
            return (
              candidate.kind === 'route-load' &&
              (operationId
                ? candidate.operationId ===
                  observedRouteOperationIds.get(operationId)
                : candidatePayload?.['routePath'] === payload['routePath']) &&
              (candidate.phase === 'succeeded' ||
                candidate.phase === 'failed') &&
              candidatePayload?.['replay'] === true
            );
          });
      if (!operationObserved)
        options.onWarning?.(
          `[${operationId && ambiguousRouteOperationIds.has(operationId) ? 'Corrélation ambiguë' : 'Observation absente'}] Chargement de route ${operationId ?? missingStart.sequence} (${String(payload['routePath'])}, corrélation ${missingStart.correlationId ?? 'absente'}) : aucune phase observée associable sans ambiguïté à cette opération.`,
        );
    }
    if (options.mode === 'diagnostic' && plannedCommand) {
      const actualEvents = (options.observedEvents?.() ?? []).filter(
        (candidate) => !observedBeforeIds.has(candidate.id),
      );
      const expected = plannedCommand.expected;
      const missing = expected.filter(
        (observation) => !replayObservationSatisfied(observation, actualEvents),
      );
      const unexpected = actualEvents.filter(
        (candidate) =>
          !expected.some((observation) =>
            replayObservationSatisfied(observation, [candidate]),
          ),
      );
      options.onDiagnostic?.({
        commandId: plannedCommand.id,
        expectedCount: expected.length,
        observedCount: actualEvents.length,
        missing: missing.map(
          (observation) =>
            `${observation.kind}:${observation.phase}:${observation.eventId}`,
        ),
        unexpected: unexpected.map(
          (candidate) => `${candidate.kind}:${candidate.phase}:${candidate.id}`,
        ),
      });
    }
    cursor += 1;
    if (cursor >= interactions.length) {
      await Promise.all(pendingInvocationTasks);
      if (pendingInvocationError !== undefined) throw pendingInvocationError;
    }
    if (options.observedEvents) {
      const observed = observedCalls();
      const mismatch = findCraftCallMismatch(expectedCalls, observed);
      if (mismatch) {
        return reportDifference(
          {
            eventId:
              mismatch.expected?.id ??
              `observed-${mismatch.actual?.sequence ?? cursor}`,
            expected: mismatch.expected ?? null,
            actual: mismatch.actual ?? null,
          },
          lastExpectedState,
          cursor,
        );
      }
    }
    if (cursor >= interactions.length) {
      stop(true, false);
      options.onProgress?.(cursor, interactions.length, 'completed');
    } else {
      options.onProgress?.(
        cursor,
        interactions.length,
        running ? 'playing' : 'paused',
        nextPlaybackDelayMs(),
      );
    }
    return undefined;
  };
  const nextPlaybackDelayMs = (): number | undefined => {
    const next = interactions[cursor];
    if (!running || !next) return undefined;
    const elapsed =
      playbackEpoch === undefined ? 0 : performance.now() - playbackEpoch;
    return Math.max(0, timeOf(next) - firstTime - elapsed);
  };
  const advance = async (): Promise<void> => {
    if (!running) return;
    const selectorIssue = orchestrationPlan.issues.find(
      (issue) => issue.code === 'invalid-selector',
    );
    if (selectorIssue) {
      stop(true);
      options.onError?.(
        `Replay plan preflight failed: ${selectorIssue.message}`,
      );
      return;
    }
    const next = interactions[cursor];
    if (!next) {
      stop(true, false);
      options.onProgress?.(cursor, interactions.length, 'completed');
      return;
    }
    // Schedule against one monotonic playback timeline. `step()` can spend
    // real time waiting for the app to settle; adding a fresh full interval
    // after it returns would accumulate that work and make the replay drift.
    const delay = nextPlaybackDelayMs() ?? 0;
    timer = setTimeout(async () => {
      if (!running) return;
      playbackStepInFlight = true;
      let difference: ReplayDifference | undefined;
      const interaction = interactions[cursor];
      const command = interaction
        ? orchestrationPlan.commands.find(
            (candidate) => candidate.sequence === interaction.sequence,
          )
        : undefined;
      const fallbackCommand: ReplayCommand | undefined =
        interaction && !command
          ? {
              id: `command:${interaction.id}`,
              operationId:
                interaction.operationId ?? `replay:${interaction.id}`,
              kind: 'dispatch',
              sequence: interaction.sequence,
              atMs: timeOf(interaction),
              dependsOn: [],
              payload: isRecord(interaction.payload) ? interaction.payload : {},
              expected: [],
            }
          : undefined;
      const executable = command ?? fallbackCommand;
      const completedCommandIds = orchestrationPlan.commands
        .filter(
          (candidate) =>
            candidate.kind === 'restore-snapshot' ||
            (interaction !== undefined &&
              candidate.sequence < interaction.sequence),
        )
        .map((candidate) => candidate.id);
      try {
        if (!executable) {
          stop(true);
          options.onProgress?.(cursor, interactions.length, 'completed');
          return;
        }
        const result = await executeReplayPlan(
          {
            version: orchestrationPlan.version,
            status: 'replayable',
            // `step()` pairs runtime operation IDs to their recorded
            // counterparts by correlation and already waits for invocation,
            // navigation, route-load, and pending outcomes. Rechecking the
            // archive's raw operation IDs here would create a second, weaker
            // barrier that can reject a correctly paired runtime operation.
            commands: [{ ...executable, expected: [] }],
            observations: [],
            issues: [],
          },
          {
            completedCommandIds,
            observations: () => options.observedEvents?.() ?? [],
            execute: async () => {
              difference = await step();
              if (difference)
                throw new Error('Replay command produced a state difference.');
            },
          },
        );
        if (result.status === 'failed') {
          if (difference) {
            playbackStepInFlight = false;
            options.onReplayDifference?.(difference);
            stop();
            return;
          }
          throw new Error(result.error ?? 'Replay command failed.');
        }
      } catch (error) {
        playbackStepInFlight = false;
        stop(true);
        options.onError?.(
          error instanceof Error ? error.message : String(error),
        );
        return;
      }
      playbackStepInFlight = false;
      if (difference) {
        options.onReplayDifference?.(difference);
        stop();
        return;
      }
      void advance();
    }, delay);
  };
  /**
   * Wait for the router to activate the page, without moving the clock past the
   * delays it is waiting on. `false` when the replay was stopped first.
   */
  const awaitStartupActivation = async (
    recorded: NonNullable<ReturnType<typeof recordedStartupActivation>>,
  ): Promise<boolean> => {
    let expired = false;
    const limit = setTimeout(() => {
      expired = true;
    }, REPLAY_NAVIGATION_LIMIT_MS);
    const following = interactions[startingCursor];
    try {
      while (!terminated) {
        const activation = options.launch?.activation?.();
        if (activation?.outcome === 'activated') break;
        if (activation) {
          if (!recorded.activates) break;
          // A redirection fails one activation before the recorded one.
          if (!recorded.fails)
            throw new Error(
              `L'activation de la page a échoué au replay : ${activation.error ?? 'aucune erreur publiée'}`,
            );
        }
        if (expired)
          throw new Error(
            `La page n'est toujours pas activée après ${REPLAY_NAVIGATION_LIMIT_MS} ms. Horloge du replay : ${clock.now()} ms. Activation enregistrée : ${recorded.at} ms. Délais Craft en attente : ${clock.pendingTasks().length}.`,
          );
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (terminated) return false;
        // Only a startup guard moves the clock, one delay at a time and never
        // past the next recorded action.
        const task = clock.pendingTasks()[0];
        const horizon =
          recorded.guarded && following ? timeOf(following) : clock.now();
        if (task && task.dueAt <= horizon)
          await clock.advanceTo(Math.max(clock.now(), task.dueAt));
      }
    } finally {
      clearTimeout(limit);
    }
    // The activated page arms its delays before the clock moves on.
    await nextReplayTask();
    return !terminated;
  };
  const advanceStartup = async (): Promise<void> => {
    const first = interactions[0];
    if (!launchClock || launchInstant === undefined || !first) return;
    // The message can arrive before the router mounted the page.
    let mount =
      options.launch?.activation && !options.launch.pageActivated
        ? recordedStartupActivation(session.events, first, timeOf)
        : undefined;
    // The beats before a resumed action are not replayed.
    if (startingCursor === 0) {
      const until = timeOf(first);
      const moments = new Set(
        session.events
          .filter((event) => event.sequence < first.sequence)
          .map(timeOf)
          .filter((time) => time > launchInstant && time < until)
          .sort((left, right) => left - right),
      );
      for (const time of [launchInstant, ...moments, until]) {
        // What the previous moment delivered reaches the page before more
        // delays expire.
        await nextReplayTask();
        if (terminated) return;
        if (mount && time > mount.at) {
          if (!(await awaitStartupActivation(mount))) return;
          mount = undefined;
        }
        // Until the page is there, only what it was delivered moves on.
        if (!mount) await clock.advanceTo(Math.max(clock.now(), time));
        await options.onTimelineAdvance?.(time);
      }
    } else if (mount) await options.onTimelineAdvance?.(mount.at);
    if (mount && !(await awaitStartupActivation(mount))) return;
    await nextReplayTask();
    if (terminated) return;
    // A list still waiting for its next frame would be partial at `ready`.
    const frame = clock.pendingTasks('scheduleFor')[0];
    if (frame) await clock.advanceTo(frame.dueAt);
  };
  return {
    plan: () => orchestrationPlan,
    advanceStartup,
    clock,
    index: () => cursor,
    playing: () => running,
    step,
    forceAndContinue: async () => {
      if (!pendingRecovery || terminated || !options.forceRecovery)
        return undefined;
      const pending = pendingRecovery;
      await options.forceRecovery(pending.recovery);
      pendingRecovery = undefined;
      cursor = pending.nextIndex;
      options.onProgress?.(cursor, interactions.length, 'paused');
      return pending.recovery;
    },
    skipToCheckpoint: async () => {
      if (!pendingSkip || terminated || !options.forceRecovery)
        return undefined;
      const pending = pendingSkip;
      await options.forceRecovery(pending.recovery);
      pendingSkip = undefined;
      pendingRecovery = undefined;
      cursor = pending.nextIndex;
      options.onProgress?.(cursor, interactions.length, 'paused');
      return {
        from: pending.from,
        to: cursor,
        checkpointEventId: pending.checkpointEventId,
      };
    },
    play: () => {
      if (!running && !terminated) {
        const now = performance.now();
        if (playbackEpoch === undefined) {
          const previous = interactions[Math.max(0, cursor - 1)];
          playbackEpoch = now - (previous ? timeOf(previous) - firstTime : 0);
        } else if (playbackPaused) {
          const previous = interactions[Math.max(0, cursor - 1)];
          playbackEpoch = now - (previous ? timeOf(previous) - firstTime : 0);
        }
        playbackPaused = false;
        running = true;
        for (const onPlayback of [...navigationWaits]) onPlayback('playing');
        playbackResumeWaiters.splice(0).forEach((resume) => resume());
        options.onProgress?.(
          cursor,
          interactions.length,
          'playing',
          nextPlaybackDelayMs(),
        );
        if (!playbackStepInFlight) void advance();
      }
    },
    skipWait: () => {
      if (!running || terminated) return;
      skipGeneration += 1;
      // The step in flight is waiting on the timeline up to the next action;
      // idle, the timer is. Either way, the epoch moves so that time is now.
      const upcoming =
        interactions[cursor + (playbackStepInFlight ? 1 : 0)] ??
        interactions[interactions.length - 1];
      if (upcoming) {
        const reached = performance.now() - (timeOf(upcoming) - firstTime);
        if (playbackEpoch === undefined || reached < playbackEpoch)
          playbackEpoch = reached;
      }
      if (playbackWaitTimer !== undefined) clearTimeout(playbackWaitTimer);
      playbackWaitTimer = undefined;
      resolvePlaybackWait?.();
      resolvePlaybackWait = undefined;
      if (!playbackStepInFlight && timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
        void advance();
      }
    },
    pause: stop,
    stop: () => {
      stop(true);
      cursor = 0;
    },
  };
}

type NavigationOutcome = 'activated' | 'failed' | 'superseded';

const NAVIGATION_OUTCOME_LABELS: Readonly<Record<NavigationOutcome, string>> = {
  activated: 'activation',
  failed: 'échec',
  superseded: 'remplacement',
};

/** Where the recording shows a navigation ending, and how. */
type RecordedNavigationEnd = Readonly<{
  event?: SendContextEvent;
  outcome?: NavigationOutcome;
  successorUrl?: string;
}>;

type ReplayedNavigation = {
  readonly url: string;
  readonly end: RecordedNavigationEnd;
  /** Resolves once the replayed navigation settled, whatever the outcome. */
  readonly done: Promise<void>;
  settled?: Readonly<{ outcome: NavigationOutcome; message?: string }>;
};

/**
 * In order: the activation with its `navigationId` (without one, the first at
 * its URL before the next navigation leaves); else the navigation that
 * replaced it; else the last event of its participant.
 */
function recordedNavigationEnd(
  events: readonly SendContextEvent[],
  start: SendContextEvent,
): RecordedNavigationEnd {
  const navigationId = recordedNavigationId(start);
  const url = isRecord(start.payload) ? start.payload['url'] : undefined;
  const following = events
    .filter(
      (event) =>
        event.sequence > start.sequence &&
        event.participantId === start.participantId,
    )
    .sort((left, right) => left.sequence - right.sequence);
  const successor = following.find(
    (event) =>
      isRecordedNavigationStart(event) &&
      (navigationId === undefined ||
        recordedNavigationId(event) !== navigationId),
  );
  const activation = following.find((event) => {
    if (event.kind !== 'route-activation' || !isRecord(event.payload))
      return false;
    if (navigationId !== undefined)
      return event.payload['navigationId'] === navigationId;
    return (
      event.payload['url'] === url &&
      (!successor || event.sequence < successor.sequence)
    );
  });
  if (activation && isRecord(activation.payload))
    return {
      event: activation,
      outcome:
        activation.payload['outcome'] === 'failed' ? 'failed' : 'activated',
    };
  if (successor && isRecord(successor.payload))
    return {
      event: successor,
      outcome: 'superseded',
      successorUrl: String(successor.payload['url']),
    };
  return { event: following.at(-1) };
}

function recordedNavigationId(start: SendContextEvent): number | undefined {
  if (!isRecord(start.payload)) return undefined;
  const routerEvent = start.payload['event'];
  const id = isRecord(routerEvent)
    ? routerEvent['navigationId']
    : start.payload['navigationId'];
  return typeof id === 'number' ? id : undefined;
}

function isReplayInvocationEvent(event: SendContextEvent): boolean {
  if (
    !(
      (event.kind === 'craft' && event.phase === 'started') ||
      (event.kind === 'custom' &&
        event.phase === 'emitted' &&
        event.source === 'source$')
    )
  )
    return false;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const invocation =
    payload && isRecord(payload['replayInvocation'])
      ? payload['replayInvocation']
      : undefined;
  return (
    typeof invocation?.['address'] === 'string' &&
    Array.isArray(invocation['args'])
  );
}

function rootReplayInvocationEvents(
  events: readonly SendContextEvent[],
): SendContextEvent[] {
  const invocations = events.filter(
    (event) =>
      isReplayInvocationEvent(event) && !isDocumentReloadInvocation(event),
  );
  const operationIds = new Set(
    invocations.flatMap((event) =>
      typeof event.operationId === 'string' ? [event.operationId] : [],
    ),
  );
  const roots = invocations.filter((event) => {
    const payload = isRecord(event.payload) ? event.payload : undefined;
    const invocation =
      payload && isRecord(payload['replayInvocation'])
        ? payload['replayInvocation']
        : undefined;
    const parentOperationId = invocation?.['parentOperationId'];
    return (
      typeof parentOperationId !== 'string' ||
      !operationIds.has(parentOperationId)
    );
  });

  const craftRoots = roots.filter((event) => event.kind === 'craft');
  const sourceRoots = roots.filter((event) => event.kind === 'custom');
  const nonDuplicatedRoots = roots.filter((event) => {
    if (!event.correlationId) return true;
    if (event.kind === 'custom')
      return !craftRoots.some(
        (craft) =>
          craft.correlationId === event.correlationId &&
          craft.sequence < event.sequence,
      );
    return !sourceRoots.some(
      (source) =>
        source.correlationId === event.correlationId &&
        source.sequence < event.sequence,
    );
  });

  // A single Craft call can pass through several wrapped layers. The runtime
  // wrapper records each layer with the same correlation id and method address,
  // often with an empty argument list before the real payload reaches it. The
  // replay must invoke that call once, using the richest captured arguments.
  const byCall = new Map<string, SendContextEvent[]>();
  for (const event of nonDuplicatedRoots) {
    const payload = isRecord(event.payload) ? event.payload : undefined;
    const invocation =
      payload && isRecord(payload['replayInvocation'])
        ? payload['replayInvocation']
        : undefined;
    const address = String(invocation?.['address'] ?? '');
    const correlation = event.correlationId ?? event.id;
    const key =
      event.kind === 'custom' ? event.id : `${correlation}\u0000${address}`;
    const group = byCall.get(key) ?? [];
    group.push(event);
    byCall.set(key, group);
  }
  return [...byCall.values()]
    .map((group) => {
      const first = group.reduce((earliest, candidate) =>
        candidate.sequence < earliest.sequence ? candidate : earliest,
      );
      const invocation = group.reduce((best, candidate) => {
        const argsOf = (event: SendContextEvent): unknown[] => {
          const payload = isRecord(event.payload) ? event.payload : undefined;
          const invocation =
            payload && isRecord(payload['replayInvocation'])
              ? payload['replayInvocation']
              : undefined;
          return Array.isArray(invocation?.['args']) ? invocation['args'] : [];
        };
        const candidateArgs = argsOf(candidate);
        const bestArgs = argsOf(best);
        return candidateArgs.length > bestArgs.length ? candidate : best;
      });
      // Use the first wrapper's timeline position, while retaining the richer
      // arguments captured by a later wrapper for the same causal call.
      return {
        ...invocation,
        sequence: first.sequence,
        timestamp: first.timestamp,
        ...(first.elapsedMs === undefined
          ? {}
          : { elapsedMs: first.elapsedMs }),
        ...(first.globalElapsedMs === undefined
          ? {}
          : { globalElapsedMs: first.globalElapsedMs }),
      };
    })
    .sort((left, right) => left.sequence - right.sequence);
}

function isDocumentReloadInvocation(event: SendContextEvent): boolean {
  if (!isReplayInvocationEvent(event)) return false;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const invocation =
    payload && isRecord(payload['replayInvocation'])
      ? payload['replayInvocation']
      : undefined;
  const address =
    typeof invocation?.['address'] === 'string' ? invocation['address'] : '';
  return /BrowserLocationService\b.*\bmethod:reload\b/.test(address);
}

function findCompatibleSkip(
  session: SendContextReplayExport,
  afterSequence: number,
  currentState: unknown,
  currentInteractionIndex: number,
): ReplaySkip | undefined {
  if (!isRecord(currentState)) return undefined;
  const checkpoints = session.events.filter(
    (event) =>
      event.sequence > afterSequence &&
      (event.kind === 'snapshot' || event.kind === 'primitive') &&
      isRecord(event.state),
  );
  for (const checkpoint of checkpoints) {
    const state = checkpoint.state as Record<string, unknown>;
    // Runtime host-tag ordinals change across reloads. Match the same stable
    // primitive path the registry uses, but reject ambiguous normalized keys.
    if (!hasSharedReplayPrimitiveIdentity(state, currentState)) continue;
    const blockingBoundary = session.events.some(
      (event) =>
        event.sequence > afterSequence &&
        event.sequence < checkpoint.sequence &&
        (event.kind === 'http' || event.kind === 'craft') &&
        event.phase === 'started' &&
        (!event.operationId ||
          !session.events.some(
            (end) =>
              end.operationId === event.operationId &&
              end.sequence < checkpoint.sequence &&
              (end.phase === 'succeeded' || end.phase === 'failed'),
          )),
    );
    if (blockingBoundary) return undefined;
    const nextIndex = session.events.filter(
      (event) => isReplayStep(event) && event.sequence <= checkpoint.sequence,
    ).length;
    if (
      nextIndex <= currentInteractionIndex ||
      nextIndex >= session.events.filter(isReplayStep).length
    )
      continue;
    return {
      recovery: { state },
      nextIndex,
      from: currentInteractionIndex + 1,
      checkpointEventId: checkpoint.id,
    };
  }
  return undefined;
}

function normalizeReplayPrimitiveAddress(address: string): string {
  return address
    .split(' / ')
    .map((part) => part.replace(/#\d+$/, ''))
    .join(' / ');
}

function hasSharedReplayPrimitiveIdentity(
  checkpoint: Record<string, unknown>,
  current: Record<string, unknown>,
): boolean {
  const countByNormalizedAddress = (state: Record<string, unknown>) => {
    const counts = new Map<string, number>();
    for (const address of Object.keys(state)) {
      const normalized = normalizeReplayPrimitiveAddress(address);
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }
    return counts;
  };
  const checkpointCounts = countByNormalizedAddress(checkpoint);
  const currentCounts = countByNormalizedAddress(current);
  return [...checkpointCounts].some(
    ([address, checkpointCount]) =>
      checkpointCount === 1 && currentCounts.get(address) === 1,
  );
}

function isReplayStep(event: SendContextEvent): boolean {
  if (
    event.kind === 'navigation' &&
    event.phase === 'started' &&
    isRecord(event.payload) &&
    isRecord(event.payload['event']) &&
    event.payload['event']['trigger'] === 'history'
  )
    return true;
  return (
    (event.kind === 'defer' && event.phase === 'started') ||
    (event.phase === 'emitted' &&
      (event.kind === 'dom' ||
        event.kind === 'gesture' ||
        event.kind === 'hover' ||
        event.kind === 'scroll' ||
        event.kind === 'viewport'))
  );
}

/** The tab a page reload starts in a replay: `<participant>~rechargement-<n>`. */
export const PAGE_RELOAD_PARTICIPANT_SEPARATOR = '~rechargement-';

/**
 * A tab loaded again (F5, an address typed) starts a new app in the same
 * recording: its participant announces a new initial state. A replay cannot
 * reload the page it drives and go on, but it replays several tabs on one
 * clock. Each load after the first becomes a tab of its own, which starts
 * at the reloaded address when the person reloaded; the tab before closes
 * then. Its browser storage and recorded answers are its own events.
 * Sessions without participants are given back as they are (the end after a
 * reload is then cut, see `cutUnfinishedTail`).
 */
export function splitPageReloads(
  session: SendContextReplayExport,
): SendContextReplayExport {
  const participants = session.participants ?? [];
  if (participants.length === 0) return session;
  const events = [...session.events].sort((a, b) => a.sequence - b.sequence);
  const boots = new Map<string, SendContextEvent[]>();
  for (const event of events)
    if (
      event.kind === 'participant' &&
      isRecord(event.payload) &&
      event.payload['initial'] === true &&
      event.participantId
    )
      boots.set(event.participantId, [
        ...(boots.get(event.participantId) ?? []),
        event,
      ]);
  const reloaded = [...boots].filter(([, loads]) => loads.length > 1);
  if (reloaded.length === 0) return session;
  const loadOf = new Map<string, readonly SendContextEvent[]>(reloaded);
  const segmentId = (participantId: string, load: number) =>
    load === 0
      ? participantId
      : `${participantId}${PAGE_RELOAD_PARTICIPANT_SEPARATOR}${load}`;
  const loadIndex = (event: SendContextEvent) => {
    const loads = event.participantId
      ? loadOf.get(event.participantId)
      : undefined;
    if (!loads) return 0;
    let index = 0;
    for (let load = 1; load < loads.length; load += 1)
      if (event.sequence >= loads[load]!.sequence) index = load;
    return index;
  };
  const iso = (time: number) => new Date(time).toISOString();
  const splitParticipants = participants.flatMap((participant) => {
    const loads = loadOf.get(participant.id);
    if (!loads) return [participant];
    return loads.map((boot, load) => {
      const next = loads[load + 1];
      const firstRoute = events.find(
        (event) =>
          event.participantId === participant.id &&
          event.sequence > boot.sequence &&
          isRecord(event.payload) &&
          typeof event.payload['routeUrl'] === 'string',
      );
      let startUrl = participant.startUrl;
      if (load > 0 && firstRoute && isRecord(firstRoute.payload))
        try {
          startUrl = new URL(
            String(firstRoute.payload['routeUrl']),
            participant.startUrl,
          ).href;
        } catch {
          // Keep the tab's first address when the reloaded one cannot be read.
        }
      const { initialSnapshot: _first, ...rest } = participant;
      return {
        ...(load === 0 ? participant : rest),
        id: segmentId(participant.id, load),
        ...(load > 0
          ? {
              title: `${participant.title} · rechargé`,
              startUrl,
              createdAt: iso(boot.timestamp),
            }
          : {}),
        ...(next
          ? { status: 'completed' as const, updatedAt: iso(next.timestamp) }
          : {}),
      };
    });
  });
  return {
    ...session,
    participants: splitParticipants,
    events: events.map((event) => {
      const load = loadIndex(event);
      return load === 0 || !event.participantId
        ? event
        : { ...event, participantId: segmentId(event.participantId, load) };
    }),
  };
}

/** Why the end of a recording was left out of its replay. */
export type ReplayTailCutReason =
  | 'missing-result'
  | 'page-reload'
  | 'reload-requested';

/** What `cutUnfinishedTail` left out: from `atSequence` to the end. */
export type ReplayTailCut = Readonly<{
  reason: ReplayTailCutReason;
  /** The first event left out. */
  atSequence: number;
  /** Actions kept, and actions left out. */
  keptSteps: number;
  droppedSteps: number;
  /** The operation that never got its result, for `missing-result`. */
  operationId?: string;
}>;

const TERMINAL_OPERATION_KINDS = new Set([
  'http',
  'navigation',
  'route-load',
  'async-process',
]);

/**
 * The part of a recording a replay can go through: up to the first point it
 * cannot. A tab closed in the middle of a request leaves an operation with no
 * result, a page loaded again (F5, an address typed) starts a new app the
 * replay does not follow, a reload asked by the app is a session boundary.
 * The action that started what never finished is left out with all that
 * follows; a page loaded again keeps everything before it. Without such a
 * point, the session comes back as it is.
 */
export function cutUnfinishedTail(
  session: SendContextReplayExport,
): Readonly<{ session: SendContextReplayExport; cut?: ReplayTailCut }> {
  const events = [...session.events].sort((a, b) => a.sequence - b.sequence);
  const steps = events.filter(isReplayStep);
  const candidates: {
    at: number;
    reason: ReplayTailCutReason;
    operationId?: string;
  }[] = [];

  const finished = new Set(
    events
      .filter(
        (event) => event.phase === 'succeeded' || event.phase === 'failed',
      )
      .flatMap((event) => (event.operationId ? [event.operationId] : [])),
  );
  const unfinished = events.find(
    (event) =>
      event.phase === 'started' &&
      TERMINAL_OPERATION_KINDS.has(event.kind) &&
      event.operationId !== undefined &&
      !finished.has(event.operationId),
  );
  if (unfinished) {
    // The action that started it: the last one recorded before it.
    const cause = [...steps]
      .reverse()
      .find((step) => step.sequence <= unfinished.sequence);
    candidates.push({
      at: cause?.sequence ?? unfinished.sequence,
      reason: 'missing-result',
      ...(unfinished.operationId
        ? { operationId: unfinished.operationId }
        : {}),
    });
  }

  const booted = new Set<string>();
  const reboot = events.find((event) => {
    if (
      event.kind !== 'participant' ||
      !isRecord(event.payload) ||
      event.payload['initial'] !== true
    )
      return false;
    const participant = event.participantId ?? '';
    if (booted.has(participant)) return true;
    booted.add(participant);
    return false;
  });
  if (reboot) candidates.push({ at: reboot.sequence, reason: 'page-reload' });

  const reload = events.find(isDocumentReloadInvocation);
  if (reload) {
    const cause = [...steps]
      .reverse()
      .find((step) => step.sequence <= reload.sequence);
    candidates.push({
      at: cause?.sequence ?? reload.sequence,
      reason: 'reload-requested',
    });
  }

  const first = candidates.sort((left, right) => left.at - right.at)[0];
  if (!first) return { session };
  // An operation started before the cut and finished after it would be left
  // without its result: the cut moves back to the action that started it,
  // until every kept operation keeps its result.
  for (;;) {
    const ended = new Set(
      events
        .filter(
          (event) =>
            event.sequence < first.at &&
            (event.phase === 'succeeded' || event.phase === 'failed'),
        )
        .flatMap((event) => (event.operationId ? [event.operationId] : [])),
    );
    const orphan = events.find(
      (event) =>
        event.sequence < first.at &&
        event.phase === 'started' &&
        TERMINAL_OPERATION_KINDS.has(event.kind) &&
        event.operationId !== undefined &&
        !ended.has(event.operationId),
    );
    if (!orphan) break;
    const cause = [...steps]
      .reverse()
      .find((step) => step.sequence <= orphan.sequence);
    first.at = Math.min(first.at - 1, cause?.sequence ?? orphan.sequence);
  }
  const kept = events.filter((event) => event.sequence < first.at);
  const keptIds = new Set(kept.map((event) => event.id));
  const lastKeptAt = kept.at(-1)?.timestamp ?? Number.NEGATIVE_INFINITY;
  const keptSteps = steps.filter((step) => step.sequence < first.at).length;
  return {
    session: {
      ...session,
      events: kept,
      clips: session.clips.map((clip) =>
        isRecord(clip) && Array.isArray(clip['eventIds'])
          ? {
              ...clip,
              eventIds: (clip['eventIds'] as string[]).filter((id) =>
                keptIds.has(id),
              ),
            }
          : clip,
      ) as SendContextReplayExport['clips'],
      ...(session.snapshots
        ? {
            snapshots: session.snapshots.filter(
              (snapshot) => snapshot.capturedAt <= lastKeptAt,
            ),
          }
        : {}),
    },
    cut: {
      reason: first.reason,
      atSequence: first.at,
      keptSteps,
      droppedSteps: steps.length - keptSteps,
      ...(first.operationId ? { operationId: first.operationId } : {}),
    },
  };
}

/**
 * Returns the replay timeline, including recoverable native events recorded by
 * older source$ sessions before they carried a target selector.
 */
export function getReplaySteps(
  events: readonly SendContextEvent[],
): SendContextEvent[] {
  return events.flatMap((event, index) => {
    if (isReplayStep(event)) return [event];
    if (
      event.kind !== 'custom' ||
      event.phase !== 'emitted' ||
      event.source !== 'source$' ||
      event.name !== 'pointerdown'
    )
      return [];

    const recordedPayload = isRecord(event.payload) ? event.payload : {};
    if (typeof recordedPayload['selector'] === 'string') return [];
    const following = events
      .slice(index + 1)
      .find(
        (candidate) =>
          candidate.kind === 'dom' &&
          candidate.phase === 'emitted' &&
          candidate.participantId === event.participantId &&
          isRecord(candidate.payload) &&
          candidate.payload['action'] === 'click',
      );
    if (!following || !isRecord(following.payload)) return [];
    const followingPayload = following.payload;
    if (typeof followingPayload['selector'] !== 'string') return [];
    const eventTime = replayEventTime(event);
    const clickTime = replayEventTime(following);
    if (clickTime < eventTime || clickTime - eventTime > 1_500) return [];

    return [
      {
        ...event,
        kind: 'dom',
        payload: {
          ...followingPayload,
          action: 'pointerdown',
          eventName: 'pointerdown',
          interactionName: 'legacy-source$:pointerdown',
        },
      },
    ];
  });
}

function replayEventTime(event: SendContextEvent): number {
  return event.globalElapsedMs ?? event.elapsedMs ?? event.timestamp;
}

function isComparable(event: SendContextEvent): boolean {
  // Craft start/failure events are diagnostic traces, not replay actions. Older
  // archives may contain the previous start/success pairs; their `host` marker
  // keeps every generation of these call-boundary events out of replay matching.
  if (
    event.kind === 'craft' &&
    typeof event.payload === 'object' &&
    event.payload !== null &&
    'host' in event.payload
  )
    return false;
  // Primitive methods and queries can be called in a different order or count
  // while routes, caches, and async views settle during replay. Their effects
  // are checked through primitive state and recorded HTTP results instead.
  if (
    event.kind === 'craft' &&
    (event.name?.startsWith('query:') ||
      event.name?.startsWith('method:') ||
      event.name?.startsWith('mutation:'))
  )
    return false;
  return !(
    typeof event.payload === 'object' &&
    event.payload !== null &&
    'comparable' in event.payload &&
    (event.payload as { comparable?: unknown }).comparable === false
  );
}

/**
 * Invocations with the same host can overlap, so their start/finish callbacks
 * may arrive in a different order during replay. Compare each contiguous host
 * group by phase counts while keeping the order of different hosts strict.
 */
function findCraftCallMismatch(
  expected: readonly SendContextEvent[],
  actual: readonly SendContextEvent[],
): { expected?: SendContextEvent; actual?: SendContextEvent } | undefined {
  let expectedIndex = 0;
  let actualIndex = 0;
  while (expectedIndex < expected.length || actualIndex < actual.length) {
    const expectedEvent = expected[expectedIndex];
    const actualEvent = actual[actualIndex];
    if (!expectedEvent || !actualEvent) {
      return { expected: expectedEvent, actual: actualEvent };
    }
    if (
      expectedEvent.name === actualEvent.name &&
      expectedEvent.phase === actualEvent.phase
    ) {
      expectedIndex += 1;
      actualIndex += 1;
      continue;
    }
    if (expectedEvent.name !== actualEvent.name) {
      return { expected: expectedEvent, actual: actualEvent };
    }

    const name = expectedEvent.name;
    let expectedEnd = expectedIndex;
    let actualEnd = actualIndex;
    while (
      expectedEnd < expected.length &&
      expected[expectedEnd]?.name === name
    )
      expectedEnd += 1;
    while (actualEnd < actual.length && actual[actualEnd]?.name === name)
      actualEnd += 1;
    const expectedGroup = expected.slice(expectedIndex, expectedEnd);
    const actualGroup = actual.slice(actualIndex, actualEnd);
    const phases: readonly SendContextEvent['phase'][] = [
      'started',
      'succeeded',
      'failed',
      'emitted',
    ];
    const phaseMismatch = phases.find(
      (phase) =>
        expectedGroup.filter((event) => event.phase === phase).length !==
        actualGroup.filter((event) => event.phase === phase).length,
    );
    if (phaseMismatch) {
      return {
        expected:
          expectedGroup.find((event) => event.phase === phaseMismatch) ??
          expectedGroup[0],
        actual:
          actualGroup.find((event) => event.phase === phaseMismatch) ??
          actualGroup[0],
      };
    }
    expectedIndex = expectedEnd;
    actualIndex = actualEnd;
  }
  return undefined;
}

function stableJson(value: unknown): string {
  const normalize = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(normalize);
    if (typeof input === 'object' && input !== null) {
      return Object.fromEntries(
        Object.entries(input)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [key, normalize(item)]),
      );
    }
    return input;
  };
  try {
    return JSON.stringify(normalize(value));
  } catch {
    return String(value);
  }
}

/** Block every live fetch during replay; a session adapter can resolve matches. */
export function installReplayNetworkGuard(
  resolve: (
    request: Request,
  ) => Response | undefined | Promise<Response | undefined>,
  onUnmatched?: (request: Request) => void,
  fallback?: (
    request: Request,
  ) => Response | undefined | Promise<Response | undefined>,
): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const requestUrl = new URL(request.url);
    // The local Vite typecheck badge polls this development-only endpoint.
    // It is infrastructure rather than recorded app traffic; satisfy it
    // locally so it cannot stop an otherwise valid replay.
    if (
      request.method === 'GET' &&
      requestUrl.origin === location.origin &&
      requestUrl.pathname === '/__demo/typecheck'
    ) {
      return new Response(JSON.stringify({ status: 'passed' }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    let response = await resolve(request);
    if (!response && fallback) response = await fallback(request);
    if (!response) {
      onUnmatched?.(request);
      throw new Error(
        `Replay stopped: no recorded response for ${request.method} ${request.url}`,
      );
    }
    return response;
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

/** Match requests in their recorded order using method, local path and body. */
export function createRecordedResponseResolver(
  session: SendContextReplayExport,
  scenario?: ReplayScenario,
): RecordedResponseResolver {
  const firstInteractionSequence =
    session.events.find(
      (event) =>
        (event.kind === 'dom' || event.kind === 'hover') &&
        event.phase === 'emitted',
    )?.sequence ?? 0;
  const starts = session.events.filter(
    (event) =>
      event.kind === 'http' &&
      event.phase === 'started' &&
      event.sequence > firstInteractionSequence &&
      isRecord(event.payload) &&
      event.payload['source'] === 'browser-fetch',
  );
  let nextIndex = 0;
  const consumed = new Set<number>();
  let currentElapsedMs = Number.NEGATIVE_INFINITY;
  let timelineEnabled = false;
  const pending: Array<{
    dueMs: number;
    resolve(response: Response): void;
    reject(error: unknown): void;
    response?: Response;
    error?: unknown;
  }> = [];
  const resolvePending = (): void => {
    const due = pending.filter((item) => item.dueMs <= currentElapsedMs);
    for (let index = pending.length - 1; index >= 0; index--) {
      if (pending[index]!.dueMs <= currentElapsedMs) pending.splice(index, 1);
    }
    for (const item of due) {
      if (item.error !== undefined) item.reject(item.error);
      else item.resolve(item.response!);
    }
  };
  const matches = (
    started: SendContextEvent,
    request: Request,
    requestBody: string,
    matchBody = true,
  ): boolean => {
    if (!started.operationId || !isRecord(started.payload)) return false;
    const payload = started.payload;
    const recordedMethod =
      typeof payload['method'] === 'string'
        ? (payload['method'] as string).toUpperCase()
        : 'GET';
    const recordedUrl =
      typeof payload['url'] === 'string' ? (payload['url'] as string) : '';
    if (
      recordedMethod !== request.method.toUpperCase() ||
      !(scenario
        ? matchesRequestUrlStrict(
            recordedUrl,
            request.url,
            payload['params'],
            session.startUrl,
          )
        : matchesRequestUrl(
            recordedUrl,
            request.url,
            payload['params'],
            session.startUrl,
          ))
    )
      return false;
    if (!matchBody) return true;
    const rawBody = payload['body'];
    return rawBody === undefined
      ? requestBody === ''
      : scenario
        ? bodyMatchesStrict(rawBody, requestBody, request, payload, scenario)
        : bodyMatches(rawBody, requestBody);
  };
  // The first recorded answer to this request not used yet. A request whose
  // body changed since the recording (another quantity, a new draft) still
  // takes the next recorded answer to the same `METHOD URL`, in the order of
  // the recording.
  const unusedStartIndex = (request: Request, requestBody: string): number => {
    const exact = starts.findIndex(
      (candidate, index) =>
        !consumed.has(index) && matches(candidate, request, requestBody),
    );
    return exact >= 0
      ? exact
      : starts.findIndex(
          (candidate, index) =>
            !consumed.has(index) &&
            matches(candidate, request, requestBody, false),
        );
  };
  const finishOf = (started: SendContextEvent) =>
    session.events.find(
      (event) =>
        event.kind === 'http' &&
        event.operationId === started.operationId &&
        (event.phase === 'succeeded' || event.phase === 'failed'),
    );
  // Requests the recording answered before the first interaction: the replay
  // restores their results from the snapshot, but the app may still send one.
  const initialStarts = session.events.filter(
    (event) =>
      event.kind === 'http' &&
      event.phase === 'started' &&
      event.sequence <= firstInteractionSequence &&
      isRecord(event.payload) &&
      event.payload['source'] === 'browser-fetch',
  );
  const resolver = (async (request: Request) => {
    const requestBody = await request
      .clone()
      .text()
      .catch(() => '');
    // Scenarios replay requests strictly in their recorded order. Otherwise a
    // request gets the first recorded answer to the same request that is not
    // used yet: a replayed app may send two distinct requests in another
    // order than the recording (a page that loads before the login it waited
    // for, because the session was restored first).
    const expected = starts[nextIndex];
    const index = scenario
      ? expected && matches(expected, request, requestBody)
        ? nextIndex
        : -1
      : unusedStartIndex(request, requestBody);
    const started = index >= 0 ? starts[index] : undefined;
    if (!started) {
      // A replayed app may send again a request it already sent (a query
      // reloaded by a navigation, an initial load the snapshot did not
      // settle in time). Its recorded answer is known: give it again. Outside
      // a scenario only; a request the recording never answered still stops
      // the replay.
      const repeated = scenario
        ? undefined
        : // The latest answer to the same request first.
          [
            ...initialStarts,
            ...starts.filter((_, candidateIndex) =>
              consumed.has(candidateIndex),
            ),
          ]
            .reverse()
            .find((candidate) => matches(candidate, request, requestBody));
      const repeatedFinish = repeated && finishOf(repeated);
      if (!repeatedFinish) return undefined;
      const repeatedResponse = recordedFetchResponse(repeatedFinish);
      if (repeatedResponse instanceof Error) throw repeatedResponse;
      return repeatedResponse;
    }
    const finish = finishOf(started);
    if (!finish) return undefined;
    consumed.add(index);
    while (consumed.has(nextIndex)) nextIndex += 1;
    const response = recordedFetchResponse(finish);
    const dueMs =
      finish.globalElapsedMs ?? finish.elapsedMs ?? finish.timestamp;
    if (!timelineEnabled || dueMs <= currentElapsedMs) {
      if (response instanceof Error) throw response;
      return response;
    }
    return new Promise<Response>((resolve, reject) => {
      pending.push({
        dueMs,
        resolve,
        reject,
        ...(response instanceof Error ? { error: response } : { response }),
      });
    });
  }) as RecordedResponseResolver;
  resolver.enableTimeline = () => {
    timelineEnabled = true;
  };
  resolver.advanceTo = (elapsedMs) => {
    if (!Number.isFinite(elapsedMs)) return;
    timelineEnabled = true;
    currentElapsedMs = Math.max(currentElapsedMs, elapsedMs);
    resolvePending();
  };
  resolver.dispose = () => {
    for (const item of pending.splice(0))
      item.reject(new Error('Replay stopped before the recorded response.'));
  };
  return resolver;
}

export type RecordedResponseResolver = ((
  request: Request,
) => Promise<Response | undefined>) & {
  enableTimeline(): void;
  advanceTo(elapsedMs: number): void;
  dispose(): void;
};

export type ReplayTestResult = Readonly<{
  status: 'passed' | 'failed' | 'partial' | 'not-replayable';
  classification:
    | 'none'
    | 'invalid-scenario'
    | 'capture-incomplete'
    | 'stale-or-incompatible'
    | 'environment-or-adapter-missing'
    | 'visual-only'
    | 'regression-or-contract-change';
  scenarioId: string;
  scenarioVersion: number;
  firstDifference?: ReplayDifference;
  error?: string;
  comparedAssertions: readonly string[];
  appliedTolerances: readonly Readonly<{
    assertionId: string;
    rule: ReplayScenarioTolerance;
  }>[];
}>;

/** Run a validated scenario to completion without dashboard recovery controls. */
export async function runReplayTest(
  session: SendContextReplayExport,
  scenarioJson: string,
  options: Readonly<{
    readState?: () => unknown;
    observedEvents?: () => readonly SendContextEvent[];
    invokeRecordedMethod?: (event: SendContextEvent) => void | Promise<void>;
    onTimelineAdvance?: (elapsedMs: number) => void | Promise<void>;
    onDeferActivation?: (
      event: SendContextEvent,
      targetId: string,
    ) => Promise<'loaded' | 'error'>;
    prepare?: () => void | Promise<void>;
    settleTimeoutMs?: number;
  }>,
): Promise<ReplayTestResult> {
  const scenarioValidation = validateReplayScenario(scenarioJson);
  const fallbackScenarioId = 'invalid-scenario';
  const scenario = scenarioValidation.ok
    ? scenarioValidation.scenario
    : undefined;
  const scenarioValidationError = scenarioValidation.ok
    ? undefined
    : scenarioValidation.error;
  const scenarioId = scenario?.id ?? fallbackScenarioId;
  const scenarioVersion = scenario?.scenarioVersion ?? 0;
  const appliedTolerances: Array<{
    assertionId: string;
    rule: ReplayScenarioTolerance;
  }> = [];
  const comparedAssertions = new Set<string>();
  if (!scenario)
    return {
      status: 'not-replayable',
      classification: 'invalid-scenario',
      scenarioId,
      scenarioVersion,
      error: scenarioValidationError,
      comparedAssertions: [],
      appliedTolerances,
    };
  const archiveValidation = validateReplayExport(JSON.stringify(session));
  if (!archiveValidation.ok)
    return {
      status: 'not-replayable',
      classification: /truncated|incomplete|clip/i.test(archiveValidation.error)
        ? 'capture-incomplete'
        : /transport|adapter|unsupported/i.test(archiveValidation.error)
          ? 'environment-or-adapter-missing'
          : 'stale-or-incompatible',
      scenarioId,
      scenarioVersion,
      error: archiveValidation.error,
      comparedAssertions: [],
      appliedTolerances,
    };
  const steps = getReplaySteps(session.events);
  if (!steps.length)
    return {
      status: 'not-replayable',
      classification: 'capture-incomplete',
      scenarioId,
      scenarioVersion,
      error: 'Session contains no replayable interaction steps.',
      comparedAssertions: [],
      appliedTolerances,
    };

  let firstDifference: ReplayDifference | undefined;
  let error: string | undefined;
  let replay: ReplayController | undefined;
  const observedBaseline = options.observedEvents?.().length ?? 0;
  try {
    replay = createReplayController(session, {
      ...options,
      mode: 'invocation',
      scenario,
      forceRecovery: undefined,
      onError: (message) => {
        error ??= message;
      },
    });
    while (replay.index() < steps.length) {
      const previousIndex = replay.index();
      const difference = await replay.step();
      if (difference) {
        firstDifference = difference;
        break;
      }
      if (error) break;
      if (replay.index() === previousIndex) {
        error = 'Replay stopped without completing its next interaction.';
        break;
      }
    }
  } catch (caught) {
    error ??= caught instanceof Error ? caught.message : String(caught);
  } finally {
    replay?.stop();
  }

  if (!firstDifference && !error && scenario.checkpoints.length) {
    if (!options.readState) {
      error =
        'Scenario declares business state assertions but no state reader was configured.';
    } else {
      const finalState = options.readState();
      for (const assertion of scenario.checkpoints) {
        const observed = readReplayScenarioPath(finalState, assertion.path);
        const actual = observed.found ? observed.value : null;
        const rules = scenario.tolerances.filter(
          (tolerance) => tolerance.assertionId === assertion.id,
        );
        const comparison = compareReplayScenarioValue(
          assertion.expected,
          actual,
          rules,
        );
        comparedAssertions.add(assertion.id);
        for (const rule of comparison.applied)
          appliedTolerances.push({ assertionId: assertion.id, rule });
        if (!comparison.matches) {
          firstDifference = {
            eventId: `scenario:${assertion.id}`,
            expected: assertion.expected,
            actual,
            ...(comparison.applied.length
              ? { tolerances: comparison.applied }
              : {}),
          };
          break;
        }
      }
    }
  }

  if (!firstDifference && !error && scenario.eventAssertions.length) {
    const observed = options.observedEvents?.().slice(observedBaseline);
    if (!observed) {
      error =
        'Scenario declares invocation, HTTP, or transport assertions but no observed event source was configured.';
    } else {
      const consumed = new Set<number>();
      for (const assertion of scenario.eventAssertions) {
        const candidate = findScenarioObservedAssertion(
          assertion,
          observed,
          consumed,
        );
        const actual = candidate
          ? scenarioEventValue(candidate, assertion, observed)
          : null;
        if (candidate) consumed.add(observed.indexOf(candidate));
        const projected = projectScenarioExpectedShape(
          assertion.expected,
          actual,
        );
        const rules = scenario.tolerances.filter(
          (tolerance) => tolerance.assertionId === assertion.id,
        );
        const comparison = compareReplayScenarioValue(
          assertion.expected,
          projected,
          rules,
        );
        comparedAssertions.add(assertion.id);
        for (const rule of comparison.applied)
          appliedTolerances.push({ assertionId: assertion.id, rule });
        if (!comparison.matches) {
          firstDifference = {
            eventId: `scenario:${assertion.id}`,
            expected: assertion.expected,
            actual: candidate ? projected : null,
            ...(comparison.applied.length
              ? { tolerances: comparison.applied }
              : {}),
          };
          break;
        }
      }
    }
  }

  if (!firstDifference && !error) {
    for (const assertion of scenario.visualAssertions) {
      if (typeof document === 'undefined') {
        error = `Visual assertion ${assertion.id} requires a browser document.`;
        break;
      }
      const targetInfo = resolveScenarioVisualTarget(assertion.targetId);
      const actual = scenarioVisualValue(targetInfo.element);
      const rules = scenario.tolerances.filter(
        (tolerance) => tolerance.assertionId === assertion.id,
      );
      const projected = projectScenarioExpectedShape(
        assertion.expected,
        actual,
      );
      const comparison = compareReplayScenarioValue(
        assertion.expected,
        projected,
        rules,
      );
      comparedAssertions.add(assertion.id);
      for (const rule of comparison.applied)
        appliedTolerances.push({ assertionId: assertion.id, rule });
      if (!comparison.matches) {
        firstDifference = {
          eventId: `visual:${assertion.id}`,
          expected: assertion.expected,
          actual: projected,
          ...(comparison.applied.length
            ? { tolerances: comparison.applied }
            : {}),
        };
        break;
      }
    }
  }

  if (!firstDifference && !error) {
    const missing = [
      ...scenario.checkpoints.map((assertion) => assertion.id),
      ...scenario.eventAssertions.map((assertion) => assertion.id),
      ...scenario.visualAssertions.map((assertion) => assertion.id),
    ].find((id) => !comparedAssertions.has(id));
    if (missing) error = `Scenario assertion ${missing} was not evaluated.`;
  }
  const status = firstDifference || error ? 'failed' : 'passed';
  return {
    status,
    classification:
      status === 'passed'
        ? 'none'
        : firstDifference &&
            scenario.visualAssertions.some(
              (assertion) =>
                `visual:${assertion.id}` === firstDifference?.eventId,
            )
          ? 'visual-only'
          : /adapter|transport|environment|not recorded|no recorded|fetch/i.test(
                error ?? '',
              )
            ? 'environment-or-adapter-missing'
            : 'regression-or-contract-change',
    scenarioId,
    scenarioVersion,
    ...(firstDifference ? { firstDifference } : {}),
    ...(error ? { error } : {}),
    comparedAssertions: [...comparedAssertions],
    appliedTolerances,
  };
}

export class ReplayScenarioTestError extends Error {
  readonly result: ReplayTestResult;

  constructor(result: ReplayTestResult) {
    super(
      `Replay scenario ${result.scenarioId}@${result.scenarioVersion} ${result.status}: ${result.error ?? result.firstDifference?.eventId ?? result.classification}`,
    );
    this.name = 'ReplayScenarioTestError';
    this.result = result;
  }
}

/** Throw on every non-green verdict so an unhandled call fails a CI test process. */
export async function runReplayTestOrThrow(
  session: SendContextReplayExport,
  scenarioJson: string,
  options: Parameters<typeof runReplayTest>[2],
): Promise<ReplayTestResult & { status: 'passed' }> {
  const result = await runReplayTest(session, scenarioJson, options);
  if (result.status !== 'passed') throw new ReplayScenarioTestError(result);
  return result as ReplayTestResult & { status: 'passed' };
}

function findScenarioObservedAssertion(
  assertion: ReplayScenario['eventAssertions'][number],
  observed: readonly SendContextEvent[],
  consumed: ReadonlySet<number>,
): SendContextEvent | undefined {
  const expected = isRecord(assertion.expected) ? assertion.expected : {};
  const index = observed.findIndex((candidate, candidateIndex) => {
    if (consumed.has(candidateIndex)) return false;
    if (assertion.kind === 'invocation') {
      if (candidate.kind !== 'craft' || candidate.phase !== 'started')
        return false;
      const payload = isRecord(candidate.payload) ? candidate.payload : {};
      const invocation = isRecord(payload['replayInvocation'])
        ? payload['replayInvocation']
        : {};
      return invocation['address'] === expected['address'];
    }
    if (assertion.kind === 'http') {
      if (candidate.kind !== 'http' || candidate.phase !== 'started')
        return false;
      const payload = isRecord(candidate.payload) ? candidate.payload : {};
      return (
        String(payload['method'] ?? '').toUpperCase() ===
          String(expected['method'] ?? '').toUpperCase() &&
        sameUrlEndpoint(
          String(payload['url'] ?? ''),
          String(expected['url'] ?? ''),
        )
      );
    }
    if (candidate.kind !== 'transport' || !isRecord(candidate.payload))
      return false;
    return (
      candidate.payload['transportId'] === expected['transportId'] &&
      candidate.payload['direction'] === expected['direction']
    );
  });
  return index < 0 ? undefined : observed[index];
}

function scenarioEventValue(
  event: SendContextEvent,
  assertion: ReplayScenario['eventAssertions'][number],
  observed: readonly SendContextEvent[],
): unknown {
  if (assertion.kind === 'invocation') {
    const payload = isRecord(event.payload) ? event.payload : {};
    return isRecord(payload['replayInvocation'])
      ? payload['replayInvocation']
      : null;
  }
  if (assertion.kind === 'http') {
    const payload = isRecord(event.payload) ? event.payload : {};
    const result: Record<string, unknown> = {
      method: payload['method'],
      url: payload['url'],
      ...(payload['params'] === undefined ? {} : { params: payload['params'] }),
      ...(payload['body'] === undefined
        ? {}
        : { body: parseScenarioBody(payload['body']) }),
    };
    if (isRecord(assertion.expected) && 'response' in assertion.expected) {
      const finish = observed.find(
        (candidate) =>
          candidate.kind === 'http' &&
          candidate.operationId === event.operationId &&
          (candidate.phase === 'succeeded' || candidate.phase === 'failed'),
      );
      result['response'] = finish?.response ?? null;
    }
    return result;
  }
  return event.payload ?? null;
}

function parseScenarioBody(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function sameUrlEndpoint(left: string, right: string): boolean {
  try {
    const a = new URL(left);
    const b = new URL(right);
    return a.origin === b.origin && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

/** Project only fields named by the assertion; missing expected fields remain mismatches. */
function projectScenarioExpectedShape(
  expected: unknown,
  actual: unknown,
): unknown {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || expected.length !== actual.length)
      return actual;
    return expected.map((item, index) =>
      projectScenarioExpectedShape(item, actual[index]),
    );
  }
  if (isRecord(expected)) {
    if (!isRecord(actual)) return actual;
    return Object.fromEntries(
      Object.keys(expected).map((key) => [
        key,
        Object.hasOwn(actual, key)
          ? projectScenarioExpectedShape(expected[key], actual[key])
          : undefined,
      ]),
    );
  }
  return actual;
}

function resolveScenarioInteractionTarget(
  event: SendContextEvent,
  replayTarget: CraftReplayTarget | undefined,
): Readonly<{
  element: HTMLElement | null;
  status: 'resolved' | 'missing' | 'ambiguous' | 'invalid';
}> {
  if (replayTarget) {
    const result = ɵresolveCraftReplayTarget(replayTarget);
    return {
      element:
        result.status === 'resolved' && result.element instanceof HTMLElement
          ? result.element
          : null,
      status:
        result.status === 'resolved'
          ? 'resolved'
          : result.status === 'ambiguous'
            ? 'ambiguous'
            : 'missing',
    };
  }
  const payload = isRecord(event.payload) ? event.payload : {};
  if (typeof payload['selector'] !== 'string')
    return { element: null, status: 'invalid' };
  try {
    const matches = document.querySelectorAll(payload['selector']);
    if (matches.length > 1) return { element: null, status: 'ambiguous' };
    const element = matches.item(0);
    return element instanceof HTMLElement
      ? { element, status: 'resolved' }
      : { element: null, status: 'missing' };
  } catch {
    return { element: null, status: 'invalid' };
  }
}

function resolveScenarioVisualTarget(targetId: string): Readonly<{
  element: HTMLElement | null;
  status: 'resolved' | 'missing' | 'ambiguous';
}> {
  const matches = Array.from(
    document.querySelectorAll('[data-replay-id]'),
  ).filter((element) => element.getAttribute('data-replay-id') === targetId);
  if (matches.length > 1) return { element: null, status: 'ambiguous' };
  const element = matches[0];
  return element instanceof HTMLElement
    ? { element, status: 'resolved' }
    : { element: null, status: 'missing' };
}

function scenarioVisualValue(element: HTMLElement | null): unknown {
  if (!element) return { present: false };
  const explicitRole = element.getAttribute('role');
  const role = explicitRole ?? implicitRole(element);
  const labels =
    (element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement) &&
    element.labels
      ? Array.from(element.labels)
          .map((label) => label.textContent ?? '')
          .join(' ')
      : '';
  const accessibleName =
    element.getAttribute('aria-label') ||
    labels.trim() ||
    element.getAttribute('alt') ||
    element.getAttribute('title') ||
    element.textContent?.trim() ||
    '';
  return {
    present: true,
    tagName: element.tagName.toLowerCase(),
    ...(role ? { role } : {}),
    accessibleName,
  };
}

function implicitRole(element: HTMLElement): string | undefined {
  const tag = element.tagName.toLowerCase();
  if (tag === 'button' || tag === 'summary') return 'button';
  if (tag === 'a' && element.hasAttribute('href')) return 'link';
  if (tag === 'nav') return 'navigation';
  if (tag === 'main') return 'main';
  if (tag === 'header') return 'banner';
  if (tag === 'footer') return 'contentinfo';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select')
    return element.hasAttribute('multiple') ? 'listbox' : 'combobox';
  if (tag === 'input') {
    const type = (element as HTMLInputElement).type.toLowerCase();
    if (type === 'button' || type === 'submit' || type === 'reset')
      return 'button';
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'range') return 'slider';
    if (type === 'number') return 'spinbutton';
    if (type === 'search') return 'searchbox';
    if (type !== 'hidden') return 'textbox';
  }
  return undefined;
}

function recordedFetchResponse(finished: SendContextEvent): Response | Error {
  if (finished.phase === 'failed') {
    const response = isRecord(finished.response) ? finished.response : {};
    return new Error(
      typeof response['message'] === 'string'
        ? response['message']
        : 'Recorded fetch failed.',
    );
  }
  const response = isRecord(finished.response) ? finished.response : undefined;
  if (response?.['source'] === 'browser-fetch-response') {
    const status =
      typeof response['status'] === 'number' &&
      Number.isInteger(response['status']) &&
      response['status'] >= 200 &&
      response['status'] <= 599
        ? response['status']
        : 200;
    const headers = isRecord(response['headers'])
      ? Object.fromEntries(
          Object.entries(response['headers']).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
      : { 'content-type': 'application/json' };
    return new Response(
      status === 204 || status === 205 || status === 304
        ? null
        : replayFetchBody(response['body']),
      {
        status,
        statusText:
          typeof response['statusText'] === 'string'
            ? response['statusText']
            : undefined,
        headers,
      },
    );
  }
  return new Response(
    typeof finished.response === 'string'
      ? finished.response
      : JSON.stringify(finished.response ?? null),
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
    },
  );
}

function replayFetchBody(body: unknown): BodyInit | null {
  if (typeof body === 'string') return body;
  if (
    isRecord(body) &&
    body['encoding'] === 'base64' &&
    typeof body['data'] === 'string'
  ) {
    const binary = atob(body['data']);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++)
      bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
  return null;
}

function matchesRequestUrl(
  recorded: string,
  actual: string,
  params: unknown,
  base: string,
): boolean {
  try {
    const expected = new URL(recorded, base || location.href);
    const received = new URL(actual);
    if (isRecord(params))
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null)
          expected.searchParams.set(key, String(value));
      }
    if (expected.pathname !== received.pathname) return false;
    const expectedParams = [...expected.searchParams.entries()].sort(
      ([a], [b]) => a.localeCompare(b),
    );
    const receivedParams = [...received.searchParams.entries()].sort(
      ([a], [b]) => a.localeCompare(b),
    );
    return (
      expectedParams.length === receivedParams.length &&
      expectedParams.every(
        ([key, value], index) =>
          receivedParams[index]?.[0] === key &&
          (value === '[REDACTED]' || receivedParams[index]?.[1] === value),
      )
    );
  } catch {
    return recorded === actual;
  }
}

/** Scenario mode requires the recorded origin, path, and every query pair. */
function matchesRequestUrlStrict(
  recorded: string,
  actual: string,
  params: unknown,
  base: string,
): boolean {
  try {
    const expected = new URL(recorded, base || location.href);
    const received = new URL(actual);
    if (isRecord(params))
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null)
          expected.searchParams.set(key, String(value));
      }
    if (
      expected.origin !== received.origin ||
      expected.pathname !== received.pathname
    )
      return false;
    const pairs = (url: URL): string[] =>
      [...url.searchParams.entries()]
        .map(([key, value]) => `${key}\0${value}`)
        .sort();
    const expectedPairs = pairs(expected);
    const receivedPairs = pairs(received);
    return (
      expectedPairs.length === receivedPairs.length &&
      expectedPairs.every((pair, index) => pair === receivedPairs[index])
    );
  } catch {
    return false;
  }
}

/** Scenario fixtures use exact JSON equality; diagnostic replay keeps legacy redaction matching. */
function bodyMatchesStrict(
  expected: unknown,
  actual: string,
  request: Request,
  recordedPayload: Record<string, unknown>,
  scenario: ReplayScenario,
): boolean {
  if (typeof expected !== 'string') return false;
  try {
    const recordedBody: unknown = JSON.parse(expected);
    const actualBody: unknown = JSON.parse(actual);
    if (stableJson(recordedBody) === stableJson(actualBody)) return true;
    if (!containsRedactedValue(recordedBody)) return false;

    const recordedUrl = String(recordedPayload['url'] ?? '');
    const assertion = scenario.eventAssertions.find((candidate) => {
      if (candidate.kind !== 'http' || !isRecord(candidate.expected))
        return false;
      const assertionExpected = candidate.expected;
      return (
        String(assertionExpected['method'] ?? '').toUpperCase() ===
          request.method.toUpperCase() &&
        typeof assertionExpected['url'] === 'string' &&
        sameUrlEndpoint(assertionExpected['url'], request.url) &&
        sameUrlEndpoint(recordedUrl, request.url) &&
        'body' in assertionExpected
      );
    });
    if (!assertion) return false;
    const comparison = compareReplayScenarioValue(
      assertion.expected,
      {
        method: request.method,
        url: request.url,
        body: actualBody,
      },
      scenario.tolerances.filter(
        (tolerance) => tolerance.assertionId === assertion.id,
      ),
    );
    return (
      comparison.matches &&
      comparison.applied.some((tolerance) => tolerance.kind === 'redacted')
    );
  } catch {
    return expected === actual;
  }
}

function containsRedactedValue(value: unknown): boolean {
  if (value === '[REDACTED]') return true;
  if (Array.isArray(value)) return value.some(containsRedactedValue);
  return isRecord(value) && Object.values(value).some(containsRedactedValue);
}

function bodyMatches(expected: unknown, actual: string): boolean {
  try {
    const actualValue: unknown = JSON.parse(actual);
    if (typeof expected === 'string') {
      try {
        return matchesRedacted(JSON.parse(expected), actualValue);
      } catch {
        return actual.includes(expected);
      }
    }
    return matchesRedacted(expected, actualValue);
  } catch {
    return actual.includes(String(expected));
  }
}

function matchesRedacted(expected: unknown, actual: unknown): boolean {
  // Redacted values are unknown and cannot be compared. `craft-ref:` values
  // are session-local fingerprints: during replay, the app may hold the real
  // identifier while the recorded request/response stores only its marker.
  if (
    expected === '[REDACTED]' ||
    actual === '[REDACTED]' ||
    (typeof expected === 'string' && isCraftReferencePlaceholder(expected))
  )
    return true;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((item, index) => matchesRedacted(item, actual[index]))
    );
  if (isRecord(expected))
    return (
      isRecord(actual) &&
      Object.entries(expected).every(
        ([key, value]) => key in actual && matchesRedacted(value, actual[key]),
      )
    );
  return expected === actual;
}

function isCraftReferencePlaceholder(value: string): boolean {
  return /^craft-ref:[a-f0-9]{16}$/i.test(value);
}
