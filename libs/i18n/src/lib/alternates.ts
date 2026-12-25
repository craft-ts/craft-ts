import type { I18nRuntime, LocaleDefinition } from './i18n';

/**
 * The `alternates` of a route head: one path per language the runtime declares.
 * A missing or an unknown language does not compile.
 *
 * ```ts
 * alternates: alternatesFor(i18n, { fr: '/fr/animals', en: '/en/animals' })
 * ```
 */
export function alternatesFor<
  const Locales extends readonly LocaleDefinition[],
>(
  _runtime: I18nRuntime<Locales>,
  paths: Readonly<Record<Locales[number]['id'], string>>,
): Readonly<Record<Locales[number]['id'], string>> {
  return paths;
}
