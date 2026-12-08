/**
 * The agent gateway of the demo: what a team puts behind the webhook of
 * `provideSendContextToAi`. The overlay's report carries the events of the
 * recording it was taken from (same ids); the gateway finds that recording
 * in the log server and opens a resume request on it, with the person's
 * instruction as its note. An agent then starts from `resume.request` of the
 * logs MCP — the same entry point as « Reprendre ici » in the dashboard.
 *
 * Runs in the dev server (`vite.config.ts`), next to the inbox.
 */

/** The fields of the overlay's webhook payload the gateway reads. */
export type OverlayReport = Readonly<{
  version: 1;
  instruction: string;
  events: readonly Readonly<{
    id: string;
    sequence: number;
    name?: string;
    correlationId?: string;
    participantId?: string;
  }>[];
}>;

/** What the gateway did with a report. */
export type ReportLink =
  | Readonly<{
      status: 'linked';
      sessionId: string;
      requestId: string;
      beforeSequence: number;
    }>
  | Readonly<{ status: 'unlinked'; reason: string }>;

type ArchivedSession = Readonly<{
  id: string;
  startUrl?: string;
  createdAt?: string;
}>;

export function isOverlayReport(value: unknown): value is OverlayReport {
  if (typeof value !== 'object' || value === null) return false;
  const report = value as Partial<OverlayReport>;
  return (
    report.version === 1 &&
    typeof report.instruction === 'string' &&
    Array.isArray(report.events)
  );
}

/**
 * The resume point of a report: just before the person opened the overlay,
 * the screen they report on. The overlay's own events come after it.
 */
export function reportPoint(report: OverlayReport): number {
  // What the overlay's own controls caused: their interaction correlates it.
  // (The overlay is created with the app: its creation is not the point.)
  const overlay = report.events.filter((event) =>
    /^(AiSendContext|AiContextMenu)/.test(event.correlationId ?? ''),
  );
  if (overlay.length > 0)
    return Math.min(...overlay.map((event) => event.sequence));
  return Math.max(0, ...report.events.map((event) => event.sequence)) + 1;
}

/**
 * Finds the recording of a report and opens a resume request on it. The
 * recording reaches the log server a little after the events happen: it is
 * looked for again until `timeoutMs`.
 */
export async function linkReportToRecording(
  report: OverlayReport,
  options: Readonly<{
    logServerUrl: string;
    appOrigin?: string;
    timeoutMs?: number;
    fetch?: typeof fetch;
  }>,
): Promise<ReportLink> {
  const request = options.fetch ?? fetch;
  const base = options.logServerUrl.replace(/\/$/, '');
  const ids = new Set(report.events.map((event) => event.id));
  if (ids.size === 0)
    return { status: 'unlinked', reason: 'The report has no recorded event.' };
  const deadline = Date.now() + (options.timeoutMs ?? 10_000);
  let sessionId: string | undefined;
  while (!sessionId) {
    sessionId = await findRecording(request, base, ids, options.appOrigin);
    if (sessionId) break;
    if (Date.now() >= deadline)
      return {
        status: 'unlinked',
        reason: 'No recording of the log server holds the report’s events.',
      };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const beforeSequence = reportPoint(report);
  const response = await request(`${base}/sessions/resume-requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sessionId,
      beforeSequence,
      note: report.instruction.slice(0, 2_000),
    }),
  });
  if (!response.ok)
    return {
      status: 'unlinked',
      reason: `The log server refused the resume request (HTTP ${response.status}).`,
    };
  const { request: created } = (await response.json()) as {
    request: { id: string };
  };
  return { status: 'linked', sessionId, requestId: created.id, beforeSequence };
}

async function findRecording(
  request: typeof fetch,
  base: string,
  ids: ReadonlySet<string>,
  appOrigin: string | undefined,
): Promise<string | undefined> {
  const listing = (await (await request(`${base}/sessions`)).json()) as {
    sessions?: ArchivedSession[];
  };
  const candidates = (listing.sessions ?? [])
    .filter(
      (session) =>
        !appOrigin ||
        !session.startUrl ||
        new URL(session.startUrl).origin === appOrigin,
    )
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    .slice(0, 10);
  for (const session of candidates) {
    const response = await request(
      `${base}/sessions/${encodeURIComponent(session.id)}`,
    );
    if (!response.ok) continue;
    const archive = (await response.json()) as {
      events?: readonly { id?: string }[];
    };
    if (
      (archive.events ?? []).some(
        (event) => event.id !== undefined && ids.has(event.id),
      )
    )
      return session.id;
  }
  return undefined;
}
