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

/** A name that stands for one service: not widened to `string`, not a union. */
type SingleServiceName<Name, All = Name> = [Name] extends [string]
  ? string extends Name
    ? never
    : Name extends unknown
      ? [Exclude<All, Name>] extends [never]
        ? Name
        : never
      : never
  : never;

/**
 * Names a list entry proves. An entry that can be one of several providers
 * proves what all of them prove: the contravariant position intersects the
 * name sets of the union members.
 */
type EntryProvidedNames<Entry> = (
  Entry extends unknown ? (names: MemberProvidedNames<Entry>) => void : never
) extends (names: infer Names) => void
  ? Names
  : never;

type MemberProvidedNames<Entry> = 0 extends 1 & Entry
  ? never
  : Entry extends {
        readonly [CRAFT_SERVICE_PROVIDER_TYPE_BRAND]: { name: infer Name };
      }
    ? SingleServiceName<Name>
    : Entry extends readonly unknown[]
      ? RequiredMembersNames<Entry>
      : never;

/**
 * Walks the required members of a list once, accumulating names: only a
 * required tuple element can prove a provider. The walk is tail-recursive and
 * visits each element a single time, so its cost grows linearly with the list.
 * A plain array member (`Provider[]`) is not a tuple and proves nothing, which
 * is also what stops the walk on the self-referencing `CraftServiceProvider`.
 */
type RequiredMembersNames<List, Proven = never> = List extends readonly [
  infer First,
  ...infer Rest,
]
  ? List extends Required<List>
    ? number extends List['length']
      ? RequiredMembersNames<Rest, Proven | EntryProvidedNames<First>>
      : // A fixed tuple, every element required: one mapped pass, no slicing.
        Proven | FixedMembersNames<List>
    : RequiredMembersNames<Rest, Proven | EntryProvidedNames<First>>
  : List extends readonly [...infer Rest, infer Last]
    ? RequiredMembersNames<Rest, Proven | EntryProvidedNames<Last>>
    : Proven;

type FixedMembersNames<List extends readonly unknown[]> = {
  [Index in keyof List]: EntryProvidedNames<List[Index]>;
}[number];

/** Service names provided in every possible provider list. */
export type ProvidedServiceNames<Providers> = Extract<
  EntryProvidedNames<Providers>,
  string
>;
