import {
  craftComputed,
  craftExpose,
  craftMethod,
  craftService,
  state,
} from '@craft-ts/core';
import { ReplayDebug } from '../../shared/state/replay-debug';

type RecipeLaunchNotice = Readonly<{ recipeId: string; message: string }>;

/**
 * What the last « Lancer » of a recipe did, told on that recipe's page only.
 * The replay status is not reused: it speaks of the replay (« Importe une
 * session v6 pour commencer. »), never of a recipe.
 */
export const { RecipeLaunch } = craftService(
  { name: 'recipeLaunch', providedIn: 'global' },
  function* () {
    const replayDebug = yield* ReplayDebug();
    const notice = yield* state(
      'notice',
      undefined as RecipeLaunchNotice | undefined,
      function* ({ state: read, set }) {
        yield* craftComputed('last', function* () {
          return yield* read();
        });
        yield* craftMethod('show', function* (next: RecipeLaunchNotice) {
          yield* set(next);
        });
      },
    );

    yield* craftExpose(
      'launch',
      function* (recipeId: string, origin: string) {
        const { message } = replayDebug.launchResumeRecipeTab(recipeId, origin);
        yield* notice.show({ recipeId, message });
      },
    );
  },
);
