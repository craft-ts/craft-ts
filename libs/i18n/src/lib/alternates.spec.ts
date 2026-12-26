/**
 * The languages of `alternatesFor` are those the runtime declares. The refusals
 * are `@ts-expect-error`, checked by `typecheck-spec`.
 */
import { describe, expect, it } from 'vitest';
import { alternatesFor } from './alternates';
import { createI18nRuntime, defineLocale, msg } from './i18n';

const i18n = createI18nRuntime({
  locales: [
    defineLocale('fr', { hello: msg`Bonjour` }),
    defineLocale('en', { hello: msg`Hello` }),
  ],
});

describe('alternatesFor', () => {
  it('gives the paths of the declared languages', () => {
    expect(alternatesFor(i18n, { fr: '/fr/a', en: '/en/a' })).toEqual({
      fr: '/fr/a',
      en: '/en/a',
    });
  });

  it('refuses a missing or an unknown language', () => {
    // @ts-expect-error `en` is missing
    alternatesFor(i18n, { fr: '/fr/a' });
    // @ts-expect-error `de` is not declared
    alternatesFor(i18n, { fr: '/fr/a', en: '/en/a', de: '/de/a' });
  });
});
