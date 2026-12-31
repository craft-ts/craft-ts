import type {
  CRAFT_COMPONENT_DEPS,
  ComponentDepsOf,
  UnknownComponentDependencies,
} from './branded-component/branded-component';
import type {
  AppConfigProvidedDependencyValuesKey,
  AppConfigProvidedServiceNamesKey,
} from './craft-app-config';
import type { CraftServiceProvider } from './craft-service';
import type { AnyCraftRouteDefinition } from './craft-routes';
import type { CraftRoutesSuspectMetaData } from './craft-routes';
import type { ProvidedServiceNames } from './provided-service-names';
import type { IsAnyContract } from './provided-value-discharge';
import type {
  AppProvidedDependencyValuesOf,
  AppProvidedServiceNamesOf,
  CascadeRouteEntryError,
  RouteCheckedDI,
} from './route-checked-di';

/**
 * What an application needs, carried by the values that bring the need.
 *
 * A compiled route, a screen helper or `provideCraftRouter(...)` holds in its
 * type what it renders; the app config collects these needs, and the call that
 * starts the app compares them with what the config provides. No file states a
 * proof, so none can be forgotten.
 *
 * The key is optional (nothing exists at runtime) and its type is **invariant**:
 * TypeScript would otherwise merge two entries of an array literal and keep
 * only one of the two needs.
 */
export type CraftNeedsKey = '__craftNeeds__';

export type CraftNeedsCarrier<Needs> = {
  /** @internal phantom — what this value needs from the application */
  readonly [Key in CraftNeedsKey]?: (needs: Needs) => Needs;
};

/**
 * One provider that carries a need. It leaves out `multi`, which every plain
 * provider type declares: a list built in a variable keeps both entries, where
 * TypeScript would otherwise reduce the carrier to the plain provider beside it
 * and forget the need.
 */
export type CraftNeedsProvider<Needs> = {
  readonly provide: object;
  readonly useValue: unknown;
} & CraftNeedsCarrier<Needs>;

/** The routes of one `craftRoutes` collection. */
export type CraftRoutesNeed<Routes, Name extends string> = {
  readonly need: 'routes';
  readonly name: Name;
  readonly routes: Routes;
};

/** A route list whose type no longer says which routes it holds. */
export type CraftErasedRoutesNeed = { readonly need: 'erased-routes' };

/** A component the application renders outside of any route. */
export type CraftScreenNeed<
  Component,
  Label extends string,
  Names extends string = never,
> = {
  readonly need: 'screen';
  readonly label: Label;
  readonly component: Component;
  readonly names: Names;
};

/** The component `provideCraftRootComponent(...)` mounts. */
export type CraftRootNeed<Component> = {
  readonly need: 'root';
  readonly component: Component;
};

/** The needs a value carries, `never` when it carries none. */
export type CraftNeedsOf<Value> =
  IsAnyContract<Value> extends true
    ? never
    : Value extends unknown
      ? CraftNeedsKey extends keyof Value
        ? CarriedNeeds<Value[CraftNeedsKey]>
        : never
      : never;

type CarriedNeeds<Carried> = Carried extends (needs: infer Needs) => unknown
  ? Needs
  : never;

/**
 * The needs of a provider list, however nested or conditional its entries are.
 * Read entry by entry: `infer Entry` would merge an entry that carries a need
 * into a plain provider listed beside it, and `Providers[number]` would let one
 * entry typed `unknown` or `any` hide the needs of all the others.
 */
export type CraftNeedsOfProviders<
  Providers,
  Depth extends readonly unknown[] = [],
> = Providers extends readonly unknown[]
  ? {
      [Index in keyof Providers]: CraftNeedsOfEntry<Providers[Index], Depth>;
    }[number]
  : never;

type CraftNeedsOfEntry<Entry, Depth extends readonly unknown[]> =
  IsAnyContract<Entry> extends true
    ? never
    : Entry extends unknown
      ? CraftNeedsKey extends keyof Entry
        ? CarriedNeeds<Entry[CraftNeedsKey]>
        : Entry extends readonly unknown[]
          ? // `CraftServiceProvider` contains itself: nested lists stop here.
            Depth['length'] extends 6
            ? never
            : CraftServiceProvider extends Entry[number]
              ? never
              : CraftNeedsOfProviders<Entry, [...Depth, unknown]>
          : never
      : never;

/**
 * The needs of the list given to `provideCraftRouter(...)`. An entry that
 * carries no routes is not skipped: the list is reported as erased.
 */
export type CraftRouteListNeeds<List> =
  IsAnyContract<List> extends true
    ? CraftErasedRoutesNeed
    : List extends readonly []
      ? never
      : List extends readonly unknown[]
        ? RouteEntryNeeds<List[number]>
        : CraftErasedRoutesNeed;

type RouteEntryNeeds<Entry> =
  IsAnyContract<Entry> extends true
    ? CraftErasedRoutesNeed
    : Entry extends unknown
      ? CraftNeedsKey extends keyof Entry
        ? CarriedNeeds<Entry[CraftNeedsKey]>
        : CraftErasedRoutesNeed
      : never;

/**
 * The component behind what a screen option accepts: a component, a
 * `craftRouteTarget(...)`, `{ component }`, `{ loadComponent }`, or a loader of
 * a `{ default }` module.
 */
export type CraftScreenComponentOf<Input> =
  IsAnyContract<Input> extends true
    ? Input
    : Input extends unknown
      ? typeof CRAFT_COMPONENT_DEPS extends keyof Input
        ? Input
        : Input extends { readonly kind: 'craft'; readonly component: infer C }
          ? C
          : Input extends { readonly component: infer C }
            ? CraftScreenComponentOf<C>
            : Input extends {
                  readonly loadComponent: (...args: never[]) => infer Loaded;
                }
              ? CraftScreenComponentOf<Awaited<Loaded>>
              : Input extends { readonly default: infer C }
                ? CraftScreenComponentOf<C>
                : Input extends (...args: never[]) => Promise<infer Loaded>
                  ? CraftScreenComponentOf<Loaded>
                  : unknown
      : never;

export type CraftScreenContractOf<Component> =
  IsAnyContract<Component> extends true
    ? UnknownComponentDependencies
    : ComponentDepsOf<Component>;

// -----------------------------------------------------------------------------
// The check
// -----------------------------------------------------------------------------

type MessagesOf<Result> = Result extends readonly (infer Message)[]
  ? Message
  : never;

type RouteScreenMessages<Names extends string, Values, Meta> = Meta extends {
  path: infer Path extends string;
  screens: infer Screens;
}
  ? Screens extends { label: infer Label extends string }
    ? Screens extends { erasedChildren: true }
      ? `The child routes of path: "${Path}" are not visible to the type check. Fix: load or list them from a craftRoutes(...) collection, without annotating the list`
      : Label extends `${infer Code} exception handler`
        ? `The ${Code} exception handler of path: "${Path}" has a type argument, so what it renders is unknown. Fix: remove the type argument of craftExceptionHandler, the exception is inferred`
        : MessagesOf<
            RouteCheckedDI<
              Screens,
              Names,
              Values,
              `the ${Label} of path: "${Path}"`
            >
          >
    : never
  : never;

type RoutesMessages<
  Names extends string,
  Values,
  Routes extends readonly AnyCraftRouteDefinition[],
  Name extends string,
> = number extends Routes['length']
  ? `The routes of the "${Name}" collection could not be read. Fix: correct first the errors reported inside craftRoutes('${Name}', [...]); without any, list the routes there without widening the array`
  : DischargeIsUnreadable<Names, Values> extends true
    ? // Every name or value would match, and the quick test would take every
      // route for complete: say so, and look at the routes without them.
      | MessagesOf<RouteCheckedDI<EmptyContract, Names, Values>>
        | SuspectMessages<
            Names,
            Values,
            CraftRoutesSuspectMetaData<Routes, Name, never, never>
          >
    : SuspectMessages<
        Names,
        Values,
        CraftRoutesSuspectMetaData<Routes, Name, Names, Values>
      >;

type EmptyContract = { deps: {}; missingProvider: {}; publicProperties: {} };

type DischargeIsUnreadable<Names extends string, Values> = string extends Names
  ? true
  : IsAnyContract<Values> extends true
    ? true
    : unknown extends Values
      ? true
      : false;

/**
 * A route refuses the names of a page it loads without `loadCraftComponent`: it
 * does not see its links. The loader is then the first thing to correct.
 */
type RawLoaderFirst<Meta, Message> = Meta extends { rawLoader: true }
  ? Message extends `Navigation ${infer Where}. Fix: list ${infer Answer}`
    ? `Navigation ${Where}. Fix: ...loadCraftComponent(() => import('./page')) instead of loadComponent, then list ${Answer}`
    : Message
  : Message;

/** The messages of the routes the quick test kept; `Meta` is their union. */
type SuspectMessages<Names extends string, Values, Meta> =
  IsAnyContract<Meta> extends true
    ? MessagesOf<RouteCheckedDI<Meta, Names, Values>>
    :
        | (Meta extends unknown
            ? RawLoaderFirst<
                Meta,
                MessagesOf<CascadeRouteEntryError<Names, Values, never, Meta>>
              >
            : never)
        | RouteScreenMessages<Names, Values, Meta>;

type NeedMessages<
  Need,
  Names extends string,
  Values,
  RootInputs extends string,
> = Need extends {
  need: 'routes';
  name: infer Name extends string;
  routes: infer Routes extends readonly AnyCraftRouteDefinition[];
}
  ? RoutesMessages<Names, Values, Routes, Name>
  : Need extends { need: 'erased-routes' }
    ? 'The routes given to provideCraftRouter(...) are not visible to the type check. Fix: pass routes.toRoutes() directly, without annotating the list as CraftCompiledRoute[]'
    : Need extends {
          need: 'screen';
          label: infer Label extends string;
          component: infer Component;
          names: infer Extra extends string;
        }
      ? MessagesOf<
          RouteCheckedDI<
            CraftScreenContractOf<Component>,
            Names | Extra,
            Values,
            `the ${Label}`
          >
        >
      : Need extends { need: 'root'; component: infer Component }
        ? MessagesOf<
            RouteCheckedDI<
              CraftScreenContractOf<Component>,
              Names,
              Values,
              'the root component',
              RootInputs
            >
          >
        : never;

type RootMessages<Needs> = [Extract<Needs, { need: 'root' }>] extends [never]
  ? 'The root component is not visible to the type check. Fix: list provideCraftRootComponent(App) directly in withProviders(() => [...])'
  : never;

type ConfigNeeds<Config> = Config extends {
  readonly providers: infer Providers;
}
  ? '__craftAppNeeds__' extends keyof Config
    ? CarriedNeeds<Config['__craftAppNeeds__']>
    : CraftNeedsOfProviders<Providers>
  : never;

type ConfigNames<Config> = AppConfigProvidedServiceNamesKey extends keyof Config
  ? AppProvidedServiceNamesOf<Config>
  : Config extends { readonly providers: infer Providers }
    ? ProvidedServiceNames<Providers>
    : never;

type ConfigValues<Config> =
  AppConfigProvidedDependencyValuesKey extends keyof Config
    ? AppProvidedDependencyValuesOf<Config>
    : never;

/**
 * The services the root component provides itself. The router outlet lives
 * inside it, so every page and every screen the outlet shows can read them; the
 * root component's own contract already counts them. Two root components prove
 * only what both provide.
 */
type RootProvidedNames<Needs> = (
  Needs extends { need: 'root'; component: infer Component }
    ? (names: ComponentProvidedNames<Component>) => void
    : never
) extends (names: infer Names) => void
  ? Extract<Names, string>
  : never;

type ComponentProvidedNames<Component> =
  CraftScreenContractOf<Component> extends { provided: infer Provided }
    ? IsAnyContract<Provided> extends true
      ? never
      : string extends keyof Provided
        ? never
        : Extract<keyof Provided, string>
    : never;

/**
 * Marks a config the start call must not check. Only `uncheckedAppConfig(...)`
 * of `@craft-ts/component/testing` returns it.
 */
export type CraftUncheckedAppConfig = {
  /** @internal phantom — nothing exists at runtime */
  readonly __craftUncheckedAppConfig__: true;
};

/** Everything missing from an application, one message each; `never` when complete. */
export type CraftAppMissing<
  Config,
  RootInputs extends string = never,
> = keyof CraftUncheckedAppConfig extends keyof Config
  ? never
  : CraftCheckedMissing<Config, RootInputs>;

type CraftCheckedMissing<Config, RootInputs extends string> =
  ConfigNeeds<Config> extends infer Needs
    ?
        | RootMessages<Needs>
        | NeedMessages<
            Extract<Needs, { need: 'root' }>,
            ConfigNames<Config>,
            ConfigValues<Config>,
            RootInputs
          >
        | NeedMessages<
            Exclude<Needs, { need: 'root' }>,
            ConfigNames<Config> | RootProvidedNames<Needs>,
            ConfigValues<Config>,
            RootInputs
          >
    : never;

/**
 * The parameter type of the call that starts an application: the config itself
 * when every route, screen and root component finds its services, otherwise the
 * messages saying what is missing, where, and how to provide it.
 */
export type CheckedAppConfig<Config, RootInputs extends string = never> = [
  CraftAppMissing<Config, RootInputs>,
] extends [never]
  ? Config
  : CraftAppMissing<Config, RootInputs>;
