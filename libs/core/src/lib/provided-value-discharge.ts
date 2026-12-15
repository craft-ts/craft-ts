/**
 * Which missing providers a provided dependency value discharges. Internal:
 * shared by `RouteCheckedDI` and `AppCheckedDI`, not part of the public API.
 */

export type IsAnyContract<Value> = 0 extends 1 & Value ? true : false;

/** The members a Craft service entry is made of, and nothing else. */
type ServiceMetadataKeys =
  | 'providedIn'
  | 'dependencies'
  | 'browserBoundary'
  | 'appStart';

/**
 * A provided value discharges a requirement only when it IS that requirement:
 * it satisfies the entry AND carries every member of the service (the entry
 * minus its metadata). An open value (`{}`, `object`, `Record<…>`, a weak
 * type) satisfies the entry without carrying its members, so it discharges
 * nothing. An entry made of metadata alone — a Craft service — has nothing to
 * compare: only its name discharges it.
 */
type SameProvidedValue<Dependency, ProvidedValues> = [
  Exclude<keyof Dependency, ServiceMetadataKeys>,
] extends [never]
  ? never
  : ProvidedValues extends unknown
    ? [Dependency] extends [ProvidedValues]
      ? [ProvidedValues] extends [Omit<Dependency, ServiceMetadataKeys>]
        ? true
        : never
      : never
    : never;

/**
 * From a `MissingProviderMap`, find the Effect requirements (entries that
 * carry members beyond the service metadata) a provided value stands for, e.g.
 * the policy a `provideLayer` supplies. Returns the union of those names.
 * Craft services are never matched here: they leave by name.
 */
export type NamesMatchingProvidedValues<
  MissingProviders extends object,
  ProvidedValues,
> = {
  [Name in Extract<keyof MissingProviders, string>]: IsAnyContract<
    MissingProviders[Name]
  > extends true
    ? // `any extends ProvidedValues` holds whatever was provided.
      never
    : [SameProvidedValue<MissingProviders[Name], ProvidedValues>] extends [
          never,
        ]
      ? never
      : Name;
}[Extract<keyof MissingProviders, string>];
