import {
  CraftInjector,
  inject,
  isSignal,
  runInCraftContext,
  untracked,
  type Provider,
  type Signal,
} from './host/craft-compat';
import {
  CRAFT_EXPOSE_MARKER,
  SERVICE_TRACKED_DEPS_REQUEST_MARKER,
} from './craft-generator-runtime';
import type { ConcreteServiceScope } from './craft-service.shared';
import type {
  ProviderMetadata,
  ProvidedServiceNames,
} from './provided-service-names';
import type {
  CompleteServiceDependencyMapFromYielded,
  MergeServiceDependencyMaps,
  SERVICE_HELPER_DEPENDENCIES,
  ServiceHelperDependencies,
} from './craft-service';
import type { CraftGenExceptionMarker } from './craft-gen';
import { markNamedReactiveProperties, markYieldableValue } from './yieldable';
import {
  DEEP_YIELDABLE,
  type YieldableReactiveValue,
  type YieldableValueName,
} from './reactive-read';
import type { CraftInsertionMarkerRequest } from './insertion-marker';
import { PROVIDERS_CALLBACK, type ProvidersOperator } from './with-providers';

export type { ProvidedServiceNames } from './provided-service-names';

export {
  CRAFT_INSERTION_MARKER,
  ɵinsertionMarker,
  type CraftInsertionMarkerRequest,
} from './insertion-marker';

/**
 * Dependency map carried by a primitive (`mutation`, `query`, `asyncProcess`,
 * `state`, `queryParams`, …) on its phantom
 * `[SERVICE_HELPER_DEPENDENCIES]` property.
 */
export type HelperDependencyMap<Helper> = Helper extends {
  readonly [SERVICE_HELPER_DEPENDENCIES]?: infer Map extends object;
}
  ? Map
  : {};

/**
 * Request yielded by a primitive generator (see {@link CraftPrimitiveGen}).
 * Type-level only: it carries the primitive's dependency map so the enclosing
 * `craftService` folds it into its own dependency tree. At runtime it is a
 * no-op (see `runCraftGenerator`).
 */
export interface ServiceTrackedDepsRequest<DepMap extends object = object> {
  readonly [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true;
  /** Phantom carrier — never read at runtime. */
  readonly depMap?: DepMap;
  readonly providedIn: ConcreteServiceScope;
  readonly resolve: (
    injector: CraftInjector,
    hostScope: ConcreteServiceScope,
  ) => unknown;
}

/**
 * The generator returned by the craft primitives (`state`, `query`, `mutation`,
 * `asyncProcess`, `queryParams`). Consume it with `yield*` inside a generator
 * host (a `craftService` factory, `craftGen`, …) or with `craftUse(...)` in a
 * component field:
 *
 * ```ts
 * // inside a craftService factory
 * const users = yield* query({ ... });
 *
 * // in a component field
 * readonly users = craftUse(query({ ... }));
 * ```
 *
 * Yields a single {@link ServiceTrackedDepsRequest} carrying the primitive's
 * dependency map (type-level only, no-op at runtime), then resolves to the
 * primitive ref. Like any generator it is single-use: driving it a second time
 * yields nothing and returns `undefined`.
 */
type PrimitiveExceptionUnion<Ref> = Ref extends {
  readonly exception: Signal<infer Exception>;
}
  ? Extract<Exception, { readonly _tag: string }>
  : never;

/**
 * Whether a primitive's loader only runs when something calls it, never on
 * construction: a mutation (`mutate`), a `method`-driven asyncProcess or query
 * (`method` / `call`), an asyncProcess driven by a source (`source`, run on each
 * emission). A query always carries `resourceParamsSrc` and `source`, whether
 * its params or a source drive it: nothing tells the two apart, so a
 * source-driven query stays counted (an over-approximation, never a missed
 * exception). An asyncProcess driven by params exposes neither `method` nor
 * `source`.
 */
type StartsOnCall<Ref> = Ref extends { readonly kind: 'mutation' }
  ? true
  : Ref extends { readonly method: unknown } | { readonly call: unknown }
    ? true
    : Ref extends { readonly resourceParamsSrc: unknown }
      ? false
      : Ref extends { readonly source: unknown }
        ? true
        : false;

/**
 * The exceptions a primitive may raise **while its owner is being built**.
 *
 * What a loader produces when it only runs on a call (see {@link StartsOnCall})
 * is not an initialization exception, so such a primitive advertises none.
 * Whoever reads its outcome (`settled(mutation)`, `mutation.exception()`)
 * declares it at the read. A query or asyncProcess whose loader starts when its
 * params resolve at construction does advertise its exceptions.
 */
type PrimitiveExceptionMarker<Ref> =
  StartsOnCall<Ref> extends true
    ? never
    : [PrimitiveExceptionUnion<Ref>] extends [never]
      ? never
      : CraftGenExceptionMarker<PrimitiveExceptionUnion<Ref>>;

/**
 * A generator's `Yielded` is an INFERRED union, and TypeScript subtype-reduces
 * those: `ServiceTrackedDepsRequest<{}>` is a supertype of every other tracked
 * request, so a primitive with no dependency would swallow the requests of every
 * primitive yielded beside it. Collapsing an empty map to `never` flips the
 * relation — the dependency-free request is now the subtype, and it is the one
 * that disappears.
 */
type EmptyDepMapToNever<DepMap> = [keyof DepMap] extends [never]
  ? never
  : DepMap;

export type CraftPrimitiveGen<Ref, ExceptionRef = Ref> = Generator<
  | ServiceTrackedDepsRequest<EmptyDepMapToNever<HelperDependencyMap<Ref>>>
  | PrimitiveExceptionMarker<ExceptionRef>,
  Ref,
  unknown
>;

/**
 * The value a named craft primitive resolves to: the primitive reference itself.
 * The name remains available for host tagging and reactive template branding,
 * but it is no longer required as an object key at the call site.
 *
 * ```ts
 * const counter = yield* state('counter', 0);
 * const userQuery = yield* query('userQuery', { ... });
 * ```
 *
 */
export type NamedPrimitive<Name extends string, Ref> = Ref extends {
  type: string;
  kind: string;
}
  ? Ref
  : Ref extends { readonly [DEEP_YIELDABLE]: true }
    ? Ref
    : Ref extends YieldableReactiveValue<infer State, any, unknown>
      ? RenamedReactiveValueMembers<Ref> &
          YieldableReactiveValue<State, Name, ReaderYieldsOf<Ref>>
      : Ref extends Signal<any>
        ? Ref & YieldableValueName<Name>
        : Ref;

/**
 * What `yield* reader()` yields. A reader is also a signal, whose call signature
 * comes last, so the generator one is the first of the two.
 */
type ReaderYieldsOf<Ref> = Ref extends { (): infer Read; (): unknown }
  ? Read extends Generator<infer Yielded, unknown, unknown>
    ? Yielded
    : never
  : never;

/**
 * The members a {@link NamedPrimitive} keeps from a renamed reactive value:
 * all but the {@link YieldableReactiveValue} brand it replaces. Named, so a
 * declaration file refers to it instead of spelling out that brand's
 * `unique symbol` keys; a mapped type over `keyof Ref` rather than `Omit`, for
 * the reason given on `SignalExtraMembers` (reactive-read.ts).
 */
export type RenamedReactiveValueMembers<Ref> = {
  [Key in keyof Ref as Key extends keyof YieldableReactiveValue<unknown, any>
    ? never
    : Key]: Ref[Key];
};

/**
 * Request yielded by a NAMED primitive generator, beside its tracked
 * dependencies: it carries the primitive's `name` and `ref` so the enclosing
 * `craftService` exposes the ref under that name. At runtime it is the SAME
 * object as the tracked-deps request, so every driver that does not collect
 * exposures treats it as the usual no-op.
 *
 * The literal `Name` keeps two requests apart in an inferred `Yielded` union,
 * so none of them is subtype-reduced away (see `EmptyDepMapToNever`).
 */
export interface CraftExposeRequest<Name extends string, Ref> {
  readonly [CRAFT_EXPOSE_MARKER]: true;
  readonly name: Name;
  readonly ref: Ref;
}

/**
 * Member names the service shortcut keeps for itself: reading a member so named
 * through a service never reaches it.
 */
export type ShortcutReservedMemberName =
  | 'apply'
  | 'bind'
  | 'toString'
  | 'then'
  | '__proto__';

/** The names among `Reserved` that the yields expose, one yield at a time. */
type ReservedNamesIn<Yielded, Reserved extends string> =
  Yielded extends CraftExposeRequest<infer Name, unknown>
    ? Name extends Reserved
      ? Name
      : never
    : never;

/**
 * Refuses, where a primitive is declared, a member its readers could not reach.
 * A computed name of type `string` is accepted.
 *
 * A helper generic over the insertion or over a member name stays accepted, and
 * its callers are not checked. That holds only with this double test: as long as
 * the yields are unresolved, TypeScript drops the refusal branch of
 * `… extends never`. A single `[Names] extends [never] ? unknown : message`
 * refuses such helpers. The specs of `reserved-member-names` cover them.
 */
export type RefuseReservedMembers<Yielded, Reserved extends string> = (
  [ReservedNamesIn<Yielded, Reserved>] extends [never] ? true : never
) extends never
  ? `ERROR: rename the member '${ReservedNamesIn<Yielded, Reserved>}', its readers could not reach it`
  : unknown;

/**
 * {@link RefuseReservedMembers} carried by the primitive's `name`, for a
 * primitive with many overloads: TypeScript only reports the last one, which
 * stops at its first wrong argument. The refusal is wrapped in an object so that
 * the intersection with the name keeps the message.
 */
export type RefuseReservedMembersOnName<Yielded, Reserved extends string> = (
  [ReservedNamesIn<Yielded, Reserved>] extends [never] ? true : never
) extends never
  ? {
      readonly refused: `ERROR: rename the member '${ReservedNamesIn<Yielded, Reserved>}', its readers could not reach it`;
    }
  : unknown;

/**
 * Return type of the named craft primitives: a {@link CraftPrimitiveGen}
 * resolving to the primitive reference itself (see {@link NamedPrimitive}) that
 * also yields a {@link CraftExposeRequest} — inside a `craftService`, the
 * primitive is exposed under its name unless wrapped in {@link craftPrivate}.
 */
export type NamedCraftPrimitiveGen<
  Name extends string,
  Ref,
  ExceptionRef = Ref,
  Satisfied extends string = never,
> = Generator<
  // Like the exposure, retain the literal name on the dependency carrier.
  // Otherwise an inferred union can collapse a state listening to a source
  // into the source's smaller dependency map and lose the listener's services.
  | (ServiceTrackedDepsRequest<
      EmptyDepMapToNever<
        SatisfyDependencies<
          HelperDependencyMap<NamedPrimitive<Name, Ref>>,
          Satisfied
        >
      >
    > & { readonly __craftNamedPrimitiveDeps?: Name })
  | PrimitiveExceptionMarker<ExceptionRef>
  | CraftExposeRequest<Name, NamedPrimitive<Name, Ref>>,
  NamedPrimitive<Name, Ref>,
  unknown
>;

/**
 * A named primitive created when `yield*` drives it, so that providers can be
 * added before it exists:
 * `query('users', {...}).pipe(withProviders(() => [provideUserApi()]))`.
 * The services a provider satisfies leave the primitive's dependencies.
 * `state`, `query`, `mutation`, `asyncProcess` and `craftMethod` return it; the
 * other named primitives are created eagerly and have no `.pipe`.
 */
export type PipeableNamedCraftPrimitiveGen<
  Name extends string,
  Ref,
  ExceptionRef = Ref,
  Satisfied extends string = never,
> = NamedCraftPrimitiveGen<Name, Ref, ExceptionRef, Satisfied> & {
  pipe<const Providers extends readonly Provider[]>(
    operator: PrimitiveProvidersOperator<Providers>,
  ): PipeableNamedCraftPrimitiveGen<
    Name,
    ScopedPrimitiveRef<
      Ref,
      Providers,
      Satisfied | ProvidedServiceNames<Providers>
    >,
    ExceptionRef,
    Satisfied | ProvidedServiceNames<Providers>
  >;
};

/**
 * The primitive reference once a scope provides some of its services: the
 * dependencies it carries lose them too, so that an insertion exposing it to
 * its parent does not hand the parent a dependency the primitive satisfied.
 * A callable ref (a `craftMethod`) keeps its signature.
 */
type ScopedPrimitiveRef<Ref, Providers, Provided extends string> = [
  Provided | PrimitiveProviderYields<Providers>,
] extends [never]
  ? Ref
  : (Ref extends (this: infer This, ...args: infer Args) => infer Result
      ? (this: This, ...args: Args) => Result
      : unknown) &
      Pick<Ref, Exclude<keyof Ref, typeof SERVICE_HELPER_DEPENDENCIES>> &
      ServiceHelperDependencies<
        SatisfyDependencies<
          PrimitiveDependenciesWithProviders<Ref, Providers>,
          Provided
        >
      >;

/** A service provided locally may itself need services from the parent. */
type PrimitiveDependenciesWithProviders<Ref, Providers> = [
  PrimitiveProviderYields<Providers>,
] extends [never]
  ? HelperDependencyMap<Ref>
  : MergeServiceDependencyMaps<
      HelperDependencyMap<Ref>,
      CompleteServiceDependencyMapFromYielded<
        PrimitiveProviderYields<Providers>
      >
    >;

/** The dependencies of a primitive minus the services a scope provides. */
export type SatisfyDependencies<Deps, Satisfied extends string> = [
  Satisfied,
] extends [never]
  ? Deps
  : { [K in keyof Deps as K extends Satisfied ? never : K]: Deps[K] };

type PrimitiveProviderYields<Providers> =
  ProviderMetadata<Providers> extends infer Meta
    ? Meta extends { yielded: infer Yielded }
      ? Yielded
      : never
    : never;

/**
 * An operator that declares the providers of a primitive's own scope. Built by
 * `withProviders(() => [...])`; its list is read when the primitive is created.
 */
export type PrimitiveProvidersOperator<
  Providers extends readonly Provider[] = readonly Provider[],
> = ProvidersOperator<undefined, Providers>;

/** A generator's `Yielded` union without its exposure requests. */
export type WithoutExposeRequests<Yielded> =
  Exclude<Yielded, CraftExposeRequest<any, any>> extends infer Remaining
    ? Remaining extends { readonly exposure?: unknown }
      ? Omit<Remaining, 'exposure'> & { readonly exposure?: never }
      : Remaining
    : never;

/**
 * Keeps the primitives created by `generator` internal to the enclosing
 * `craftService`: they are still created and tracked, only not exposed.
 *
 * ```ts
 * const draft = yield* craftPrivate(state('draft', ''));
 * ```
 *
 * Works on any generator — a single primitive, or a `craftGen` helper creating
 * several of them. The generator is relayed as is (values sent back through
 * `next(...)` included); only the exposure part of each request is removed.
 */
export function craftPrivate<Yielded, Result>(
  generator: Generator<Yielded, Result, any>,
): Generator<WithoutExposeRequests<Yielded>, Result, unknown> {
  return (function* () {
    let current = generator.next();
    while (!current.done) {
      const sent: unknown = yield stripExposeRequest(
        current.value,
      ) as WithoutExposeRequests<Yielded>;
      current = generator.next(sent);
    }
    return current.value;
  })();
}

export function stripExposeRequest(value: unknown): unknown {
  if (!isCraftExposeRequest(value)) {
    if (typeof value === 'object' && value !== null && 'exposure' in value) {
      const { exposure: _exposure, ...dependencyRequest } = value as Record<
        string,
        unknown
      >;
      return dependencyRequest;
    }
    return value;
  }
  // Object rest copies own enumerable symbol keys too, so the tracked-deps
  // marker (and anything else the request carries) survives.
  const {
    [CRAFT_EXPOSE_MARKER]: _marker,
    name: _name,
    ref: _ref,
    ...rest
  } = value as CraftExposeRequest<string, unknown> &
    Record<PropertyKey, unknown>;
  return rest;
}

/** `true` for a request carrying a primitive exposure (see {@link CraftExposeRequest}). */
export function isCraftExposeRequest(
  value: unknown,
): value is CraftExposeRequest<string, unknown> {
  return (
    typeof value === 'object' && value !== null && CRAFT_EXPOSE_MARKER in value
  );
}

/**
 * Surfaces a primitive ref as a {@link NamedCraftPrimitiveGen} while retaining
 * its declared `name` for runtime tagging and service exposure. Counterpart of
 * {@link createPrimitiveGen} for the named primitives (`state`, `query`,
 * `mutation`, `asyncProcess`, `queryParams`, `craftComputed`, `craftMethod`,
 * `craftEffect`, …).
 */
export function createNamedPrimitiveGen<Name extends string, Ref>(
  name: Name,
  ref: Ref,
  options?: {
    /**
     * `false` for a ref whose members are named elsewhere and must not be read
     * at creation — reading the members of a reactive value evaluates it
     * (`state`, `craftComputed`, `craftMethod`, `craftEffect`).
     */
    markMembers?: boolean;
  },
): NamedCraftPrimitiveGen<Name, Ref> {
  const namedRef = nameRef(name, ref, options);
  const gen = (function* () {
    yield exposeRequest(name, namedRef);
    return namedRef;
  })();

  return Object.assign(gen, {
    [CRAFT_PRIMITIVE_GEN_MARKER]: true,
  }) as unknown as NamedCraftPrimitiveGen<Name, Ref>;
}

function nameRef<Ref>(
  name: string,
  ref: Ref,
  options: Parameters<typeof createNamedPrimitiveGen>[2],
): Ref {
  // Creating a primitive never subscribes whoever creates it: a component
  // factory runs inside its render effect, and reading a member of a reactive
  // ref reads its value. A subscription there runs the factory again, which
  // creates the primitive again — its state lost, its loader restarted.
  if (options?.markMembers !== false) {
    untracked(() => markNamedReactiveProperties(ref));
  }
  return isSignal(ref) ? markYieldableValue(ref, name) : ref;
}

/**
 * One object, two roles: the tracked-deps no-op every driver knows, and the
 * exposure a `craftService` collects.
 */
function exposeRequest(name: string, ref: unknown): never {
  return {
    [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true,
    [CRAFT_EXPOSE_MARKER]: true,
    providedIn: 'global',
    resolve: resolveNothing,
    name,
    ref,
  } as never;
}

const resolveNothing = () => undefined;

/**
 * A named primitive whose ref is created when `yield*` drives it, not when it
 * is called: what `.pipe(withProviders(...))` adds is in the scope before the
 * ref exists. `build` receives the providers the pipe declared.
 */
export function createLazyNamedPrimitiveGen<Name extends string, Ref>(
  name: Name,
  build: (providers: readonly Provider[]) => Ref,
  options?: Parameters<typeof createNamedPrimitiveGen>[2],
  declared: readonly (() => readonly Provider[])[] = [],
  ...owner: [declarationInjector?: CraftInjector | undefined]
): PipeableNamedCraftPrimitiveGen<Name, Ref> {
  // Only an omitted owner captures the ambient injector. Recursing from pipe
  // forwards the original owner, including an explicit absence.
  const declarationInjector = owner.length ? owner[0] : ambientInjector();
  const gen = (function* () {
    // The primitive belongs to the injector it was declared in, as when it was
    // created at the call; one declared with none takes the ambient one of
    // whoever drives it. The provider lists are read in that same context, so a
    // list may `inject(...)` what the declaration could.
    // Untracked for the same reason as in `createNamedPrimitiveGen`: a query
    // reads its own status while it is built.
    const create = (): Ref =>
      untracked(() => build(declared.flatMap((list) => list())));
    const ref = declarationInjector
      ? runInCraftContext(declarationInjector, create)
      : create();
    const namedRef = nameRef(name, ref, options);
    yield exposeRequest(name, namedRef);
    return namedRef;
  })();

  return Object.assign(gen, {
    [CRAFT_PRIMITIVE_GEN_MARKER]: true,
    pipe: (operator: PrimitiveProvidersOperator) => {
      const readProviders = operator?.[PROVIDERS_CALLBACK];
      if (typeof readProviders !== 'function') {
        throw new Error(
          'A primitive can only be piped through withProviders(...).',
        );
      }
      return createLazyNamedPrimitiveGen(
        name,
        build,
        options,
        [...declared, () => readProviders(undefined)],
        declarationInjector,
      );
    },
  }) as PipeableNamedCraftPrimitiveGen<Name, Ref>;
}

/** The injector a primitive is declared in, when there is one. */
function ambientInjector(): CraftInjector | undefined {
  try {
    return inject(CraftInjector);
  } catch {
    return undefined;
  }
}

/**
 * Carried by a yield shortcut (`View.save`, `Store.counter.increment`): the
 * generator that resolves its service and returns the member it designates,
 * neither read nor called. It is what {@link craftExpose} exposes when given
 * a shortcut.
 */
export const SHORTCUT_MEMBER = Symbol('craft-shortcut-member');

/** The type-level side of {@link SHORTCUT_MEMBER}. */
export interface ShortcutMemberCarrier<Request, Member> {
  readonly [SHORTCUT_MEMBER]: () => Generator<Request, Member, unknown>;
}

/** The type-only key of {@link ShortcutSignatureCarrier}. */
export declare const SHORTCUT_SIGNATURE: unique symbol;

/**
 * The call of a generic member, as its shortcut must type it.
 *
 * A shortcut rewrites the result of the member it calls, and `infer` erases the
 * type parameters of a call on the way: only the member can restate them. It
 * extends this interface with a generic `call` whose generator yields
 * `this['Request']`; the shortcut then fills `Request` with its own service.
 */
export interface ShortcutSignature {
  readonly Request: unknown;
  readonly call: unknown;
}

/** Type-only: a generic member that states its {@link ShortcutSignature}. */
export interface ShortcutSignatureCarrier<Signature extends ShortcutSignature> {
  readonly [SHORTCUT_SIGNATURE]?: Signature;
}

/** Whether a member states its signature; an `any` member states nothing. */
export type HasShortcutSignature<Member> = 0 extends 1 & Member
  ? false
  : typeof SHORTCUT_SIGNATURE extends keyof Member
    ? true
    : false;

/** The call a member states, yielding the request of the shortcut's service. */
export type SignedShortcutCall<Member, Request> =
  Member extends ShortcutSignatureCarrier<infer Signature>
    ? (Signature & { readonly Request: Request })['call']
    : never;

function shortcutMemberOf(
  value: unknown,
): (() => Generator<unknown, unknown, unknown>) | undefined {
  if (typeof value !== 'function') return undefined;
  // A shortcut is a Proxy answering `get`, not `has`.
  const resolve = Reflect.get(value, SHORTCUT_MEMBER) as unknown;
  return typeof resolve === 'function'
    ? (resolve as () => Generator<unknown, unknown, unknown>)
    : undefined;
}

/**
 * Exposes any value on the enclosing `craftService` under `name` — for what is
 * not a named primitive: a function, a constant, a member of an injected
 * service, a primitive's insertion method.
 *
 * ```ts
 * const api = yield* UsersApi();
 * yield* craftExpose('getUsers', getUsers);
 * yield* craftExpose('setLocale', language.setLocale);
 * ```
 *
 * Given a service shortcut, without the call, it exposes the member the
 * shortcut designates: that is how a service exposes another service's
 * method, since calling the shortcut (`yield* View.save()`) runs it.
 *
 * ```ts
 * yield* craftExpose('save', View.save);
 * yield* craftExpose('increment', Store.counter.increment);
 * ```
 *
 * The value is exposed as is (no signal branding, no wrapping) and resolved
 * back, so `const x = yield* craftExpose('x', value)` keeps using it. Like any
 * named primitive, `craftPrivate(craftExpose(...))` hides it again.
 */
export function craftExpose<const Name extends string, Request, Member>(
  name: Name,
  shortcut: ShortcutMemberCarrier<Request, Member>,
): Generator<Request | CraftExposeRequest<Name, Member>, Member, unknown>;
export function craftExpose<const Name extends string, Value>(
  name: Name,
  value: Value,
): Generator<CraftExposeRequest<Name, Value>, Value, unknown>;
export function craftExpose(
  name: string,
  value: unknown,
): Generator<unknown, unknown, unknown> {
  const gen = (function* () {
    const member = shortcutMemberOf(value);
    const ref = member ? yield* member() : value;
    yield {
      [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true,
      [CRAFT_EXPOSE_MARKER]: true,
      providedIn: 'global',
      resolve: () => undefined,
      name,
      ref,
    } as never;
    return ref;
  })();

  return Object.assign(gen, {
    [CRAFT_PRIMITIVE_GEN_MARKER]: true,
  });
}

const CRAFT_PRIMITIVE_GEN_MARKER = Symbol('craft-primitive-gen-marker');

/**
 * Wraps an already-created primitive ref into a {@link CraftPrimitiveGen}. The
 * ref is created eagerly by the primitive (injector captures included); the
 * generator only surfaces the dependency map to the enclosing host and hands
 * the ref back.
 */
export function createPrimitiveGen<Ref>(ref: Ref): CraftPrimitiveGen<Ref> {
  const gen = (function* () {
    yield {
      [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true,
      providedIn: 'global',
      resolve: () => undefined,
    } as ServiceTrackedDepsRequest<HelperDependencyMap<Ref>>;
    return ref;
  })();

  return Object.assign(gen, {
    [CRAFT_PRIMITIVE_GEN_MARKER]: true,
  }) as CraftPrimitiveGen<Ref>;
}

/**
 * `true` for a generator produced by a craft primitive (`state(...)`,
 * `query(...)`, …) that has not been consumed through `yield*` / `craftUse`.
 */
export function isCraftPrimitiveGen(
  value: unknown,
): value is CraftPrimitiveGen<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    CRAFT_PRIMITIVE_GEN_MARKER in value
  );
}

type ExposeRequestsOf<Yielded> = Extract<
  Yielded,
  CraftExposeRequest<string, any>
>;

// A request whose name widened to `string` (a primitive named from a
// non-literal) cannot become a key: it would turn the whole API into an index
// signature. It stays exposed at runtime, just untyped.
type LiteralExposeName<Request> =
  Request extends CraftExposeRequest<infer Name, any>
    ? string extends Name
      ? never
      : Name
    : never;

/**
 * The public API of a `craftService`: every named primitive its factory
 * yields, keyed by name (see {@link CraftExposeRequest}). Primitives wrapped in
 * {@link craftPrivate}, and injected services, are not part of it.
 */
export type ExposedFromYielded<Yielded> = 0 extends 1 & Yielded
  ? UntypedExposure
  : unknown extends Yielded
    ? UntypedExposure
    : {
        [Name in LiteralExposeName<ExposeRequestsOf<Yielded>>]: Extract<
          ExposeRequestsOf<Yielded>,
          { readonly name: Name }
        >['ref'];
      };

type UnionToIntersection<Union> = (
  Union extends unknown ? (value: Union) => void : never
) extends (value: infer Intersection) => void
  ? Intersection
  : never;

type InsertionMarkersOf<Yielded> = [
  Extract<Yielded, CraftInsertionMarkerRequest<object>>,
] extends [never]
  ? {}
  : UnionToIntersection<
      Extract<
        Yielded,
        CraftInsertionMarkerRequest<object>
      > extends infer Request
        ? Request extends CraftInsertionMarkerRequest<infer Marker>
          ? Marker
          : never
        : never
    >;

/**
 * What an insertion exposes: every named primitive its generator yields
 * (`craftMethod`, `craftComputed`, `state`, `source$`, `craftExpose`, …), keyed
 * by name, like a `craftService` API — plus the markers a library insertion
 * yields (see {@link CraftInsertionMarkerRequest}). Primitives wrapped in
 * {@link craftPrivate}, listeners (`on$`) and injected services are not part of
 * it.
 *
 * A name yielded several times (e.g. by several members of a pipe, the
 * rightmost winning at runtime) is typed as the union of its refs: a yield type
 * does not prove the yield runs (`if (override) yield* craftExpose(...)`), so
 * the type cannot narrow to the last one.
 */
export type InsertionOutputs<Yielded> = [Yielded] extends [never]
  ? {}
  : 0 extends 1 & Yielded
    ? any
    : ExposedFromYielded<Yielded> & InsertionMarkersOf<Yielded>;

/**
 * What a service API becomes when one of its `yield*` is typed
 * `Generator<unknown | any, …>`: that yield absorbs the whole `Yielded`
 * union, exposure requests included. The key names the cause, so reading a
 * member reports it instead of a bare `{}`.
 */
export type UntypedExposure = {
  readonly 'craft-ts: a yield* in this craftService is typed Generator<unknown | any, ...>, so its exposed API cannot be read': never;
};
