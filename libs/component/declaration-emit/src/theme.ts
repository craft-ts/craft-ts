import { craftExpose, craftMethod, craftService, state } from '@craft-ts/core';

export type Mode = 'light' | 'dark';

/** A service the application provides itself, with its `provide*` function. */
export const { ThemeView, provideThemeView } = craftService(
  { name: 'themeView', providedIn: 'toProvide' },
  function* () {
    const mode = yield* state('mode', 'light' as Mode, function* ({ update }) {
      yield* craftMethod('toggle', () =>
        update((value) => (value === 'dark' ? 'light' : 'dark')),
      );
    });
    yield* craftExpose('toggle', mode.toggle);
  },
);
