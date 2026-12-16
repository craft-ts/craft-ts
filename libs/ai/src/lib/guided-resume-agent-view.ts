/**
 * What the guided resume shows the AI agent. Everything here leaves the
 * machine for a model: a value goes through this file or it does not go.
 */
import { ɵisCraftExceptionMarker } from '@craft-ts/core/internal';
import {
  isSensitiveRecordedKey,
  redactSensitiveQuery,
  reportWithheld,
  WITHHELD_VALUE,
} from './debug-session-sensitive';
import { defaultSendContextRedactor } from './send-context-session';

/** Told to the agent, so a masked value is not taken for the app's own. */
export const AGENT_WITHHELD_NOTICE =
  'CRAFT_RECORDING_SENSITIVE_WITHHELD: values shown as "[REDACTED]" are withheld from you because of their name. They exist in the app. To check one, use a condition (`exists`, `unmasked`, `matches`); to set one, hand the tab to the person (app.handoff).';

/** What the session capture masking leaves, but an agent must not read either. */
const AGENT_SECRET_KEY = /credential/i;

/**
 * The value of the primitive at an address, as the agent may read it: withheld
 * whole under a sensitive name, masked inside otherwise, and of a Craft
 * exception's payload only its message.
 */
export function agentPrimitiveValue(address: string, value: unknown): unknown {
  if (namesSecret(address, value)) {
    reportWithheld('guided resume', address);
    return WITHHELD_VALUE;
  }
  if (!ɵisCraftExceptionMarker(value)) return maskForAgent(value);
  const { payload, ...marker } = value;
  const message = isRecord(payload) ? payload['message'] : undefined;
  return {
    ...marker,
    payload:
      typeof payload === 'string'
        ? maskTextForAgent(payload)
        : typeof message === 'string'
          ? { message: maskTextForAgent(message) }
          : WITHHELD_VALUE,
  };
}

/** The result of a replayed method, withheld when its address names a secret. */
export function agentResult(address: string, result: unknown): unknown {
  if (result === undefined || !namesSecret(address, result))
    return maskForAgent(result);
  reportWithheld('guided resume', address);
  return WITHHELD_VALUE;
}

export function maskForAgent(value: unknown): unknown {
  const visit = (current: unknown): unknown => {
    if (Array.isArray(current)) return current.map(visit);
    if (!isRecord(current) || current instanceof Date) return current;
    return Object.fromEntries(
      Object.entries(current).map(([key, item]) => [
        key,
        AGENT_SECRET_KEY.test(key) ? WITHHELD_VALUE : visit(item),
      ]),
    );
  };
  // The capture masking returns a copy, without cycles.
  return visit(defaultSendContextRedactor(value));
}

/** Secrets and email addresses in a text, masked as in a captured error. */
export function maskTextForAgent(text: string): string {
  const masked = defaultSendContextRedactor(new Error(text));
  return isRecord(masked) && typeof masked['message'] === 'string'
    ? masked['message']
    : WITHHELD_VALUE;
}

export const agentRoute = redactSensitiveQuery;

/** `true` when something the agent reads was withheld. */
export function holdsWithheldValue(shown: unknown): boolean {
  return (JSON.stringify(shown) ?? '').includes(WITHHELD_VALUE);
}

/** A boolean or `null` carries no secret, whatever the words of its name. */
function namesSecret(address: string, value: unknown): boolean {
  if (typeof value === 'boolean' || value === null) return false;
  return isSensitiveRecordedKey(address, value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
