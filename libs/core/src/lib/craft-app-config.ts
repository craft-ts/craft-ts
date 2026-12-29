import {
  getCraftRootDefaultProviders,
  provideAppStart,
  type CraftApplicationConfig,
} from './host/craft-compat';
import {
  getRegisteredAppStartServices,
  getServiceMetaData,
  runServiceAppStart,
  type NamedBrandedServiceProvider,
  type GetServiceReferenceMeta,
  type ServiceReference,
} from './craft-service';
import { CRAFT_SERVICE_PROVIDER_BRAND } from './craft-service.shared';
import type { CraftNeedsOfProviders } from './app-needs';
import type { ProvidedServiceNames } from './provided-service-names';
import { PROVIDERS_CALLBACK, type ProvidersOperator } from './with-providers';

type CraftApplicationProvider = CraftApplicationConfig['providers'][number];
type CraftApplicationProviders = readonly CraftApplicationProvider[];
export type AppConfigProvidedServiceNamesKey =
  '__craftAppProvidedServiceNames__';
export type AppConfigProvidedDependencyValuesKey =
  '__craftAppProvidedDependencyValues__';

export interface CraftAppStartRegistry {}

type IsAny<Input> = 0 extends 1 & Input ? true : false;

type KnownProvidedDependencyValue<Value> = [unknown] extends [Value]
  ? never
  : Value;

/**
 * `CraftServiceProvider` contains `CraftServiceProvider[]`: an entry typed with
 * it (`provideCraftSecurityPolicy(...)`) would unfold forever. Nested lists stop
 * well before that, as in `ProviderMetadata`.
 */
type AppProvidedDependencyValuesFromEntry<
  Entry,
  Depth extends readonly unknown[] = [],
> =
  IsAny<Entry> extends true
    ? never
    : Entry extends NamedBrandedServiceProvider<any, any, infer Output>
      ? KnownProvidedDependencyValue<Output>
      : Entry extends readonly unknown[]
        ? Depth['length'] extends 6
          ? never
          : AppProvidedDependencyValues<Entry, [...Depth, unknown]>
        : never;

/** Only a fixed list proves a service (see {@link ProvidedServiceNames}). */
type AppProvidedServiceNames<Providers> = ProvidedServiceNames<Providers>;

type AppProvidedDependencyValues<
  Providers,
  Depth extends readonly unknown[] = [],
> = Providers extends readonly unknown[]
  ? AppProvidedDependencyValuesFromEntry<Providers[number], Depth>
  : never;

type CraftAppStartRegistryKeys = Extract<keyof CraftAppStartRegistry, string>;

type RequireCraftAppStartConfig = [CraftAppStartRegistryKeys] extends [never]
  ? {}
  : {
      appStart: CraftAppStartRegistry;
    };

type InvalidCraftAppStartRegistryEntries = Extract<
  {
    [Tag in CraftAppStartRegistryKeys]: CraftAppStartRegistry[Tag] extends ServiceReference
      ? GetServiceReferenceMeta<CraftAppStartRegistry[Tag]> extends {
          appStart: true;
        }
        ? never
        : Tag
      : Tag;
  }[CraftAppStartRegistryKeys],
  string
>;

type AssertValidCraftAppStartRegistry = [
  InvalidCraftAppStartRegistryEntries,
] extends [never]
  ? {}
  : {
      ERROR_invalid_craft_app_start_registry: InvalidCraftAppStartRegistryEntries;
    };

type RegisteredAppStartServiceNames = {
  [Tag in CraftAppStartRegistryKeys]: CraftAppStartRegistry[Tag] extends ServiceReference
    ? Extract<
        GetServiceReferenceMeta<CraftAppStartRegistry[Tag]>['name'],
        string
      >
    : never;
}[CraftAppStartRegistryKeys];

type ConfigProvidedServiceNames<Providers> =
  | AppProvidedServiceNames<Providers>
  | RegisteredAppStartServiceNames;

export type CraftAppConfigResult<
  Providers extends
    CraftApplicationProviders = readonly CraftApplicationProvider[],
> = {
  readonly providers: readonly CraftApplicationProvider[];
  /** @internal phantom — compile-time app provider registry */
  readonly __craftAppProvidedServiceNames__?: ConfigProvidedServiceNames<Providers>;
  /** @internal phantom — compile-time app provider values */
  readonly __craftAppProvidedDependencyValues__?: AppProvidedDependencyValues<Providers>;
  /** @internal phantom — what the root component, the routes and the screens need */
  readonly __craftAppNeeds__?: (
    needs: CraftNeedsOfProviders<Providers>,
  ) => CraftNeedsOfProviders<Providers>;
  /**
   * Adds providers to the application: `.pipe(withProviders(() => [...]))`.
   * The list is read when the operator is applied, so the providers are in the
   * config exactly where they were when they were listed in it.
   */
  pipe<const Added extends CraftApplicationProviders>(
    operator: ProvidersOperator<undefined, Added>,
  ): CraftAppConfigResult<readonly [...Providers, ...Added]>;
};

type CraftAppConfigDefinition = AssertValidCraftAppStartRegistry &
  RequireCraftAppStartConfig & {
    /** Providers must be declared through `.pipe(withProviders(...))`. */
    providers?: never;
  };

/**
 * The root of an application's providers. It takes the app-start registry
 * when there is one, and its providers come through `.pipe(withProviders(...))`:
 *
 * ```ts
 * craftAppConfig({ appStart: { AppStartLog } }).pipe(
 *   withProviders(() => [provideCraftRootComponent(App)]),
 * );
 * ```
 */
export function craftAppConfig(
  ...definition: [CraftAppStartRegistryKeys] extends [never]
    ? [definition?: CraftAppConfigDefinition]
    : [definition: CraftAppConfigDefinition]
): CraftAppConfigResult<readonly []> {
  return buildCraftAppConfig<readonly []>([]);
}

function buildCraftAppConfig<Providers extends CraftApplicationProviders>(
  declared: readonly CraftApplicationProvider[],
): CraftAppConfigResult<Providers> {
  const providers = [
    ...getCraftRootDefaultProviders(),
    ...declared,
  ] as CraftApplicationProvider[];
  const providerNames = collectProvidedServiceNames(providers);

  for (const reference of getRegisteredAppStartServices()) {
    const metaData = getServiceMetaData(reference);

    if (metaData.appStart !== true) {
      throw new Error(
        `craftAppConfig found craftService "${metaData.name}" registered as appStart without appStart: true.`,
      );
    }

    if (
      Reflect.get(metaData, 'usesProvidedInput') === true &&
      (metaData.providedIn === 'toProvide' ||
        metaData.providedIn === 'manuallyProvidedAtRoot')
    ) {
      throw new Error(
        `craftAppConfig cannot auto-provide appStart service "${metaData.name}" because provide${metaData.name}(...) requires arguments.`,
      );
    }

    if (
      (metaData.providedIn === 'toProvide' ||
        metaData.providedIn === 'manuallyProvidedAtRoot') &&
      typeof metaData.provide === 'function' &&
      !providerNames.has(metaData.name)
    ) {
      providers.push(metaData.provide());
      providerNames.add(metaData.name);
    }

    providers.push(
      provideAppStart(() => {
        const serviceValue = metaData.inject();
        return runServiceAppStart(reference, serviceValue);
      }),
    );
  }

  return {
    providers,
    pipe: <const Added extends CraftApplicationProviders>(
      operator: ProvidersOperator<undefined, Added>,
    ) =>
      buildCraftAppConfig<readonly [...Providers, ...Added]>([
        ...declared,
        ...operator[PROVIDERS_CALLBACK](undefined),
      ]),
  };
}

/** Returns a fresh host application config containing the Craft providers. */
export function toApplicationConfig(
  config: Pick<CraftAppConfigResult, 'providers'>,
): CraftApplicationConfig {
  return {
    providers: [...config.providers] as CraftApplicationConfig['providers'],
  };
}

function collectProvidedServiceNames(
  values: readonly unknown[],
  names: Set<string> = new Set(),
): Set<string> {
  for (const value of values) {
    collectProvidedServiceNamesFromValue(value, names);
  }

  return names;
}

function collectProvidedServiceNamesFromValue(
  value: unknown,
  names: Set<string>,
) {
  if (
    typeof value === 'object' &&
    value !== null &&
    CRAFT_SERVICE_PROVIDER_BRAND in value
  ) {
    const metaData = Reflect.get(value, CRAFT_SERVICE_PROVIDER_BRAND) as
      | { name: string }
      | undefined;

    if (metaData?.name) {
      names.add(metaData.name);
    }
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      collectProvidedServiceNamesFromValue(entry, names);
    }
  }
}
