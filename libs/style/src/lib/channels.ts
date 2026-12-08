/**
 * The render-tree channel protocol, restated structurally.
 *
 * A class carries the obligations it raises to whatever tree it lands in. The
 * CraftTS renderer reads them through `@craft-ts/core`'s channel types; this
 * file writes the **same shapes** without importing the core, so the style
 * package — and an application built on it — needs no CraftTS renderer at all.
 *
 * It works because both sides key the payload on a plain string
 * (`'~craftChannels'`, `'~craftRequirement'`) rather than on a `unique symbol`:
 * two declarations of the same string-keyed shape are the same type. A symbol
 * would be nominal to its declaration and would force the import back.
 *
 * Kept in lockstep with `libs/core/src/lib/render/channels.ts` by
 * `libs/style/example/channels.spec.ts`, which checks that the renderer reads
 * these channels and that the two requirement shapes are interchangeable.
 */

/** Same shape as the core's `CraftChannels`. */
export interface StyleChannels {
  readonly accumulate: unknown;
  readonly obligations: unknown;
  readonly discharges: unknown;
  readonly violates: unknown;
}

/** Same shape as the core's `EmptyChannels`. */
export type EmptyStyleChannels = {
  readonly accumulate: never;
  readonly obligations: never;
  readonly discharges: never;
  readonly violates: never;
};

/**
 * Same algebra as the core's `MergeChannelUnion`: it collects channels without
 * asserting any ancestry between them, so none discharges another's demands.
 */
export type MergeStyleChannels<Channels extends StyleChannels> = {
  readonly accumulate: Channels['accumulate'];
  readonly obligations: Channels['obligations'];
  readonly discharges: Channels['discharges'];
  readonly violates: Channels['violates'];
};

/** Same shape as the core's `CraftChannelsCarrier`. */
export type StyleChannelsCarrier<
  Channels extends StyleChannels = EmptyStyleChannels,
> = {
  readonly '~craftChannels'?: Channels;
};

/** Same shape as the core's `CraftRequirement`. */
export interface StyleRequirement<
  Id extends string = string,
  Explain extends string = string,
> {
  readonly '~craftRequirement': {
    readonly id: Id;
    readonly explain: Explain;
  };
}

/**
 * Same reading as the core's `ChannelsOf`, including its `keyof` guard: the
 * carrier is optional, so without the guard every type would match and a bare
 * `string` would hand back the constraint, whose `unknown` discharges erase
 * every obligation downstream.
 */
export type StyleChannelsOf<Value> = [DeclaredStyleChannels<Value>] extends [
  never,
]
  ? EmptyStyleChannels
  : DeclaredStyleChannels<Value>;

type DeclaredStyleChannels<Value> = Value extends object
  ? '~craftChannels' extends keyof Value
    ? Value extends StyleChannelsCarrier<infer Channels extends StyleChannels>
      ? Channels
      : never
    : never
  : never;
