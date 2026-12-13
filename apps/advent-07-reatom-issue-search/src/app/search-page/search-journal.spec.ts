import { describe, expect, it } from 'vitest';
import {
  journalRows,
  journalTally,
  NO_ATTEMPTS,
  recordAttempt,
  type AttemptNews,
} from './search-journal';

const PAUSE = 250;
const start = (id: number, at: number, blank = false): AttemptNews => ({
  type: 'started',
  id,
  summary: `search ${id}`,
  blank,
  at,
});
const play = (...news: AttemptNews[]) =>
  news.reduce(
    (journal, item) => recordAttempt(journal, item, PAUSE),
    NO_ATTEMPTS,
  );

describe('search journal', () => {
  it('a run replaced before its pause ends was cancelled in the pause', () => {
    const journal = play(start(1, 0), start(2, 100), start(3, 180));
    expect(journalRows(journal).map((row) => row.outcome)).toEqual([
      'running',
      'cancelledInPause',
      'cancelledInPause',
    ]);
  });

  it('a run replaced after its pause was aborted in flight', () => {
    const journal = play(start(1, 0), start(2, 400), {
      type: 'resolved',
      id: 2,
      total: 3,
    });
    const rows = journalRows(journal);
    expect(rows.map((row) => row.outcome)).toEqual([
      'resolved',
      'abortedInFlight',
    ]);
    expect(rows[0]?.label).toBe('#2 reçue : 3 issue(s)');
    expect(journalTally(journal)).toBe(
      '2 recherche(s) · 0 annulée(s) pendant la pause · 1 annulée(s) en vol',
    );
  });

  it('a settled run is never cut afterwards', () => {
    const journal = play(
      start(1, 0),
      { type: 'failed', id: 1, message: 'API rate limit exceeded' },
      start(2, 50),
    );
    expect(journalRows(journal)[1]?.label).toBe(
      '#1 échec : API rate limit exceeded',
    );
  });

  it('an empty query is answered without a request', () => {
    const journal = play(start(1, 0, true), {
      type: 'resolved',
      id: 1,
      total: 0,
    });
    expect(journalRows(journal)[0]?.outcome).toBe('skipped');
  });

  it('keeps the last 8 runs', () => {
    const journal = play(
      ...Array.from({ length: 12 }, (_, index) => start(index + 1, index)),
    );
    expect(journal.map((attempt) => attempt.id)).toEqual([
      5, 6, 7, 8, 9, 10, 11, 12,
    ]);
  });
});
