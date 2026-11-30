import {
  CraftHttpClient,
  CraftTemporalRuntime,
  craftExpose,
  craftService,
  craftUse,
  query,
  state,
  craftMethod,
} from '@craft-ts/core';
import { isRecord } from '../util/replay-model';

const SESSION_ARCHIVE_URL =
  import.meta.env['VITE_CRAFT_SESSION_ARCHIVE_URL'] ?? 'http://127.0.0.1:4319';

/** How often the thread is read again while a session is open. */
const POLL_EVERY_MS = 2000;

/** One progress message attached to a resume request. */
export type ResumeMessage = Readonly<{
  id: number;
  at: string;
  from: 'ai' | 'person';
  kind: 'step' | 'question' | 'handoff' | 'done' | 'reply';
  text: string;
}>;

export type ResumeThreadState = Readonly<{
  /** The exact or latest resume request whose progress is being shown. */
  requestId?: string;
  messages: readonly ResumeMessage[];
}>;

type ResumeThreadLookup =
  | Readonly<{ requestId: string }>
  | Readonly<{ sessionId: string }>;

const MESSAGE_KINDS = new Set(['step', 'question', 'handoff', 'done', 'reply']);

function isResumeMessage(value: unknown): value is ResumeMessage {
  return (
    isRecord(value) &&
    typeof value['id'] === 'number' &&
    typeof value['at'] === 'string' &&
    (value['from'] === 'ai' || value['from'] === 'person') &&
    typeof value['kind'] === 'string' &&
    MESSAGE_KINDS.has(value['kind']) &&
    typeof value['text'] === 'string'
  );
}

const threadDecoder = {
  decode(input: unknown): ResumeThreadState {
    const request = isRecord(input) ? input['request'] : undefined;
    const messages = isRecord(input) ? input['messages'] : undefined;
    return {
      ...(isRecord(request) && typeof request['id'] === 'string'
        ? { requestId: request['id'] }
        : {}),
      messages: Array.isArray(messages) ? messages.filter(isResumeMessage) : [],
    };
  },
};

/**
 * The progress thread of a guided resume, beside the replay. It follows the
 * exact request after « Reprendre ici », and falls back to the latest request
 * for a session when the dashboard is opened later.
 */
export const { ResumeThread } = craftService(
  { name: 'resumeThread', providedIn: 'global' },
  function* () {
    const temporal = yield* CraftTemporalRuntime();

    const thread = yield* query(
      'thread',
      {
        method: (lookup: ResumeThreadLookup) => lookup,
        loader: function* ({ params: lookup }) {
          const url =
            'requestId' in lookup
              ? `${SESSION_ARCHIVE_URL}/sessions/resume-requests/${encodeURIComponent(lookup.requestId)}`
              : `${SESSION_ARCHIVE_URL}/sessions/resume-requests/latest?${new URLSearchParams({ sessionId: lookup.sessionId })}`;
          return yield* CraftHttpClient.get(({ response }) => ({
            url,
            success: response(threadDecoder),
          }));
        },
      },
      function* () {
        // Exposes nothing: only selects the overload that types `value`.
      },
    );

    const watcher = yield* state(
      'watcher',
      { lookup: undefined as ResumeThreadLookup | undefined, run: 0 },
      function* ({ update }) {
        yield* craftMethod('startForSession', (sessionId: string) =>
          update((current) => ({
            lookup: { sessionId },
            run: current.run + 1,
          })),
        );
        yield* craftMethod('startForRequest', (requestId: string) =>
          update((current) => ({
            lookup: { requestId },
            run: current.run + 1,
          })),
        );
        yield* craftMethod('stop', () =>
          update((current) => ({ lookup: undefined, run: current.run + 1 })),
        );
      },
    );
    const watcherValue = watcher;

    const poll = (run: number): void => {
      const current = craftUse(watcherValue());
      if (run !== current.run || current.lookup === undefined) return;
      thread.call(current.lookup);
      temporal.schedule(() => poll(run), POLL_EVERY_MS, {
        owner: 'resume-thread',
      });
    };

    yield* craftExpose('watchSession', (sessionId: string) => {
      watcher.startForSession(sessionId);
      poll(craftUse(watcherValue()).run);
    });
    yield* craftExpose('watchRequest', (requestId: string) => {
      watcher.startForRequest(requestId);
      poll(craftUse(watcherValue()).run);
    });
    yield* craftExpose('stop', () => {
      watcher.stop();
    });
  },
);
