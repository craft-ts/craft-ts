import {
  CraftHttpClient,
  craftComputed,
  craftExpose,
  craftService,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
  state,
  craftMethod,
  craftPrivate,
} from '@craft-ts/core';
import {
  goldenSuiteDecoder,
  sessionsCheckApprovalDecoder,
  sessionsCheckDecoder,
  sessionsCheckView,
  suiteOrigins,
  suiteRunDecoder,
  suiteView,
} from '../util/golden-suite';
import { SessionArchive } from './session-archive.service';

const SESSION_ARCHIVE_URL =
  import.meta.env['VITE_CRAFT_SESSION_ARCHIVE_URL'] ?? 'http://127.0.0.1:4319';
/** Where the pictures of the last check come from: the archive, and only it. */
export const CHECK_ARCHIVE_URL = SESSION_ARCHIVE_URL;
export const CHECK_PICTURE_ORIGIN = new URL(SESSION_ARCHIVE_URL).origin;

/**
 * An app's regression suite as the archive proposes it, and the replay of one
 * of its sessions as the suite runs it. Read when the suite page opens (the
 * archive looks through every recorded session), for the app chosen there or,
 * by default, the one recorded last.
 */
export const { GoldenSuiteArchive } = craftService(
  { name: 'goldenSuiteArchive', providedIn: 'global' },
  function* () {
    const archive = yield* SessionArchive();
    const savedSessions = archive.sessions.savedSessions;
    const suiteOriginList = yield* craftComputed(
      'suiteOriginList',
      function* () {
        const _savedSessions = yield* savedSessions();
        return suiteOrigins(_savedSessions);
      },
    );

    // Each opening of the page asks again; 0 until it is opened once.
    const suiteOpenings = yield* state(
      'suiteOpenings',
      0,
      function* ({ state: read, update }) {
        yield* craftComputed('openings', function* () {
          return yield* read();
        });
        yield* craftMethod('open', function* () {
          yield* update((count) => count + 1);
        });
      },
    );
    // The app chosen on the page, or by default the one recorded last.
    const chosenOrigin = yield* state(
      'chosenOrigin',
      '',
      function* ({ state: read, set }) {
        yield* craftComputed('effective', function* () {
          const chosen = yield* read();
          const origins = yield* suiteOriginList();
          return chosen && origins.includes(chosen)
            ? chosen
            : (origins[0] ?? '');
        });
        yield* craftMethod('choose', function* (origin: string) {
          yield* set(origin);
        });
      },
    );

    yield* query(
      'suite',
      {
        params: function* () {
          const opened = yield* suiteOpenings.openings();
          const origin = yield* chosenOrigin.effective();
          return opened > 0 && origin ? { origin, opened } : undefined;
        },
        loader: function* ({ params }) {
          return yield* CraftHttpClient.post(({ response }) => ({
            url: `${SESSION_ARCHIVE_URL}/sessions/golden-set`,
            payload: { origin: params?.origin ?? '' },
            success: response(goldenSuiteDecoder),
          }));
        },
      },
      function* ({ resource, hasException }) {
        const presentation = yield* craftPrivate(craftComputed(
          'presentation',
          function* () {
            return suiteView(yield* resource.value());
          },
        ));
        yield* craftComputed('facts', function* () {
          return (yield* presentation()).facts;
        });
        const kept = yield* craftComputed('kept', function* () {
          return (yield* presentation()).sessions;
        });
        const rejected = yield* craftComputed('rejected', function* () {
          return (yield* presentation()).rejected;
        });
        const toRecapture = yield* craftComputed('toRecapture', function* () {
          return (yield* presentation()).toRecapture;
        });
        const uncovered = yield* craftComputed('uncovered', function* () {
          return (yield* presentation()).uncovered;
        });
        yield* craftComputed('goldenSuite', function* () {
          return yield* resource.value();
        });
        yield* craftComputed('keptCount', function* () {
          return (yield* kept()).length;
        });
        yield* craftComputed('rejectedCount', function* () {
          return (yield* rejected()).length;
        });
        yield* craftComputed(
          'toRecaptureCount',
          function* () {
            return (yield* toRecapture()).length;
          },
        );
        yield* craftComputed('uncoveredCount', function* () {
          return (yield* uncovered()).length;
        });
        yield* craftComputed('suiteLoading', function* () {
          return yield* resource.isLoading();
        });
        yield* craftComputed(
          'suiteUnreachable',
          function* () {
            return yield* hasException();
          },
        );
        yield* craftExpose('origins', suiteOriginList);
        yield* craftComputed('originsCount', function* () {
          return (yield* suiteOriginList()).length;
        });
      },
    );

    // The session of the last check whose moments are shown, base and head
    // side by side; one at a time, '' for none.
    yield* state('openedCheckSession', '', function* ({ state: read, set }) {
      yield* craftComputed('current', function* () {
        return yield* read();
      });
      yield* craftMethod('toggle', function* (sessionId: string) {
        yield* set((yield* read()) === sessionId ? '' : sessionId);
      });
    });

    // A person approves the change the last check found in a session: the
    // archive has the check's own command write it to the register.
    const approveChange = yield* mutation(
      'approveChange',
      {
        method: (request: Readonly<{ origin: string; sessionId: string }>) =>
          request,
        loader: function* ({ params }) {
          return yield* CraftHttpClient.post(({ response }) => ({
            url: `${SESSION_ARCHIVE_URL}/sessions/check/approve`,
            payload: { origin: params.origin, sessionId: params.sessionId },
            success: response(sessionsCheckApprovalDecoder),
          }));
        },
      },
      function* ({ resource, hasException }) {
        yield* craftComputed('approving', function* () {
          return yield* resource.isLoading();
        });
        // Refused by the command (a regression, a check run again since),
        // or the archive did not answer.
        yield* craftComputed('approveFailed', function* () {
          return yield* hasException();
        });
      },
    );
    yield* craftExpose(
      'approveCheckedChange',
      function* (origin: string, sessionId: string) {
        yield* approveChange.mutate({ origin, sessionId });
      },
    );

    // The last base-against-head check of the app (`npm run sessions:check`),
    // read again once a change is approved.
    yield* query(
      'lastCheck',
      {
        params: function* () {
          const opened = yield* suiteOpenings.openings();
          const origin = yield* chosenOrigin.effective();
          return opened > 0 && origin ? { origin, opened } : undefined;
        },
        loader: function* ({ params }) {
          return yield* CraftHttpClient.get(({ response }) => ({
            url: `${SESSION_ARCHIVE_URL}/sessions/check?origin=${encodeURIComponent(params?.origin ?? '')}`,
            success: response(sessionsCheckDecoder),
          }));
        },
      },
      insertQueryPipe(
        function* ({ resource }) {
          const view = yield* craftComputed('view', function* () {
            return sessionsCheckView(yield* resource.value());
          });
          yield* craftComputed('check', function* () {
            return yield* resource.value();
          });
          yield* craftComputed('rows', function* () {
            return (yield* view()).rows;
          });
        },
        insertReactOnMutation(approveChange, {
          reload: { onMutationResolved: true },
        }),
      ),
    );

    // A replay changes nothing the archive keeps: asked for, not written.
    // One request for one session or the whole suite: the archive replays
    // them one after the other and answers once they are all done.
    yield* query(
      'suiteRun',
      {
        method: (sessionIds: readonly string[]) => sessionIds,
        loader: function* ({ params: sessionIds }) {
          return yield* CraftHttpClient.post(({ response }) => ({
            url: `${SESSION_ARCHIVE_URL}/sessions/suite-replay`,
            payload: { sessionIds },
            success: response(suiteRunDecoder),
          }));
        },
      },
      function* ({ resource, hasException }) {
        yield* craftComputed('lastRun', function* () {
          return yield* resource.value();
        });
        yield* craftComputed('replaying', function* () {
          return yield* resource.isLoading();
        });
        yield* craftComputed(
          'replayUnreachable',
          function* () {
            return yield* hasException();
          },
        );
      },
    );
  },
);
