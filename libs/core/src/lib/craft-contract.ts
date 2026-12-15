/**
 * The contract readers: one way to ask anything Craft builds what it gives,
 * how it can fail, what it needs and what it waits for.
 *
 * Craft carries these facts on different things — the `Yielded` of a
 * generator, the phantom contract of a component, the brand of a settled
 * reader, the metadata of a route. Each carrier has its own reader
 * (`ExtractCraftGenExceptions`, `ComponentDepsOf`, `CraftSettledSourcesOf`,
 * `RouteExceptionUnion`, …). The readers below pick the right one from the
 * kind of thing they are given, and answer with the same four fields whatever
 * that kind is.
 *
 * "Contract" and not "channels": in the core, channels already name the style
 * facts a render tree carries to its ancestors (`./render/channels`).
 *
 * They are projections: they add no carrier and change nothing a host computes.
 */

import type {
  AnyCraftException,
  CraftException,
  ExtractCraftException,
  StripCraftException,
} from './craft-exception';
import type { ExtractCraftGenExceptions } from './craft-gen';
import type {
  HelperDependencyMap,
  ShortcutMemberCarrier,
} from './craft-primitive-gen';
import type { RouteExceptionUnion } from './craft-route-exceptions';
import type {
  CompleteServiceDependencyMapFromYielded,
  ExtractServiceHelperDependencyMap,
  GetServiceOutput,
  SERVICE_RUNTIME_META,
} from './craft-service';
import type {
  CraftSettledBrand,
  CraftSettledExceptionsOf,
  CraftSettledSourcesOf,
  ExtractCraftPendingSources,
} from './craft-settled';
import type { ReactiveValueCarrier } from './reactive-read';
import type {
  ComponentDepsOf,
  ComponentExceptionsOf,
  CRAFT_COMPONENT_DEPS,
  MissingProvidersFromDepsMap,
} from './branded-component/branded-component';
import type { CraftStream } from './stream-kernel/craft-stream-carrier';

type IsAny<Value> = 0 extends 1 & Value ? true : false;

/**
 * What one thing tells whoever uses it.
 *
 * - `success` — what it gives once nothing stands in the way;
 * - `exceptions` — the `craftException`s it can fail with, until a `catchTag`,
 *   a `catchNode` or a route's `handleExceptions` takes them;
 * - `requirements` — the names of the services someone still has to provide;
 * - `pendingSources` — the names of the async sources it waits for, each of
 *   which an `asyncStateNode` has to answer where it is rendered.
 */
type CraftContract<
  Success = unknown,
  Exceptions = unknown,
  Requirements = unknown,
  PendingSources = unknown,
> = {
  readonly success: Success;
  readonly exceptions: Exceptions;
  readonly requirements: Requirements;
  readonly pendingSources: PendingSources;
};

/** What the readers answer for a value whose type says nothing (`any`). */
type UnreadableContract = CraftContract<unknown, unknown, unknown, unknown>;

/** What the readers answer for a value that carries nothing of the four. */
type PlainContract<Success> = CraftContract<Success, never, never, never>;

// ---------------------------------------------------------------------------
// Requirements
// ---------------------------------------------------------------------------

/**
 * The names a dependency map leaves to provide: its `toProvide` services and,
 * through each of them, the ones they depend on in turn.
 */
type RequirementNames<DependencyMap> = DependencyMap extends object
  ? Extract<keyof MissingProvidersFromDepsMap<DependencyMap>, string>
  : never;

// ---------------------------------------------------------------------------
// Programs — anything consumed with `yield*`
// ---------------------------------------------------------------------------

/**
 * What a generator carries: its return value, with the exceptions it
 * still returns set aside, and what its `Yielded` advertises.
 */
type GeneratorContract<Yielded, Return> = CraftContract<
  StripCraftException<Return>,
  | Extract<ExtractCraftGenExceptions<Yielded>, AnyCraftException>
  | ExtractCraftException<Return>,
  RequirementNames<CompleteServiceDependencyMapFromYielded<Yielded>>,
  ExtractCraftPendingSources<Yielded>
>;

// ---------------------------------------------------------------------------
// Streams
// ---------------------------------------------------------------------------

/**
 * A stream fails through its exception notification, which its `Yielded`
 * advertises. What it emits is a value like any other, a `craftException`
 * included: `of(craftException(...))` emits one, `fail(...)` fails with one.
 */
type StreamContract<Yielded, Item> = CraftContract<
  Item,
  Extract<ExtractCraftGenExceptions<Yielded>, AnyCraftException>,
  RequirementNames<CompleteServiceDependencyMapFromYielded<Yielded>>,
  ExtractCraftPendingSources<Yielded>
>;

// ---------------------------------------------------------------------------
// Reactive values — state, craftComputed, a settled read
// ---------------------------------------------------------------------------

/**
 * A reactive value is read with `yield* value()`, but it is also a plain
 * signal: two call signatures, of which a conditional type only sees the last.
 * What it reads is taken from its carrier instead, and what it waits for or
 * fails with from the brand a settled read leaves on it — on `settledValue`
 * itself, or on a `craftComputed` that consumed one with `settled(...)`.
 */
type ReactiveValueContract<Value, Read> = CraftContract<
  Read,
  Extract<CraftSettledExceptionsOf<Value>, AnyCraftException>,
  RequirementNames<HelperDependencyMap<Value>>,
  CraftSettledSourcesOf<Value>
>;

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

/**
 * A service gives its API. It cannot fail and waits for nothing: what its
 * resources hold stays on them. It needs itself provided when it is
 * `toProvide`, and whatever the services it yields need in turn.
 */
type ServiceContract<Service> = CraftContract<
  GetServiceOutput<Service>,
  never,
  RequirementNames<ExtractServiceHelperDependencyMap<Service>>,
  never
>;

// ---------------------------------------------------------------------------
// Service shortcuts — `Profile.welcome`, `Store.counter.increment`
// ---------------------------------------------------------------------------

/**
 * A shortcut stands for a member of a service nobody resolved yet: it is what
 * the member is, plus the service to provide. Its own call signature resolves
 * the service first, so the member is read from what the shortcut designates
 * and the service from the request it yields to get there.
 */
type ShortcutContract<Request, Member> = CraftContract<
  ReadContract<Member>['success'],
  ReadContract<Member>['exceptions'],
  | ReadContract<Member>['requirements']
  | RequirementNames<CompleteServiceDependencyMapFromYielded<Request>>,
  ReadContract<Member>['pendingSources']
>;

// ---------------------------------------------------------------------------
// Components and route fragments
// ---------------------------------------------------------------------------

type ComponentExceptionOf<Code> = Code extends string
  ? CraftException<{ _tag: Code; scope: undefined }>
  : never;

/**
 * A component keeps its contract on a phantom property: the providers its tree
 * is still missing, and the exception codes none of its `catchTag` operators
 * took. Its async sources never leave it — `craftComponent` refuses a template
 * that renders one no `asyncStateNode` answers.
 */
type ComponentContract<Component> = CraftContract<
  Component extends (...args: never[]) => infer Node ? Node : never,
  ComponentExceptionOf<ComponentExceptionsOf<Component>>,
  ComponentDepsOf<Component> extends { readonly missingProvider: infer Missing }
    ? Extract<keyof Missing, string>
    : never,
  never
>;

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

declare const CRAFT_ROUTE_VIEW: unique symbol;

/** The routes a route mounts with `loadChildren`. */
type ChildRouteDefinitions<Route> = Route extends {
  loadChildren: (...args: never[]) => infer Output;
}
  ? Awaited<Output> extends {
      readonly _routes: infer Routes extends readonly unknown[];
    }
    ? Routes
    : never
  : never;

/**
 * The definition a full path leads to, through the `loadChildren` of each
 * route on the way: `'team/:teamId/users'` is the `'users'` route of the
 * collection `'team/:teamId'` mounts. A child with an empty path shares the
 * path of its parent, and both answer.
 */
type RouteDefinitionAt<
  Routes,
  Path extends string,
> = Routes extends readonly unknown[]
  ? RouteDefinitionIn<Routes[number], Path>
  : never;

type RouteDefinitionIn<Route, Path extends string> = Route extends {
  readonly path: infer Own extends string;
}
  ? Path extends Own
    ? Route | RouteDefinitionAt<ChildRouteDefinitions<Route>, ''>
    : Own extends ''
      ? RouteDefinitionAt<ChildRouteDefinitions<Route>, Path>
      : Path extends `${Own}/${infer Rest}`
        ? RouteDefinitionAt<ChildRouteDefinitions<Route>, Rest>
        : never
  : never;

/**
 * One route of a `craftRoutes` collection, picked by its path, for the contract
 * readers:
 *
 * ```ts
 * type UserRoute = CraftRouteOf<typeof demoRoutes, 'user/:userId'>;
 * type Codes = ExceptionCodesOf<UserRoute>; // what handleExceptions has to cover
 * type Missing = RequirementsOf<UserRoute>; // what its parents still have to provide
 * ```
 *
 * The path is the full one, as `META_DATA` lists it: a route mounted by a
 * `loadChildren` is reached through its parent (`'team/:teamId/users'`). A
 * route gives a page, not a value: its `success` is `never`.
 */
export type CraftRouteOf<RoutesApp, Path extends string> = {
  readonly [CRAFT_ROUTE_VIEW]: {
    readonly definition: RoutesApp extends { readonly _routes: infer Routes }
      ? RouteDefinitionAt<Routes, Path>
      : never;
    readonly metaData: RoutesApp extends {
      readonly META_DATA: infer MetaData extends readonly unknown[];
    }
      ? Extract<MetaData[number], { readonly path: Path }>
      : never;
  };
};

/**
 * What a route still needs, from its `META_DATA` entry: the providers its
 * component is missing, and the services its guards, resolver, exception
 * handlers, query params and providers yield. Both are already cleared of what
 * the route and its parents provide; the second also holds what the component
 * yields itself, which the component may provide.
 */
type RouteRequirementNames<MetaData> = MetaData extends unknown
  ?
      | (MetaData extends { readonly missingProvider: infer Missing }
          ? Extract<keyof Missing, string>
          : never)
      | (MetaData extends { readonly deps: infer Deps extends object }
          ? Exclude<
              RequirementNames<Deps>,
              MetaData extends { readonly provided: infer Provided }
                ? keyof Provided
                : never
            >
          : never)
  : never;

type RouteContract<Definition, MetaData> = CraftContract<
  never,
  Extract<RouteExceptionUnion<Definition>, AnyCraftException>,
  RouteRequirementNames<MetaData>,
  never
>;

// ---------------------------------------------------------------------------
// Resources — query, mutation, asyncProcess
// ---------------------------------------------------------------------------

type ResourceSettledContract<Ref> = Ref extends {
  readonly settledValue: infer SettledValue;
}
  ? ReadContract<SettledValue>
  : PlainContract<never>;

/**
 * A resource holds its exceptions instead of failing with them, and waits for
 * its loader. Reading its `settledValue` is what puts both back in the flow, so
 * its contract is the one of that read; its requirements are the services
 * its `params`, `method` and `loader` yield.
 *
 * A resource by identifier keeps one such read per identifier: `Selected` is
 * what its `selectOrCreate(id)` hands back, and every identifier has the same
 * contract.
 */
type ResourceContract<Ref, Selected = Ref> = CraftContract<
  ResourceSettledContract<Selected>['success'],
  ResourceSettledContract<Selected>['exceptions'],
  RequirementNames<HelperDependencyMap<Ref>>,
  ResourceSettledContract<Selected>['pendingSources']
>;

// ---------------------------------------------------------------------------
// The dispatch
// ---------------------------------------------------------------------------

type CallableContract<Value> = Value extends (
  ...args: never[]
) => Generator<infer Yielded, infer Return, unknown>
  ? GeneratorContract<Yielded, Return>
  : Value extends (...args: never[]) => infer Result
    ? PlainContract<Result>
    : PlainContract<never>;

/**
 * The contract of `Value`, with its exceptions in full. {@link ContractOf} is
 * the public summary of it.
 *
 * What `Value` can be:
 *
 * | Kind | Example | Read from |
 * | --- | --- | --- |
 * | program | a `craftGen` factory or invocation, a `function*` | the generator's `Yielded` and return |
 * | reactive value | a `state`, a `craftComputed`, `users.settledValue` | what it reads, and the brand of a settled read |
 * | service | a `craftService` accessor (`typeof Session`) | its API and its dependency tree |
 * | resource | the ref of a `query`, `mutation` or `asyncProcess` | its `settledValue` read and its dependency map |
 * | resource by identifier | the same, declared with an `identifier` | the read of `selectOrCreate(id)` and its dependency map |
 * | service shortcut | `Profile.welcome` | the member it designates, and the service it resolves |
 * | stream | a `CraftStream` | its value and its `Yielded` |
 * | component | a `craftComponent`, a `loadCraftComponent` fragment | its phantom contract |
 * | route | `CraftRouteOf<typeof routes, path>` | its definition (component, guards, resolver, path params) and its `META_DATA` entry |
 */
type ReadContract<Value> =
  IsAny<Value> extends true
    ? UnreadableContract
    : [Value] extends [never]
      ? PlainContract<never>
      : Value extends {
            readonly [CRAFT_ROUTE_VIEW]: {
              readonly definition: infer Definition;
              readonly metaData: infer MetaData;
            };
          }
        ? RouteContract<Definition, MetaData>
        : Value extends object
          ? Value extends ShortcutMemberCarrier<infer Request, infer Member>
            ? ShortcutContract<Request, Member>
            : typeof CRAFT_COMPONENT_DEPS extends keyof Value
              ? ComponentContract<Value>
              : Value extends CraftStream<infer Item, infer Yielded>
                ? StreamContract<Yielded, Item>
                : Value extends Generator<infer Yielded, infer Return, unknown>
                  ? GeneratorContract<Yielded, Return>
                  : typeof SERVICE_RUNTIME_META extends keyof Value
                    ? ServiceContract<Value>
                    : Value extends ReactiveValueCarrier<infer Read>
                      ? ReactiveValueContract<Value, Read>
                      : Value extends CraftSettledBrand<string, unknown> &
                            (() => infer Read)
                        ? ReactiveValueContract<Value, Read>
                        : Value extends (...args: never[]) => unknown
                          ? CallableContract<Value>
                          : Value extends { readonly settledValue: unknown }
                            ? ResourceContract<Value>
                            : Value extends {
                                  readonly selectOrCreate: (
                                    id: never,
                                  ) => infer Selected;
                                }
                              ? ResourceContract<Value, Selected>
                              : PlainContract<Value>
          : PlainContract<Value>;

// ---------------------------------------------------------------------------
// The readers
// ---------------------------------------------------------------------------

/** What `Value` gives: see {@link CraftContract}. */
export type SuccessOf<Value> = ReadContract<Value>['success'];

/**
 * The `craftException`s `Value` can fail with, payload included.
 *
 * ```ts
 * const loadUser = craftGen(function* (id: string) {
 *   if (!id) return craftException({ _tag: 'NOT_FOUND' }, { id });
 *   return { id };
 * });
 * type Failures = ExceptionsOf<typeof loadUser>; // the NOT_FOUND exception
 * ```
 */
export type ExceptionsOf<Value> = ReadContract<Value>['exceptions'];

/** The `_tag`s of {@link ExceptionsOf}: what a `catchTag` names. */
export type ExceptionCodesOf<Value> =
  ExceptionsOf<Value> extends infer Exceptions
    ? unknown extends Exceptions
      ? unknown
      : Exceptions extends { readonly _tag: infer Code extends string }
        ? Code
        : never
    : never;

/**
 * The names of the services someone still has to provide for `Value` to run:
 * its `toProvide` services and the ones they depend on.
 */
export type RequirementsOf<Value> = ReadContract<Value>['requirements'];

/**
 * The names of the async sources `Value` waits for. A template that renders
 * it needs an `asyncStateNode` answering each of them.
 */
export type PendingSourcesOf<Value> = ReadContract<Value>['pendingSources'];

/**
 * The whole contract of `Value` in one type, exceptions by code — the one to
 * hover:
 *
 * ```ts
 * type LoadUser = ContractOf<typeof loadUser>;
 * // { success: User; exceptions: 'NOT_FOUND'; requirements: 'Session'; pendingSources: never }
 * ```
 */
export type ContractOf<Value> = {
  readonly success: SuccessOf<Value>;
  readonly exceptions: ExceptionCodesOf<Value>;
  readonly requirements: RequirementsOf<Value>;
  readonly pendingSources: PendingSourcesOf<Value>;
};
