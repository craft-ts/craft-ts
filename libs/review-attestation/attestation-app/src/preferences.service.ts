import {
  craftComputed,
  craftMethod,
  craftService,
  state,
} from '@craft-ts/core';
import { MESSAGES } from './messages';
import { reviewDocument } from './browser-adapter';
import { initialIde, isIde, storeIde, type Ide } from './ide-links';
import {
  applyLocale,
  applyTheme,
  initialLocale,
  initialTheme,
  isLocale,
  isThemeChoice,
  storeLocale,
  storeTheme,
  type Locale,
  type ThemeChoice,
} from './preferences';

/**
 * The reviewer's tool-level choices: language and theme, each with the
 * storage write and DOM attribute update that make the choice stick and
 * take effect immediately.
 */
export const { ReviewPreferences } = craftService(
  { name: 'ReviewPreferences', providedIn: 'global' },
  function* () {
    const locale = yield* state(
      'locale',
      initialLocale(),
      function* ({ state: read, set }) {
        yield* craftMethod('choose', (value: Locale) => set(value));
        yield* craftComputed('messages', function* () {
          return MESSAGES[yield* read()];
        });
      },
    );
    const theme = yield* state('theme', initialTheme(), function* ({ set }) {
      yield* craftMethod('choose', (value: ThemeChoice) => set(value));
    });
    const ide = yield* state('ide', initialIde(), function* ({ set }) {
      yield* craftMethod('choose', (value: Ide) => set(value));
    });


    // Take the raw select value and no-op on anything unexpected, so the
    // template's change handler stays a single yield with no local guard.
    yield* craftMethod('chooseLocale', function* (value: string) {
      if (!isLocale(value)) return;
      yield* locale.choose(value);
      storeLocale(value);
      applyLocale(value, reviewDocument.documentElement);
    });
    yield* craftMethod('chooseTheme', function* (value: string) {
      if (!isThemeChoice(value)) return;
      yield* theme.choose(value);
      storeTheme(value);
      applyTheme(value, reviewDocument.documentElement);
    });
    yield* craftMethod('chooseIde', function* (value: string) {
      if (!isIde(value)) return;
      yield* ide.choose(value);
      storeIde(value);
    });
  },
);
