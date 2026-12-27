import type { Simplify, UnionToTuple } from './craft-service.shared';
import type {
  MissingProvidersFromDepsMap,
  UnknownComponentContractKey,
} from './branded-component/branded-component';
import type { NamedBrandedServiceProvider } from './craft-service';
import type {
  AppConfigProvidedDependencyValuesKey,
  AppConfigProvidedServiceNamesKey,
} from './craft-app-config';
import type {
  IsAnyContract,
  NamesMatchingProvidedValues,
} from './provided-value-discharge';

/**
 * `RouteCheckedDI` is a per-route DI validation primitive meant to be used as
 * an alternative to `AppCheckedDI` when route volume makes the global check
 * brittle (TS2589).
 *
 * Where `AppCheckedDI` iterates over every route to build a global proof, this
 * type performs a **local** check: given a component dependency contract and
 * the set of provider names (and optionally provided value types) reachable
 * from this route's ancestors, it returns either `true` or the list of error
 * messages. Craft components expose that contract through
 * `ComponentDepsOf<typeof MyComponent>`.
 *
 * Recommended placement: the check lives
 * **in the route file** — i.e. alongside the `craftRoutes(...)` call that
 * wires the component to a path — rather than in the component file. This
 * keeps components pure and groups all DI validation for a feature in one
 * place.
 *
 * Typical use (chained at generation time):
 *
 *   // app.config.ts
 *   export const appConfig = craftAppConfig().pipe(withProviders(() => [...]));
 *   export type AppProvidedNames = AppProvidedServiceNamesOf<typeof appConfig>;
 *   export type AppProvidedValues = AppProvidedDependencyValuesOf<typeof appConfig>;
 *
 *   // feature-x.routes.ts
 *   import { loadCraftComponent } from '@craft-ts/component';
 *   import type { AppProvidedNames, AppProvidedValues } from '../../../app.config';
 *
 *   export const { featureXRoutes } = craftRoutes('featureX', [
 *     { path: 'item-0', providers: [provideFeatureXRouteService()],
 *       ...loadCraftComponent(() => import('./feature-x-component')) },
 *   ]);
 *
 *   export type FeatureXRouteProvidedNames = AppProvidedNames | 'FeatureXRouteService';
 *   export type FeatureXRouteProvidedValues = AppProvidedValues;
 *
 *   // Component dependencies are derived from the imported component.
 *   type FeatureXCompYComponentProvidedNames = FeatureXRouteProvidedNames;
 *   type _Check = RouteCheckedDI<
 *     ComponentDepsOf<(typeof import('./feature-x-component'))['default']>,
 *     FeatureXCompYComponentProvidedNames,
 *     FeatureXRouteProvidedValues,
 *     'FeatureXCompYComponent'
 *   >;
 *   type _CanRun = CanRun<_Check>;
 *
 * Trade-offs vs `AppCheckedDI`:
 *  - Pro: O(1) per route, no recursion over routes — scales indefinitely.
 *  - Pro: Errors surface in the route file, not in `main.ts`.
 *  - Con: Each ancestor (app, parent route) must explicitly re-export its
 *    cumulative provider names. The generator handles this; hand-written
 *    routes must thread the types manually.
 *  - Note: Component dependency contracts are inferred from the component itself.
 */

// -----------------------------------------------------------------------------
// Private helpers — duplicated from app-checked-di.ts on purpose to keep that
// file untouched (zero risk of regression for the central mode).
// -----------------------------------------------------------------------------

type DepsMap<Input> = Input extends { deps: infer Deps extends object }
  ? Deps
  : {};

type ProvidedMap<Input> = Input extends {
  provided: infer Provided extends object;
}
  ? Provided
  : {};

type PublicPropertiesMap<Input> = Input extends {
  publicProperties: infer PublicProperties extends object;
}
  ? PublicProperties
  : {};

type MissingProviderMap<Input> = Input extends {
  missingProvider: infer MissingProvider extends object;
}
  ? MissingProvider
  : Simplify<
      Omit<
        MissingProvidersFromDepsMap<DepsMap<Input>>,
        keyof ProvidedMap<Input>
      >
    >;

type InputErrorMessage<
  Name extends string,
  Context extends string,
> = `Input "${Name}" is not provided in ${Context}`;

type IdentifierCharacter =
  | Letter
  | Uppercase<Letter>
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '_'
  | '$';

type Letter =
  | 'a'
  | 'b'
  | 'c'
  | 'd'
  | 'e'
  | 'f'
  | 'g'
  | 'h'
  | 'i'
  | 'j'
  | 'k'
  | 'l'
  | 'm'
  | 'n'
  | 'o'
  | 'p'
  | 'q'
  | 'r'
  | 's'
  | 't'
  | 'u'
  | 'v'
  | 'w'
  | 'x'
  | 'y'
  | 'z';

/** Whether `provide<Name>` can be written as an identifier. ASCII only. */
type IsIdentifierPart<Text extends string> =
  Text extends `${infer Head}${infer Tail}`
    ? Head extends IdentifierCharacter
      ? IsIdentifierPart<Tail>
      : false
    : true;

/**
 * The correction, only where `withProviders(() => [provideX()])` is one: a
 * `toProvide` service whose provider takes no argument and does not run at
 * app start. Anywhere else the message says nothing rather than something
 * wrong.
 */
type ProviderFix<Name extends string, Dependency> = [Dependency] extends [
  { providedIn: 'toProvide' },
]
  ? [Dependency] extends [{ providerNeedsArgument: true } | { appStart: true }]
    ? ''
    : IsIdentifierPart<Name> extends true
      ? `. Fix: withProviders(() => [provide${Capitalize<Name>}()])`
      : ''
  : '';

type InjectedErrorMessage<
  Name extends string,
  Context extends string,
  Dependency,
> = `Missing provider for the ${Name} service in ${Context}${ProviderFix<Name, Dependency>}`;

type InputErrorMessagesFromNames<
  Names extends readonly unknown[],
  Context extends string,
> = Names extends readonly [infer Head extends string, ...infer Tail]
  ? [
      InputErrorMessage<Head, Context>,
      ...InputErrorMessagesFromNames<Tail, Context>,
    ]
  : [];

type InjectedErrorMessagesFromNames<
  Names extends readonly unknown[],
  Context extends string,
  Missing,
> = Names extends readonly [infer Head extends string, ...infer Tail]
  ? [
      InjectedErrorMessage<Head, Context, Missing[Head & keyof Missing]>,
      ...InjectedErrorMessagesFromNames<Tail, Context, Missing>,
    ]
  : [];

/**
 * Fail closed when provider-name extraction widens to `string`.
 *
 * `RouteCheckedDI` removes missing providers by their names. If the available
 * names become `string`, that removal hides every missing provider and turns a
 * broken DI graph into `true`. This guard keeps that type-level failure
 * visible until the provider extraction is corrected.
 */
type WidenedProviderNamesError<AvailableProviderNames extends string> =
  string extends AvailableProviderNames
    ? [
        'Available provider names widened to string; type-safe DI validation is unavailable',
      ]
    : [];

type UncomputableContractMessage =
  'The component dependency contract could not be computed; type-safe DI validation is unavailable';

type NotAContractMessage =
  'The value checked is not a component dependency contract (no deps, no missingProvider); pass ComponentDepsOf<typeof Component>';

type UnknownContractMessage<Context extends string> =
  `The dependency contract of a component rendered in ${Context} is unknown: the value is not a component, or a component was typed by hand. Pass the component itself to ComponentDepsOf, and seal a component with sealComponent(Component) instead of typing it`;

type WidenedProvidedValuesMessage =
  'Provided values widened to any or unknown; type-safe DI validation is unavailable';

type WidenedInputNamesMessage =
  'Available input names widened to string; type-safe DI validation is unavailable';

/** True when an entry of the missing-provider map carries no type at all. */
type HasAnyMissingProviderEntry<MissingProviders> = true extends {
  [Name in keyof MissingProviders]: IsAnyContract<MissingProviders[Name]>;
}[keyof MissingProviders]
  ? true
  : false;

/**
 * Fail closed whenever the contract cannot carry a proof.
 *
 * Every case below used to end on `true` or on `any[]`, which a hand-written
 * expected list then satisfies:
 *
 * - the contract degraded to `any` (TypeScript giving up with TS2589);
 * - an entry of `missingProvider` is `any` — `any extends ProvidedValues`
 *   holds for every value, so the provider vanished from the list;
 * - the value is not a contract at all (`{}`), so there was nothing to list;
 * - a component in the tree was widened or annotated by hand
 *   (`CraftComponent<Props>`), which used to drop its whole contract.
 */
type UncomputableContractError<ComponentDeps, Context extends string> =
  IsAnyContract<ComponentDeps> extends true
    ? [UncomputableContractMessage]
    : IsAnyContract<MissingProviderMap<ComponentDeps>> extends true
      ? [UncomputableContractMessage]
      : ComponentDeps extends { deps: unknown } | { missingProvider: unknown }
        ? // A map with an index signature lists no provider at all: something
          // in the component degraded (typically a service that does not
          // compile). Checked first, because every key — the unknown-contract
          // one included — then extends its keys.
          string extends keyof MissingProviderMap<ComponentDeps>
          ? [UncomputableContractMessage]
          : UnknownComponentContractKey extends keyof MissingProviderMap<ComponentDeps>
            ? [UnknownContractMessage<Context>]
            : HasAnyMissingProviderEntry<
                  MissingProviderMap<ComponentDeps>
                > extends true
              ? [UncomputableContractMessage]
              : []
        : [NotAContractMessage];

/**
 * Fail closed when the names or values used to discharge a dependency widen:
 * every missing provider would match them and the proof would read `true`.
 */
type WidenedDischargeError<ProvidedValues, AvailableInputNames extends string> =
  IsAnyContract<ProvidedValues> extends true
    ? [WidenedProvidedValuesMessage]
    : unknown extends ProvidedValues
      ? [WidenedProvidedValuesMessage]
      : string extends AvailableInputNames
        ? [WidenedInputNamesMessage]
        : [];

// -----------------------------------------------------------------------------
// Cascade-specific helpers
// -----------------------------------------------------------------------------

/**
 * From a component's `MissingProviderMap`, remove entries whose name is in the
 * available provider names union (covers `provide{Name}()` calls anywhere in
 * the ancestor chain).
 */
type StripByNames<
  MissingProviders extends object,
  AvailableNames extends string,
> = Simplify<Omit<MissingProviders, AvailableNames>>;

/**
 * Final missing providers after stripping by name AND by value type.
 * Mirrors the logic of `AppMissingProviderMap` but operates on a flat union
 * of provider names instead of an `AppRoutes` tuple.
 */
type ResolvedMissing<
  ComponentDeps,
  AvailableNames extends string,
  ProvidedValues,
> = Simplify<
  Omit<
    StripByNames<MissingProviderMap<ComponentDeps>, AvailableNames>,
    NamesMatchingProvidedValues<
      StripByNames<MissingProviderMap<ComponentDeps>, AvailableNames>,
      ProvidedValues
    >
  >
>;

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Validates a component's DI graph against an explicit set of available
 * provider names (and optionally a set of provided dependency value types).
 *
 * Returns `true` if everything is satisfied, or a tuple of error messages
 * (suitable as a constraint argument to `CanRun`).
 *
 * @template ComponentDeps - The component's `ComponentDepsOf` type (must expose
 *   `missingProvider` and/or `publicProperties`).
 * @template AvailableProviderNames - Union of service names provided by app
 *   config + parent route providers + this component's own providers.
 * @template ProvidedValues - Optional. Union of provided dependency value
 *   types (e.g. the policy a `provideLayer` supplies). Defaults to `never`
 *   (no value-type matching). A value discharges only an Effect requirement
 *   it carries in full; a Craft service leaves by its name, and an open value
 *   (`{}`, `object`, `Record<string, …>`) discharges nothing.
 * @template Context - Human-readable context used in error messages. Defaults
 *   to `'this component'`. Generators typically pass the component name.
 */
export type RouteCheckedDI<
  ComponentDeps,
  AvailableProviderNames extends string,
  ProvidedValues = never,
  Context extends string = 'this component',
  AvailableInputNames extends string = never,
> = string extends AvailableProviderNames
  ? WidenedProviderNamesError<AvailableProviderNames>
  : WidenedDischargeError<ProvidedValues, AvailableInputNames> extends [string]
    ? WidenedDischargeError<ProvidedValues, AvailableInputNames>
    : UncomputableContractError<ComponentDeps, Context> extends [string]
      ? UncomputableContractError<ComponentDeps, Context>
      : [
            ...InputErrorMessagesFromNames<
              UnionToTuple<
                Exclude<
                  Extract<keyof PublicPropertiesMap<ComponentDeps>, string>,
                  AvailableInputNames
                >
              >,
              Context
            >,
            ...InjectedErrorMessagesFromNames<
              UnionToTuple<
                Extract<
                  keyof ResolvedMissing<
                    ComponentDeps,
                    AvailableProviderNames,
                    ProvidedValues
                  >,
                  string
                >
              >,
              Context,
              ResolvedMissing<
                ComponentDeps,
                AvailableProviderNames,
                ProvidedValues
              >
            >,
          ] extends infer Errors extends string[]
        ? Errors extends []
          ? true
          : Errors
        : never;

/** O(1) DI check for renderComponent/errorComponent/withErrorComponent branches. */
export type RouteExceptionComponentCheckedDI<
  ComponentDeps,
  AvailableProviderNames extends string,
  ProvidedValues = never,
  Context extends string = 'exception component',
  AvailableInputNames extends string = never,
> = RouteCheckedDI<
  ComponentDeps,
  AvailableProviderNames,
  ProvidedValues,
  Context,
  AvailableInputNames
>;

/**
 * Extracts the union of provider service names from a `craftAppConfig()`
 * result.
 *
 * Usage:
 *   export const appConfig = craftAppConfig({ ... });
 *   export type AppProvidedNames = AppProvidedServiceNamesOf<typeof appConfig>;
 */
export type AppProvidedServiceNamesOf<AppConfigResult> =
  AppConfigProvidedServiceNamesKey extends keyof AppConfigResult
    ? // Read, not inferred: an application proving no service carries a
      // `never` phantom, which inference would widen to `string` — and a
      // widened name list hides every missing provider.
      Extract<AppConfigResult[AppConfigProvidedServiceNamesKey], string>
    : never;

/**
 * Extracts the union of provided dependency value types from a
 * `craftAppConfig()` result.
 *
 * Usage:
 *   export type AppProvidedValues = AppProvidedDependencyValuesOf<typeof appConfig>;
 */
export type AppProvidedDependencyValuesOf<AppConfigResult> =
  AppConfigResult extends {
    readonly [Key in AppConfigProvidedDependencyValuesKey]?: infer Values;
  }
    ? Values
    : never;

/**
 * Extracts the union of service names from a route's `providers` array.
 *
 * Usage:
 *   const providers = [provideMyService()] as const;
 *   type MyRouteProvidedNames = RouteProvidedServiceNamesOf<typeof providers>;
 */
export type RouteProvidedServiceNamesOf<Providers> =
  Providers extends readonly unknown[]
    ? RouteProvidedServiceNamesFromEntry<Providers[number]>
    : never;

type RouteProvidedServiceNamesFromEntry<Entry> =
  Entry extends NamedBrandedServiceProvider<infer Name, any, any>
    ? Name
    : Entry extends readonly unknown[]
      ? RouteProvidedServiceNamesOf<Entry>
      : never;

// -----------------------------------------------------------------------------
// ValidateCascadeRoutesFile — one type alias per route file (zero per-route
// boilerplate, no circular dependency)
// -----------------------------------------------------------------------------

// Per-route entry error: reads `META_DATA[N]` directly. The route's own
// `providers: [...]` are ALREADY stripped from `META_DATA[N].missingProvider`
// by `RouteResolvedMissingProviderMap` inside craft-routes.ts, and the
// component's own `provided` is folded into `GenDeps.missingProvider` at the
// component level. So validation only needs the parent's provided names.
type CascadeRouteEntryError<
  ParentNames extends string,
  ParentValues,
  ParentInputNames extends string,
  RouteMeta,
> = RouteMeta extends { path: infer Path extends string }
  ? // `craftRoutes` leaves `deps` and `missingProvider` out of an entry that
    // has nothing to prove: a `loadChildren` or `redirectTo` route renders no
    // component. Such an entry is not a lost contract, so it is skipped rather
    // than reported as one. A lost component contract still carries both keys
    // (`UnknownComponentDependencies`) and is checked below.
    RouteMeta extends { deps: unknown } | { missingProvider: unknown }
    ? RouteCheckedDI<
        RouteMeta,
        ParentNames,
        ParentValues,
        `path: "${Path}"`,
        ParentInputNames
      > extends infer Result
      ? Result extends true
        ? []
        : Result extends readonly string[]
          ? Result
          : []
      : []
    : []
  : [];

// The errors of every route, one tuple per route. A mapped type over the
// `META_DATA` tuple visits each entry without recursion: the cost grows with
// the number of routes, never the nesting depth. (A recursion that unrolled
// four routes per step and spread its own result was not tail-recursive and
// hit TS2589 around two hundred routes.)
type CascadeErrorsPerRoute<
  ParentNames extends string,
  ParentValues,
  RoutesMeta extends readonly unknown[],
  ParentInputNames extends string,
> = {
  [Index in keyof RoutesMeta]: CascadeRouteEntryError<
    ParentNames,
    ParentValues,
    ParentInputNames,
    RoutesMeta[Index]
  >;
};

// Joins the per-route tuples in route order. Tail-recursive (the accumulator
// carries the result), so TypeScript runs it as a loop.
type ConcatErrorTuples<
  Tuples extends readonly unknown[],
  Acc extends readonly string[] = [],
> = Tuples extends readonly [infer Head, ...infer Tail]
  ? ConcatErrorTuples<
      Tail,
      Head extends readonly string[] ? [...Acc, ...Head] : Acc
    >
  : Acc;

type AggregateCascadeErrorsByIndex<
  ParentNames extends string,
  ParentValues,
  RoutesMeta extends readonly unknown[],
  ParentInputNames extends string = never,
> = number extends RoutesMeta['length']
  ? []
  : ConcatErrorTuples<
      CascadeErrorsPerRoute<
        ParentNames,
        ParentValues,
        RoutesMeta,
        ParentInputNames
      >
    >;

/**
 * Aggregates `RouteCheckedDI` over every leaf route in a `craftRoutes(...)`
 * result, reading per-route metadata from `META_DATA`.
 *
 * Returns `true` if every route is satisfied, or a tuple of error messages
 * citing each broken route's path. Designed to be used in a SINGLE type alias
 * per route file (no runtime expression, no circular type dependency on the
 * app config):
 *
 *   // feature-x.routes.ts
 *   import type { AppProvidedNames, AppProvidedValues } from '../../../app.config';
 *
 *   export const { featureXRoutes } = craftRoutes('featureX', [...]);
 *
 *   type _CheckFeatureXDI = ValidateCascadeRoutesFile<
 *     AppProvidedNames,
 *     AppProvidedValues,
 *     typeof featureXRoutes
 *   >;
 *   type _CanRunFeatureX = CanRun<_CheckFeatureXDI>;
 *
 * That's the entire cascade boilerplate — two type aliases per file,
 * regardless of how many components it wires.
 *
 * Internally, `META_DATA[N].missingProvider` already accounts for the route's
 * own `providers: [...]` and the component's own `provided` map; only the
 * parent context (app + ancestor routes) needs to be stripped here.
 */
export type ValidateCascadeRoutesFile<
  ParentNames extends string,
  ParentValues,
  RoutesApp,
  ParentInputNames extends string = never,
> = RoutesApp extends {
  META_DATA: infer Meta extends readonly unknown[];
}
  ? AggregateCascadeErrorsByIndex<
      ParentNames,
      ParentValues,
      Meta,
      ParentInputNames
    > extends infer Errors extends readonly string[]
    ? Errors extends readonly []
      ? true
      : Errors
    : never
  : never;
