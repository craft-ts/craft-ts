import type { UnionToIntersection } from '@craft-ts/core';
import {
  ɵCraftNavigationNames,
  type ɵCraftNavigationsAskedFromAbove,
  type ɵCraftRefusedTable,
  type ɵCraftTableRefusal,
} from '@craft-ts/core/internal';
import type {
  NavigationsOfChildren,
  NeedsOfChildren,
} from './handle-navigations';
import type { CraftNode, NavigationsNode } from './render/vnode';

export type NavigationNames = Readonly<Record<string, string>>;

/** The names of the table the node does not ask for. */
type UnknownNamesCheck<Renamed, Known extends PropertyKey> = [
  Exclude<keyof Renamed, Known>,
] extends [never]
  ? unknown
  : {
      [Name in Exclude<keyof Renamed, Known>]: {
        readonly ERROR: `No link below is named "${Name & string}"`;
      };
    };

/** The table whose names cannot be read is refused before what it says. */
type NamesTableCheck<Renamed> = ɵCraftRefusedTable<
  ɵCraftTableRefusal<Renamed, "go: ok ? 'one' : 'other'">
>;

/**
 * The names of the table given a new one nobody can read in the types: a
 * `string`, or a name that may be missing, hides which navigation the route has
 * to answer.
 */
type WrittenNamesCheck<Renamed> = [HiddenNames<Renamed>] extends [never]
  ? unknown
  : {
      [Name in HiddenNames<Renamed>]: {
        readonly ERROR: `Write the new name of "${Name & string}" in full letters, or as a union of names: a string, or a name that may be missing, hides it from the route`;
      };
    };

/**
 * `Record` keeps an index signature, not a key, for `string` and its patterns.
 * A name that may be missing from the table is as unreadable.
 */
type HiddenNames<Renamed> = {
  [Name in keyof Renamed]-?: undefined extends Renamed[Name]
    ? Name
    : {} extends Record<Extract<Renamed[Name], string>, true>
      ? Name
      : never;
}[keyof Renamed];

/**
 * A service provided above the pipe asks for the old name there: the new one
 * would have an answer that the service never reaches.
 */
type RenamedFromAboveCheck<Renamed, Needs> = Needs extends {
  missingProvider: infer Missing;
}
  ? ɵCraftNavigationsAskedFromAbove<
      Missing,
      keyof Renamed,
      'this new name, where it cannot see it. Provide it below, or keep the name'
    > extends infer Asked
    ? [keyof Asked] extends [never]
      ? unknown
      : { [Name in keyof Asked]: { readonly ERROR: Asked[Name] } }
    : never
  : unknown;

/** The needs, with each renamed navigation under its new name. */
type WithRenamed<Needs, Renamed extends NavigationNames> = Needs extends {
  missingProvider: infer Missing;
}
  ? Omit<Needs, 'missingProvider'> & {
      missingProvider: Omit<
        Missing,
        `navigation:${Extract<keyof Renamed, string>}`
      > &
        RenamedNeeds<Missing, Renamed>;
    }
  : never;

/**
 * Two names given the same new one intersect their needs, like two links of the
 * same name: the answer receives the union of the data. A name given one of
 * several asks for each of them.
 */
type RenamedNeeds<Missing, Renamed extends NavigationNames> = {
  [New in Renamed[keyof Renamed] as `navigation:${New}`]: UnionToIntersection<
    {
      [Old in keyof Renamed]: New extends Renamed[Old]
        ? Missing[`navigation:${Old & string}` & keyof Missing]
        : never;
    }[keyof Renamed]
  >;
};

/** What `renameNavigations(...)` gives to `.pipe(...)`. */
export interface RenameNavigations<
  Renamed extends NavigationNames = NavigationNames,
  Known extends string = string,
> extends ɵCraftNavigationNames<Renamed> {
  /** Types only: the names the node asks for. */
  readonly known?: Known;
}

/** What the pipe of the node `Self` takes: names the node asks for. */
export type RenamedNavigations<
  Self,
  Renamed extends NavigationNames,
> = RenameNavigations<
  Renamed,
  Extract<keyof NavigationsOfChildren<Self>, string>
> & {
  readonly names: NamesTableCheck<Renamed> &
    UnknownNamesCheck<Renamed, keyof NavigationsOfChildren<Self>> &
    WrittenNamesCheck<Renamed> &
    RenamedFromAboveCheck<Renamed, NeedsOfChildren<Self>>;
};

/** The node `Self`, asking for its navigations under their new names. */
export type RenamedNavigationsNode<
  Self,
  Renamed extends NavigationNames,
> = NavigationsNode<
  WithRenamed<NeedsOfChildren<Self>, Renamed>,
  Extract<Self, CraftNode>
>;

/** The `.pipe(renameNavigations(...))` of a node, whatever the node. */
export interface RenameNavigationsPipe {
  <Self, const Renamed extends NavigationNames>(
    this: Self,
    names: RenamedNavigations<Self, Renamed>,
  ): RenamedNavigationsNode<Self, Renamed>;
}

/**
 * Gives other names to the navigations that rise from a node: two components
 * that both say `back` for different things, a name that says nothing once out
 * of its component. The data does not change.
 *
 * ```ts
 * Panel({ product }).pipe(renameNavigations({ back: 'closePanel' }))
 * ```
 *
 * Above the pipe, `back` no longer exists: the route answers `closePanel`.
 */
export function renameNavigations<
  const Renamed extends NavigationNames,
  const Known extends string = string,
>(
  names: Renamed & {
    readonly [Name in NoInfer<Known>]?: string;
  } & NamesTableCheck<Renamed> &
    UnknownNamesCheck<Renamed, NoInfer<Known>> &
    WrittenNamesCheck<Renamed>,
): RenameNavigations<Renamed, Known> {
  return new ɵCraftNavigationNames(names);
}
