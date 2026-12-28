import {
  craftComponent,
  figcaption,
  figure,
  source,
  video,
  type Input,
} from '@craft-ts/component';
import { withBase } from '@craft-ts/docs-ui';
import { homeFilmUi } from './home-film.style.ts';

export interface HomeFilmInput {
  readonly base: Input<string>;
}

/**
 * The film of the front page: one feature request, followed from the chat to
 * production, shot by shot, with a card for each tool of the toolchain. It is
 * rendered by `tools/home-film`, which also takes its poster.
 *
 * Only the poster is fetched with the page: the film (a few megabytes) waits for
 * the reader to press play.
 */
export const HomeFilm = craftComponent(
  'HomeFilm',
  function* (input: HomeFilmInput) {
    const base = yield* input.base();
    return figure({ class: homeFilmUi.root }, [
      video(
        'homeFilm',
        {
          class: homeFilmUi.film,
          controls: true,
          playsInline: true,
          preload: 'none',
          poster: withBase(base, '/assets/home-film-poster.jpg'),
          width: 1920,
          height: 1080,
          'aria-label':
            'A developer asks a coding agent for a feature. The agent writes it, and the type check, tsrs, catches its mistake at once. The app is served as it is, with only its types erased; Oxlint and the architecture rules pass. The agent then tests the feature end to end and finds a wrong total: is it the page, or the back-end? Its test was recorded, step by step, and the recording becomes a recipe. Run on a mocked back-end, the recipe gives the right total; run on the live one, the wrong total: the fault is in the back-end. Once fixed, the recipe finishes the journey, down to the payment, and is exported, step for step, to an end-to-end test. This is a platform CraftTS provides: the agent has the tools to write recipes, replay them and repair them, and each one serves as an end-to-end test. The app ships in production mode, and runs on more than one engine.',
        },
        [
          source({
            src: withBase(base, '/assets/home-film.mp4'),
            type: 'video/mp4',
          }),
        ],
      ),
      figcaption(
        { class: homeFilmUi.caption },
        'From a prompt to production: one feature request, followed shot by shot. A little over a minute and a half, with sound.',
      ),
    ]);
  },
);
