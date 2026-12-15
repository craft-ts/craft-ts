import { BrowserDocument, craftService, state, craftExpose, craftMethod } from '@craft-ts/core';
import { createI18nRuntime } from '@craft-ts/i18n';
import { locales, type DemoLocale } from './i18n.service';

export const { I18n } = craftService(
  { name: 'I18n', providedIn: 'global' },
  function* () {
    const runtime = createI18nRuntime({ locales, defaultLocale: 'en-US' });
    const language = yield* state('language', 'en-US', function* ({ set }) {
      const setLocale = function* (next: DemoLocale) {
        runtime.setLocale(next);
        yield* set(next);
        yield* BrowserDocument.setLang(next);
      };

      yield* craftExpose('setLocale', setLocale);
      yield* craftMethod('change', function* (next: string) {
        if (next !== 'en-US' && next !== 'fr-FR') return;
        yield* setLocale(next);
      });
    });

    const translate = runtime.bind(language);

    yield* craftExpose('translate', translate);
  },
);
