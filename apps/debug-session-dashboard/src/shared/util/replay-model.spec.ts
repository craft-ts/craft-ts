import type { SendContextEvent } from '@craft-ts/ai';
import { describe, expect, it } from 'vitest';
import { eventSeverity, markReplayUrl } from './replay-model';

const failed = (
  name: string,
  payload: Record<string, unknown>,
): SendContextEvent =>
  ({
    id: name,
    sequence: 1,
    timestamp: 0,
    kind: 'transport',
    phase: 'failed',
    name,
    payload,
  }) as SendContextEvent;

describe('event severity', () => {
  it('does not count an unadapted socket as an application error', () => {
    // Recorded before the capture left the dev tools' sockets out: the MCP
    // bridge reconnecting every second, not the application failing.
    expect(
      eventSeverity(
        failed('network-coverage:websocket', {
          api: 'websocket',
          reason: 'no-matching-adapter',
        }),
      ),
    ).toBeUndefined();
  });

  it('keeps every other failure an error', () => {
    expect(
      eventSeverity(
        failed('network-coverage:fetch', {
          api: 'fetch',
          reason: 'no-recorded-adapter',
        }),
      ),
    ).toBe('error');
    // Blocked by the replay: no recorded answer for a call the app made.
    expect(
      eventSeverity(
        failed('network-coverage:websocket', {
          api: 'websocket',
          reason: 'no-recorded-response',
        }),
      ),
    ).toBe('error');
    expect(eventSeverity(failed('GET /api/cart', { status: 500 }))).toBe(
      'error',
    );
  });
});

describe('address of a replayed page', () => {
  it('carries the date of the first recorded event, beside the marker', () => {
    const at = (timestamp: number) => ({ ...failed('event', {}), timestamp });
    const url = new URL('http://localhost:4205/panier?tri=prix');

    markReplayUrl(url, [at(1_798_569_023_000), at(1_798_569_022_000)]);

    expect(url.search).toBe(
      '?tri=prix&craft-debug-replay=1&craft-debug-replay-date=1798569022000',
    );
  });

  it('only carries the marker when nothing was recorded', () => {
    const url = new URL('http://localhost:4205/');

    markReplayUrl(url, []);

    expect(url.search).toBe('?craft-debug-replay=1');
  });
});
