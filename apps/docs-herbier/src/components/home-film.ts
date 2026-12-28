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
            'A developer asks a coding agent for a feature. The agent writes it, and the type check, tsrs, catches its mistake at once. The app is served as it is, with only its types erased; Oxlint and the architecture rules pass. The developer tries the app and reports a wrong total: the agent replays the recorded session, fixes it, and proves the fix on the same recording. The app ships in production mode, and runs on more than one engine.',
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
        'From a prompt to production: one feature request, followed shot by shot. A little over a minute, no sound.',
      ),
    ]);
  },
);
