/**
 * The search journal: one line per run of the search loader.
 *
 * Not upstream. Reatom's example records each search as an OpenTelemetry span
 * (`otel.withOTel` on `searchIssues`), visible in a collector. The port shows
 * the same story in the page, so the cancellation can be seen.
 *
 * The journal is built from the query's attempt events (`events$`): a run
 * `started`, then `resolved` or `failed`. A run that a newer one replaced
 * never settles: its `abortSignal` cancelled it. When it is replaced, the time
 * it ran tells where it was cut: before the 250 ms pause ended (no request was
 * sent), or after (its `fetch` was aborted in flight).
 */
import type { ResourceAttemptEvent } from '@craft-ts/core';
import {
  failureMessage,
  requestSummary,
  type IssuesResponse,
  type SearchFilters,
} from './github';

export type AttemptOutcome =
  | 'running'
  | 'cancelledInPause'
  | 'abortedInFlight'
  | 'resolved'
  | 'failed'
  | 'skipped';

export interface SearchAttempt {
  readonly id: number;
  readonly summary: string;
  /** The query was empty: upstream returns at once, without a pause. */
  readonly blank: boolean;
  readonly startedAt: number;
  readonly outcome: AttemptOutcome;
  readonly detail: string;
}

export interface AttemptRow {
  readonly id: number;
  readonly summary: string;
  readonly outcome: AttemptOutcome;
  readonly label: string;
}

/** What the journal hears from `events$`, with the moment it heard it. */
export type AttemptNews =
  | {
      readonly type: 'started';
      readonly id: number;
      readonly summary: string;
      readonly blank: boolean;
      readonly at: number;
    }
  | { readonly type: 'resolved'; readonly id: number; readonly total: number }
  | { readonly type: 'failed'; readonly id: number; readonly message: string };

/** What `events$` says, joined with the filters and the time it was heard. */
export function attemptNews(
  event: ResourceAttemptEvent<IssuesResponse | undefined>,
  request: SearchFilters,
  at: number,
): AttemptNews {
  if (event.type === 'resolved') {
    return {
      type: 'resolved',
      id: event.attemptId,
      total: event.value?.total_count ?? 0,
    };
  }
  if (event.type === 'failed') {
    return {
      type: 'failed',
      id: event.attemptId,
      message: failureMessage(event.error),
    };
  }
  return {
    type: 'started',
    id: event.attemptId,
    summary: requestSummary(request),
    blank: request.query === '',
    at,
  };
}

/** How many lines the journal keeps. */
export const JOURNAL_SIZE = 8;

export const NO_ATTEMPTS: readonly SearchAttempt[] = [];

/** A run that never settled: where was it when a newer run replaced it? */
function cut(
  attempt: SearchAttempt,
  at: number,
  pauseMs: number,
): SearchAttempt {
  if (attempt.outcome !== 'running') return attempt;
  const outcome: AttemptOutcome =
    at - attempt.startedAt < pauseMs ? 'cancelledInPause' : 'abortedInFlight';
  return { ...attempt, outcome };
}

export function recordAttempt(
  journal: readonly SearchAttempt[],
  news: AttemptNews,
  pauseMs: number,
): readonly SearchAttempt[] {
  if (news.type === 'started') {
    const attempt: SearchAttempt = {
      id: news.id,
      summary: news.summary,
      blank: news.blank,
      startedAt: news.at,
      outcome: 'running',
      detail: '',
    };
    return [
      ...journal.map((previous) => cut(previous, news.at, pauseMs)),
      attempt,
    ].slice(-JOURNAL_SIZE);
  }
  return journal.map((attempt): SearchAttempt => {
    if (attempt.id !== news.id) return attempt;
    if (news.type === 'failed') {
      return { ...attempt, outcome: 'failed', detail: news.message };
    }
    return attempt.blank
      ? { ...attempt, outcome: 'skipped' }
      : { ...attempt, outcome: 'resolved', detail: `${news.total} issue(s)` };
  });
}

const LABELS: Readonly<Record<AttemptOutcome, string>> = {
  running: 'en cours…',
  cancelledInPause: 'annulée pendant la pause',
  abortedInFlight: 'requête annulée en vol (abort)',
  resolved: 'reçue',
  failed: 'échec',
  skipped: 'requête vide : aucun appel',
};

/** Newest first, ready to bind. */
export function journalRows(
  journal: readonly SearchAttempt[],
): readonly AttemptRow[] {
  return journal
    .map((attempt) => ({
      id: attempt.id,
      summary: attempt.summary,
      outcome: attempt.outcome,
      label: `#${attempt.id} ${[LABELS[attempt.outcome], attempt.detail]
        .filter(Boolean)
        .join(' : ')}`,
    }))
    .reverse();
}

/** "5 recherche(s) · 2 annulée(s) pendant la pause · 1 annulée(s) en vol" */
export function journalTally(journal: readonly SearchAttempt[]): string {
  const countOf = (outcome: AttemptOutcome) =>
    journal.filter((attempt) => attempt.outcome === outcome).length;
  return `${journal.length} recherche(s) · ${countOf('cancelledInPause')} annulée(s) pendant la pause · ${countOf('abortedInFlight')} annulée(s) en vol`;
}
