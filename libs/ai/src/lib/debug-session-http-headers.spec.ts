// @vitest-environment jsdom
import {
  craftExpose,
  CraftHttpClient,
  craftService,
  craftUse,
  provideCraftHttpHeaders,
  response,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectDebugSessionFetchCapture } from './debug-session-fetch-capture';
import {
  createSendContextSession,
  ɵinjectSendContextSession,
} from './send-context-session';
import { provideSendContextToAi } from './send-context-to-ai';

const API = 'https://api.example.com';

describe('common HTTP headers in a recorded session', () => {
  const originalFetch = window.fetch;
  const fetchMock = vi.fn(async (_request: Request) => new Response('{}'));

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    fetchMock.mockClear();
    window.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    window.fetch = originalFetch;
  });

  async function load(
    headers: () => Generator<never, Record<string, string>, unknown>,
    providers: readonly unknown[] = [],
  ) {
    CraftTestBed.configureTestingModule({
      providers: [
        ...providers,
        provideCraftHttpHeaders({ origins: [API], headers }),
      ] as never,
    });
    const { RecordedHeadersApi } = craftService(
      { name: 'RecordedHeadersApi', providedIn: 'global' },
      function* () {
        const send = yield* CraftHttpClient.get(() => ({
          url: `${API}/cart`,
          headers: { 'X-Request': 'shown' },
          success: response<unknown>(),
        }));
        yield* craftExpose('send', send);
      },
    );
    return CraftTestBed.runInCraftContext(async () => {
      const session = ɵinjectSendContextSession();
      await craftUse(RecordedHeadersApi()).send();
      return session;
    });
  }

  it('leaves them out of a request the fetch recorder sees', async () => {
    const session = createSendContextSession();
    session.startRecord('common headers');
    const disconnect = connectDebugSessionFetchCapture(session);
    try {
      await load(function* () {
        return { 'X-Analytics-Id': 'visitor-42', Authorization: 'Bearer abc' };
      });
    } finally {
      disconnect();
    }
    const json = session.exportSessionJson();

    expect(fetchMock.mock.calls[0]![0].headers.get('x-analytics-id')).toBe(
      'visitor-42',
    );
    // The request itself is recorded: the absence below means something.
    expect(json).toContain('x-request');
    expect(json).not.toMatch(/visitor-42|x-analytics-id|authorization/i);
  });

  it('leaves the values, and the cause of a failure, out of the whole recording', async () => {
    let fail = false;
    const headers = function* () {
      if (fail) throw new Error('expired: visitor-42');
      return { 'X-Analytics-Id': 'visitor-42' };
    };
    const recording = provideSendContextToAi({ recording: true });

    const sent = await load(headers, recording);
    CraftTestBed.resetTestingModule();
    fail = true;
    const failed = await load(headers, recording);

    expect(fetchMock).toHaveBeenCalledOnce();
    for (const session of [sent!, failed!]) {
      expect(session.events.some((event) => event.kind === 'http')).toBe(true);
      expect(JSON.stringify(session.events)).not.toMatch(
        /visitor-42|x-analytics-id/i,
      );
      expect(session.exportSessionJson()).not.toMatch(
        /visitor-42|x-analytics-id/i,
      );
    }
    expect(JSON.stringify(failed!.events)).toContain(
      'the request was not sent',
    );
  });
});
