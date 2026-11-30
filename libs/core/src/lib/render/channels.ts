import type { CraftResourceStatus } from '../util/craft-resource-status';
import type { ReactiveReadRequest } from '../reactive-read';

/**
 * Two opaque contract channels the render tree carries from a node to its
 * ancestors. The core never looks inside them: it only knows how to union them
 * (`accumulate`), how to subtract a discharge from an obligation
 * (`obligations`), and how to intersect an obligation with a violation
 * (`violates`).
 *
 * Everything that gives those payloads a meaning — CSS names, error wording,
 * the fact that an obligation is about `overflow` at all — lives outside the
 * core, in `@craft-ts/style`. Keeping the algebra here and the vocabulary there
 * is what lets a second vocabulary reuse the same plumbing without the core
 * growing a single CSS identifier.
 */
export interface CraftChannels {
  /** Facts that survive every ancestor: they only ever grow upwards. */
  readonly accumulate: unknown;
  /** Demands a node makes on some ancestor, still unmet at this point. */
  readonly obligations: unknown;
  /** Demands this subtree already answered — they cancel matching obligations. */
  readonly discharges: unknown;
  /** Demands this subtree actively breaks, should one cross it. */
  readonly violates: unknown;
}

/**
 * The neutral element. A node that says nothing about style resolves to this,
 * which is what keeps the channel invisible in the printed type of every
 * component written before the style system existed.
 */
export type EmptyChannels = {
  readonly accumulate: never;
  readonly obligations: never;
  readonly discharges: never;
  readonly violates: never;
};

/**
 * Merges two sibling (or parent/child) channel sets.
 *
 * `obligations` is the only asymmetric field: a discharge coming from *either*
 * side cancels an obligation coming from *either* side. That is deliberate —
 * the parent that provides a scroll port and the child that requires one meet
 * exactly once, at the node that contains them both, and the demand must not
 * survive past it.
 */
export type MergeChannels<L extends CraftChannels, R extends CraftChannels> = {
  readonly accumulate: L['accumulate'] | R['accumulate'];
  readonly obligations: Exclude<
    L['obligations'] | R['obligations'],
    L['discharges'] | R['discharges']
  >;
  readonly discharges: L['discharges'] | R['discharges'];
  readonly violates: L['violates'] | R['violates'];
};

/**
 * Merges a *union* of channel sets — the shape siblings arrive in, since the
 * render tree collects children as a union rather than a tuple.
 *
 * Equivalent to folding {@link MergeChannels} over the same sets in any order:
 * `Exclude` distributes, so a discharge in the third child still cancels an
 * obligation raised by the first. Written as a union merge because that is
 * cheaper than a recursive fold and because the node types have no tuple to
 * fold over.
 */
export type MergeChannelUnion<Channels extends CraftChannels> = {
  readonly accumulate: Channels['accumulate'];
  readonly obligations: Exclude<
    Channels['obligations'],
    Channels['discharges']
  >;
  readonly discharges: Channels['discharges'];
  readonly violates: Channels['violates'];
};

/**
 * A channel set reduced to its four resolved payload unions.
 *
 * An interface on purpose: a reference to it carries nothing but those
 * unions. A merged set (`MergeChannelUnion<…>`) keeps the raw sets it was built
 * from as type arguments, and each of those keeps its own children's — so a
 * parent that instantiates a type containing it walks the whole tree below,
 * one level deeper per nested component (issue #40).
 */
export interface SealedChannels<
  Accumulate = never,
  Obligations = never,
  Discharges = never,
  Violates = never,
> extends CraftChannels {
  readonly accumulate: Accumulate;
  readonly obligations: Obligations;
  readonly discharges: Discharges;
  readonly violates: Violates;
}

/**
 * Stores a channel set in a flat form at a component boundary: the same
 * payloads, without the provenance of the merge that produced them. The common
 * case — a template that says nothing about style — stays {@link EmptyChannels}.
 */
export type SealChannels<Channels extends CraftChannels> = [Channels] extends [
  {
    readonly accumulate: infer Accumulate;
    readonly obligations: infer Obligations;
    readonly discharges: infer Discharges;
    readonly violates: infer Violates;
  },
]
  ? [Accumulate | Obligations | Discharges | Violates] extends [never]
    ? EmptyChannels
    : // Each payload is rebuilt inline: a union produced by an alias keeps
      // that alias's arguments, which here are the raw sets of the whole tree.
      SealedChannels<
        Accumulate extends unknown ? Accumulate : never,
        Obligations extends unknown ? Obligations : never,
        Discharges extends unknown ? Discharges : never,
        Violates extends unknown ? Violates : never
      >
  : Channels;

/**
 * Non-empty when some node on the path violates an obligation that is still
 * open beneath it — the clip-inside-a-scroll-port case. It is `Extract` and not
 * `Exclude` on purpose: we want the offending demand itself, so the message can
 * name it.
 */
export type PathViolations<C extends CraftChannels> = Extract<
  C['obligations'],
  C['violates']
>;

/** Obligations that reach a sealing boundary without ever being answered. */
export type UndischargedObligations<C extends CraftChannels> = C['obligations'];

export declare const CRAFT_REQUIREMENT: unique symbol;

/**
 * The shape a channel payload takes when it wants to explain itself.
 *
 * The core still knows nothing about CSS: an id and a sentence, both opaque
 * strings it never interprets. What it gains is the ability to *quote* a
 * payload in an error message instead of printing an anonymous type — which is
 * the difference between "something in this subtree is unsatisfied" and a
 * message that says which thing, and what to do about it.
 *
 * Required, not optional. An optional marker would match every payload and hand
 * back the constraint, so every message would be built from `string`.
 */
export interface CraftRequirement<
  Id extends string = string,
  Explain extends string = string,
> {
  readonly [CRAFT_REQUIREMENT]: { readonly id: Id; readonly explain: Explain };
}

/**
 * One payload, rendered as a sentence.
 *
 * The bare parameter matters: a conditional distributes only over a naked type
 * parameter, and `never extends CraftRequirement<infer Id, …>` is **true** —
 * `Id` then falls back to its constraint and the message talks about a
 * requirement named `string`. A tree with nothing open would fail to seal.
 */
export type RequirementMessage<Payload> =
  Payload extends CraftRequirement<infer Id, infer Explain>
    ? `'${Id}' is required by this subtree and nothing above it provides one. ${Explain}`
    : never;

/** Every unmet requirement of a channel set, as sentences. */
export type UnmetRequirements<C extends CraftChannels> = RequirementMessage<
  C['obligations']
>;

/** Reads a channel set off a carrier, falling back to the neutral element. */
export type ChannelsOf<Value> = [HasChannels<Value>] extends [never]
  ? EmptyChannels
  : HasChannels<Value>;

/**
 * The channel set a value declares, or `never` if it declares none.
 *
 * The `keyof` guard is what makes this sound. Testing `Value extends
 * CraftChannelsCarrier<infer C>` alone is not enough: the carrier property is
 * optional, so *every* type passes the check, and for one that has no
 * inference site — a bare `string` child, say — TypeScript falls back to the
 * constraint and hands back `CraftChannels` itself. That set has `unknown` for
 * `discharges`, and one `Exclude<…, unknown>` downstream silently erases every
 * obligation in the tree. Asking whether the key is actually there first is
 * the difference between a channel that works and one that reports `never`
 * everywhere while looking correct.
 */
type HasChannels<Value> = Value extends object
  ? typeof CRAFT_CHANNELS extends keyof Value
    ? Value extends CraftChannelsCarrier<infer Channels extends CraftChannels>
      ? Channels
      : never
    : never
  : never;

export declare const CRAFT_CHANNELS: unique symbol;

/**
 * Type-only carrier. Optional, so an untouched node stays structurally
 * assignable to one that carries channels and nothing in the existing tree has
 * to be updated to keep compiling.
 */
export type CraftChannelsCarrier<
  Channels extends CraftChannels = EmptyChannels,
> = {
  readonly [CRAFT_CHANNELS]?: Channels;
};

// ---- EXPERIMENT: loading obligation (kept in this file on purpose, see notes)
/**
 * EXPERIMENT — loading obligation.
 *
 * Rendering the `value` of an async source (query, mutation, asyncProcess) —
 * directly or through a `craftComputed` that read it — opens an obligation:
 * *something* in the component must say what happens while that source loads.
 * A `source.matchStatus(...)` (which cannot leave `loading` out) or an
 * `isLoading` read in the same template discharges it, as does an explicit
 * `loadingIgnored(...)`.
 *
 * It rides on the render-tree channels: an obligation and its discharge cancel
 * at the node that contains both, so "handled anywhere in the component" comes
 * for free, and what stays open reaches the component boundary.
 */
export type CraftLoadingNeed<Source extends string> = CraftRequirement<
  `loading:${Source}`,
  'Render source.matchStatus({ loading, otherwise }) or its isLoading in this template, or say loadingIgnored(source).'
>;

export type CraftLoadingObligationChannels<Source extends string> =
  SealedChannels<never, CraftLoadingNeed<Source>, never, never>;

export type CraftLoadingDischargeChannels<Source extends string> =
  SealedChannels<never, never, CraftLoadingNeed<Source>, never>;

/** Carried by a source's `value`: rendering it opens the obligation. */
export type CraftLoadingObligation<Source extends string> =
  CraftChannelsCarrier<CraftLoadingObligationChannels<Source>>;

/** Carried by a source's `isLoading` and its `matchStatus`: rendering either discharges it. */
export type CraftLoadingDischarge<Source extends string> =
  CraftChannelsCarrier<CraftLoadingDischargeChannels<Source>>;

/**
 * Type-only yield that carries a channel set out of a `yield* x()` read, so a
 * `craftComputed` can inherit what it read. Never yielded at runtime.
 */
export interface CraftChannelsMarker<Obligations, Discharges> {
  readonly __craftChannelObligations__: Obligations;
  readonly __craftChannelDischarges__: Discharges;
}

/** The marker a read of `Value` contributes (`never` when it carries none). */
export type CraftChannelsMarkerOf<Value> = Value extends object
  ? typeof CRAFT_CHANNELS extends keyof Value
    ? Value extends CraftChannelsCarrier<
        infer Channels extends SealedChannels<any, any, any, any>
      >
      ? [Channels['obligations'] | Channels['discharges']] extends [never]
        ? never
        : CraftChannelsMarker<Channels['obligations'], Channels['discharges']>
      : never
    : never
  : never;

// `any` yields (an untyped generator, a handler) must carry nothing: an `any`
// discharge would erase every obligation of the tree through `Exclude`.
type MarkersOf<Yielded> = 0 extends 1 & Yielded
  ? never
  : Extract<Yielded, CraftChannelsMarker<any, any>>;

/** The channels a computation inherits from what it read. */
export type CraftChannelsFromYielded<Yielded> = [MarkersOf<Yielded>] extends [
  never,
]
  ? unknown
  : CraftChannelsCarrier<
      SealedChannels<
        never,
        Exclude<
          MarkersOf<Yielded>['__craftChannelObligations__'],
          MarkersOf<Yielded>['__craftChannelDischarges__']
        >,
        MarkersOf<Yielded>['__craftChannelDischarges__'],
        never
      >
    >;

/** Loading needs still open in a channel payload. */
export type OpenLoadingNeeds<Obligations> =
  Obligations extends CraftRequirement<`loading:${infer Source}`, any>
    ? Source
    : never;

/** Status matches with a generator handler that a template renders. */
export type OpenStatusMatchGeneratorNeeds<Obligations> =
  Obligations extends CraftRequirement<
    `status-match-generator:${infer Source}`,
    any
  >
    ? Source
    : never;

/**
 * The explicit way out: this computation renders `source`'s value and chooses
 * not to show its loading. `reason` is for the reader of the code; it is kept
 * so the choice can be grepped and reviewed.
 *
 * ```ts
 * const label = yield* craftComputed('label', function* () {
 *   yield* loadingIgnored(users, 'seeded by SSR, never empty');
 *   return (yield* users.value())?.name ?? '';
 * });
 * ```
 */
export function loadingIgnored<Source extends string>(
  source: { readonly value: CraftLoadingObligation<Source> },
  reason: string,
): Generator<CraftChannelsMarker<never, CraftLoadingNeed<Source>>, void, unknown>;
export function* loadingIgnored(): Generator<never, void, unknown> {
  // Type-only: nothing is yielded at runtime.
}

/** What a computation that read `Yielded` re-emits when it is itself read. */
export type CraftChannelsMarkerFromYielded<Yielded> = [
  MarkersOf<Yielded>,
] extends [never]
  ? never
  : CraftChannelsMarker<
      Exclude<
        MarkersOf<Yielded>['__craftChannelObligations__'],
        MarkersOf<Yielded>['__craftChannelDischarges__']
      >,
      MarkersOf<Yielded>['__craftChannelDischarges__']
    >;

/** The channel set a bound generator contributes through its yields. */
export type CraftChannelSetFromYielded<Yielded> = [MarkersOf<Yielded>] extends [
  never,
]
  ? never
  : SealedChannels<
      never,
      MarkersOf<Yielded>['__craftChannelObligations__'],
      MarkersOf<Yielded>['__craftChannelDischarges__'],
      never
    >;

/**
 * A resource ref as an insertion sees it, with the loading brands of its
 * source. Applied only where an insertion context is built, so the shared
 * `CraftResourceRef` (and every constraint written against it) is untouched.
 */
export type CraftLoadingBrandedRef<
  Ref extends { readonly value: unknown; readonly status: unknown; readonly isLoading: unknown },
  Source extends string,
> = string extends Source
  ? Ref
  : Omit<Ref, 'value' | 'status' | 'isLoading'> & {
      readonly value: Ref['value'] & CraftLoadingObligation<Source>;
      readonly isLoading: Ref['isLoading'] & CraftLoadingDischarge<Source>;
      readonly matchStatus: CraftStatusMatcher<Source>;
    };

/**
 * The handlers of `source.matchStatus(...)`. `loading` is required: a status
 * match exists to say what the loading case does. `otherwise` covers every
 * status not named, so the match stays short without forgetting one.
 */
export type CraftStatusMatchHandlers = {
  readonly loading: (status: 'loading') => unknown;
  // Every status but `loading`, which has its own mandatory case.
  readonly otherwise: (status: Exclude<CraftResourceStatus, 'loading'>) => unknown;
} & {
  readonly [Status in Exclude<CraftResourceStatus, 'loading'>]?: (
    status: Status,
  ) => unknown;
};

/** Rejects a key that is not a status (a typo would silently fall to `otherwise`). */
export type CraftStatusMatchExactKeys<Handlers> = {
  readonly [Key in keyof Handlers]: Key extends keyof CraftStatusMatchHandlers
    ? Handlers[Key]
    : never;
};

type StatusHandlerResults<Handlers> = {
  [Key in keyof Handlers]: Handlers[Key] extends (...args: any[]) => infer Result
    ? Result
    : never;
}[keyof Handlers];

/** A handler may be a generator (in a computed): its return is the output. */
type StatusHandlerOutput<Result> =
  Result extends Generator<any, infer Output, any> ? Output : Result;
type StatusHandlerYields<Result> =
  Result extends Generator<infer Yielded, any, any> ? Yielded : never;

/**
 * An unnamed source (`Name = string`, a generic helper's parameter) discharges
 * nothing, yet a named source must stay assignable to it. Optional members do
 * both: every named marker fits, and `MarkersOf` (which extracts *required*
 * members) never picks it up, so no `string` discharge erases real needs.
 */
type UnnamedStatusMatchMarker = {
  readonly __craftChannelObligations__?: never;
  readonly __craftChannelDischarges__?: unknown;
};

type StatusMatchDischargeMarker<Source extends string> = string extends Source
  ? UnnamedStatusMatchMarker
  : CraftChannelsMarker<never, CraftLoadingNeed<Source>>;

/**
 * What `source.matchStatus(...)` returns. One value, two uses:
 * - in a template it is a `match` node (the handlers return nodes);
 * - in a computed it is driven with `yield*` (the handlers return values).
 * Either way it discharges `source`'s loading obligation, since the `loading`
 * case cannot be left out.
 */
export interface CraftStatusMatch<
  Output,
  Source extends string,
  Yielded = never,
  Driven extends boolean = false,
> {
  readonly kind: 'match';
  // A generator handler runs only when the match is driven with `yield*` (in a
  // computed): a template would get the generator, not what it returns, so a
  // template raises `CraftStatusMatchGeneratorNeed` for such a match.
  readonly __craftStatusMatchDriven__?: Driven;
  readonly source: unknown;
  readonly key: PropertyKey;
  readonly handlers: Readonly<Record<string, () => unknown>>;
  readonly __craftStatusMatchOutput__?: Output;
  readonly __craftStatusMatchSource__?: Source;
  [Symbol.iterator](): Generator<
    | ReactiveReadRequest<CraftResourceStatus>
    | Yielded
    | StatusMatchDischargeMarker<Source>,
    Output,
    unknown
  >;
}

/**
 * Raised by a template that renders a status match with a generator handler.
 * Nothing discharges it: the handler has to become a plain function there.
 */
export type CraftStatusMatchGeneratorNeed<Source extends string> = CraftRequirement<
  `status-match-generator:${Source}`,
  'A matchStatus handler written as a generator only runs with yield* in a computed. In a template, return the nodes from a plain function.'
>;

export type CraftStatusMatchGeneratorChannels<Source extends string> =
  SealedChannels<never, CraftStatusMatchGeneratorNeed<Source>, never, never>;

/** `source.matchStatus`: `Yielded` and `Carrier` let a service shortcut add its own request and dependencies. */
export type CraftStatusMatcher<
  Source extends string,
  Yielded = never,
  Carrier = unknown,
> = (<const Handlers extends CraftStatusMatchHandlers>(
  handlers: Handlers & CraftStatusMatchExactKeys<Handlers>,
) => CraftStatusMatch<
  StatusHandlerOutput<StatusHandlerResults<Handlers>>,
  Source,
  Yielded | StatusHandlerYields<StatusHandlerResults<Handlers>>,
  [Extract<StatusHandlerResults<Handlers>, Generator<any, any, any>>] extends [never]
    ? false
    : true
> &
  Carrier) & {
  readonly __craftStatusMatcherSource__?: Source;
};
