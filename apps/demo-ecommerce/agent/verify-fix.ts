import type { BrowserContext } from '@playwright/test';
import { replayGoldenSession } from '@craft-ts/playwright-sessions/suite';
import type { AgentTools } from './agent-tools';
import type { Diagnosis } from './scripted-agent';

/**
 * How the agent proves a fix on the person's own recording, without them:
 *
 * - `sessions.replay` (logs MCP) replays it as the regression suite does —
 *   each action dispatched on its element, each recorded state, query and
 *   server call produced again by the code — and says whether the journey
 *   still goes through;
 * - the suite's runner (`replayGoldenSession`, the export the log server
 *   uses) replays it once more and reads each moment as a person sees it:
 *   the screen that showed the wrong amount must now show the charged one.
 *
 * Both load the app from the dev server: they run the code as it is now.
 *
 * The recording ends with the report itself — the overlay's « Envoyer »,
 * whose answer cannot be served again (its payload is never the same twice).
 * A replay that stops there, on the overlay's own state only, went through
 * the whole journey: it counts as green.
 */
export type ReplayOutcome = Readonly<{
  status: string;
  replayIndex?: number;
  total?: number;
  unprovenInteractions?: readonly string[];
  difference?: Readonly<{ expected?: unknown; actual?: unknown }>;
}>;

export type FixCheck = Readonly<{
  /** Every action of the journey replayed, its clicks proven, its states produced again. */
  journeyReplays: boolean;
  /** Where the replay stopped, when it did: only the overlay's state differed. */
  stoppedOnReport: boolean;
  suite: Readonly<{ passed: boolean; results: readonly ReplayOutcome[] }>;
  /** The text of every replayed moment, whitespace collapsed. */
  moments: readonly string[];
  /** A replayed moment of the reported screen still shows the amount reported as wrong. */
  showsReportedAmount: boolean;
  /** A replayed moment of the reported screen shows the amount the server charged. */
  showsChargedAmount: boolean;
}>;

const OVERLAY =
  /component:(AiSendContextChat|AiSendContextLauncher|AiContextMenu|AiSendDialog)\b/;

export async function checkFixOnRecording(
  tools: AgentTools,
  diagnosis: Diagnosis,
  options: Readonly<{
    context: BrowserContext;
    dashboardUrl: string;
    marker: RegExp;
  }>,
): Promise<FixCheck> {
  const suite = await tools.logs<FixCheck['suite']>('sessions.replay', {
    sessionIds: [diagnosis.sessionId],
  });
  const stoppedOnReport =
    suite.results.length > 0 &&
    suite.results.every(
      (result) => result.status === 'diverged' && onlyOverlayDiffers(result),
    );
  const proven = suite.results.every(
    (result) => (result.unprovenInteractions?.length ?? 0) === 0,
  );
  const replay = await replayGoldenSession(options.context, {
    dashboardUrl: options.dashboardUrl,
    sessionId: diagnosis.sessionId,
    maxPoints: 20,
    measure: (frame) => frame.evaluate(() => document.body.innerText),
  });
  const moments = replay.captures.map((capture) =>
    String(capture.digest ?? '').replace(/\s+/g, ' '),
  );
  // The moments of the screen the person reported on, told by a text only it shows.
  const reported = moments.filter((text) => options.marker.test(text));
  const amount = (value: number) => `${value.toFixed(2).replace('.', ',')} €`;
  return {
    journeyReplays: proven && (suite.passed || stoppedOnReport),
    stoppedOnReport,
    suite,
    moments,
    showsReportedAmount: reported.some((text) =>
      text.includes(amount(diagnosis.symptom.shown)),
    ),
    showsChargedAmount: reported.some((text) =>
      text.includes(amount(diagnosis.symptom.charged)),
    ),
  };
}

/** The primitives whose value differs, compared as the replay does (references match any value). */
export function differingPrimitives(
  difference: ReplayOutcome['difference'],
): string[] {
  const expected = asRecord(difference?.expected);
  const actual = asRecord(difference?.actual);
  return Object.keys(expected).filter(
    (key) => !(key in actual) || !matches(expected[key], actual[key]),
  );
}

function onlyOverlayDiffers(result: ReplayOutcome): boolean {
  const keys = differingPrimitives(result.difference);
  return keys.length > 0 && keys.every((key) => OVERLAY.test(key));
}

function matches(expected: unknown, actual: unknown): boolean {
  // A date read from the clock: the same moment within the timers' drift.
  if (isEpochMs(expected) && isEpochMs(actual))
    return Math.abs(expected - actual) <= 2_000;
  // Serialization markers, and identifiers redacted to `craft-ref:…` on one side.
  if (
    expected === '[Circular]' ||
    expected === '[Depth limit]' ||
    expected === '[REDACTED]'
  )
    return true;
  if (isReference(expected) || isReference(actual)) return true;
  if (Array.isArray(expected) && Array.isArray(actual))
    return (
      expected.length === actual.length &&
      expected.every((item, index) => matches(item, actual[index]))
    );
  if (isObject(expected) && isObject(actual)) {
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    return [...keys].every((key) => matches(expected[key], actual[key]));
  }
  return Object.is(expected, actual);
}

function isEpochMs(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    value > 946_684_800_000 &&
    value < 4_102_444_800_000
  );
}

function isReference(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith('craft-ref:');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isObject(value) ? value : {};
}
