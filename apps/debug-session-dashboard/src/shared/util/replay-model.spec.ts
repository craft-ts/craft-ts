import type { SendContextEvent } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { eventSeverity } from './replay-model';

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
