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
 * production. It is rendered by `tools/home-film`, which also takes its poster.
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
            'A developer asks a coding agent for a feature. The type check catches the agent’s mistake, the lint and architecture rules pass, a recorded session is replayed to prove a fix, and the app ships in production mode.',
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
        'From a prompt to production: one feature request, followed through CraftTS. One minute, no sound.',
      ),
    ]);
  },
);
