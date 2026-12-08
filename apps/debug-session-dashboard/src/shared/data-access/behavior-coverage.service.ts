import {
  CraftHttpClient,
  craftService,
  craftUse,
  query,
  craftExpose,
} from '@craft-ts/core';
// Query insertion helpers return a host computed signal.
// eslint-disable-next-line craft-ts/no-direct-craft-reactivity
import { ɵcomputed as computed } from '@craft-ts/core/internal';
import { behaviorCoverageDecoder } from '../util/behavior-coverage';

const SESSION_ARCHIVE_URL =
  import.meta.env['VITE_CRAFT_SESSION_ARCHIVE_URL'] ?? 'http://127.0.0.1:4319';

/**
 * The coverage of the apps the archive was started for
 * (`CRAFT_BEHAVIOR_APPS`): read when the coverage page opens, not on a timer —
 * the archive looks through every recorded session to answer.
 */
export const { BehaviorCoverageArchive } = craftService(
  { name: 'behaviorCoverageArchive', providedIn: 'global' },
  function* () {
    yield* query(
      'coverage',
      {
        method: (requested: number) => requested,
        loader: function* () {
          return yield* CraftHttpClient.get(({ response }) => ({
            url: `${SESSION_ARCHIVE_URL}/sessions/behavior-coverage`,
            success: response(behaviorCoverageDecoder),
          }));
        },
      },
      function* ({ state, resource, hasException }) {
        yield* craftExpose(
          'coverageApps',
          computed(() => craftUse(state()) ?? []),
        );
        yield* craftExpose(
          'coverageLoading',
          computed(() => craftUse(resource.isLoading())),
        );
        yield* craftExpose(
          'coverageUnreachable',
          computed(() => craftUse(hasException())),
        );
      },
    );
  },
);
