import type { UnionToIntersection } from '@craft-ts/core';
import { ɵCraftNavigationNames } from '@craft-ts/core/internal';
import type {
  NavigationsOfChildren,
  NeedsOfChildren,
} from './handle-navigations';
import type { CraftNode, NavigationsNode } from './render/vnode';

type Names = Readonly<Record<string, string>>;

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

/** The needs, with each renamed navigation under its new name. */
type WithRenamed<Needs, Renamed extends Names> = Needs extends {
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
 * same name: the answer receives the union of the data.
 */
type RenamedNeeds<Missing, Renamed extends Names> = {
  [New in Renamed[keyof Renamed] as `navigation:${New}`]: UnionToIntersection<
    {
      [Old in keyof Renamed]: Renamed[Old] extends New
        ? Missing[`navigation:${Old & string}` & keyof Missing]
        : never;
    }[keyof Renamed]
  >;
};

/** What `renameNavigations(...)` gives to `.pipe(...)`. */
export interface RenameNavigations<
  Renamed extends Names = Names,
  Known extends string = string,
> extends ɵCraftNavigationNames<Renamed> {
  /** Types only: the names the node asks for. */
  readonly known?: Known;
}

/** The `.pipe(renameNavigations(...))` of a node, whatever the node. */
export interface RenameNavigationsPipe {
  <Self, const Renamed extends Names>(
    this: Self,
    names: RenameNavigations<
      Renamed,
      Extract<keyof NavigationsOfChildren<Self>, string>
    > & {
      readonly names: UnknownNamesCheck<
        Renamed,
        keyof NavigationsOfChildren<Self>
      >;
    },
  ): NavigationsNode<
    WithRenamed<NeedsOfChildren<Self>, Renamed>,
    Extract<Self, CraftNode>
  >;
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
  const Renamed extends Names,
  const Known extends string = string,
>(
  names: Renamed & {
    readonly [Name in NoInfer<Known>]?: string;
  } & UnknownNamesCheck<Renamed, NoInfer<Known>>,
): RenameNavigations<Renamed, Known> {
  return new ɵCraftNavigationNames(names);
}
