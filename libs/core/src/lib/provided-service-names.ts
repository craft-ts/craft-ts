import type {
  CRAFT_SERVICE_PROVIDER_BRAND,
  CRAFT_SERVICE_PROVIDER_TYPE_BRAND,
} from './craft-service.shared';

/**
 * Which services a provider list proves.
 *
 * A service is proven only when every list the host can end up with contains
 * its provider as a required member: a fixed list (a literal, a tuple, an
 * `as const` constant). A conditional or widened list (`flag ? [p()] : []`, a
 * `.filter(...)`, a conditional spread, an inferred array, an optional or
 * unbranded member) can leave the provider out at runtime, so it proves
 * nothing and the service stays required of the parent scope.
 *
 * One definition for primitives, components, applications and routes.
 */

export type ProviderMetadata<
  Provider,
  Depth extends readonly unknown[] = [],
> = 0 extends 1 & Provider
  ? never
  : Provider extends { readonly [CRAFT_SERVICE_PROVIDER_BRAND]?: infer Meta }
    ? Meta
    : // `CraftServiceProvider` contains `CraftServiceProvider[]`: a widened
      // provider would unfold forever. Nested lists stop well before that.
      Depth['length'] extends 6
      ? never
      : Provider extends readonly (infer Entry)[]
        ? ProviderMetadata<Entry, [...Depth, unknown]>
        : never;

type PossibleProviderNames<Providers> =
  ProviderMetadata<Providers> extends infer Meta
    ? Meta extends { name: infer Name extends string }
      ? string extends Name
        ? never
        : Name
      : never
    : never;

/** Only required tuple elements can prove that a provider is present. */
type ContainsProvider<Entry, Name extends string> = 0 extends 1 & Entry
  ? false
  : Entry extends {
        readonly [CRAFT_SERVICE_PROVIDER_TYPE_BRAND]: { name: infer Provided };
      }
    ? [Provided] extends [Name]
      ? true
      : false
    : Entry extends readonly [infer First, ...infer Rest]
      ? false extends ContainsProvider<First, Name>
        ? ContainsProvider<Rest, Name>
        : true
      : Entry extends readonly [...infer Rest, infer Last]
        ? false extends ContainsProvider<Last, Name>
          ? ContainsProvider<Rest, Name>
          : true
        : false;

type DefiniteProviderNames<Providers, Name> = Name extends string
  ? false extends ContainsProvider<Providers, Name>
    ? never
    : Name
  : never;

/** Service names provided in every possible provider list. */
export type ProvidedServiceNames<Providers> = DefiniteProviderNames<
  Providers,
  PossibleProviderNames<Providers>
>;
