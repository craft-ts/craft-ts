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
 * production and played as a game, with the measured times of the toolchain. It
 * is rendered by `tools/home-film`, which also takes its poster.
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
            'A game in one level. A developer asks a coding agent for a feature. The agent runs: the type check catches its mistake at once, the lint and architecture gates pass, a recorded session is replayed until a fix passes, and the app ships in production mode. The run ends on the measured times of the toolchain.',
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
        'From a prompt to production, as a speedrun: one feature request, and what the toolchain costs. One minute, no sound.',
      ),
    ]);
  },
);
