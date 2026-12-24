/**
 * What surrounds a component instance: its host element name, the scope
 * providers of its injector, its directive and scope tokens, the eager
 * resolution of branded providers, and its lifecycle trace.
 */

import {
  ɵfallbackComponentRegister,
  ɵinjectComponentRegister,
  ɵprovideCraftRenderIdentityReading,
  ɵprepareChildInjectorProviders,
  ɵinjectorInstance,
} from '@craft-ts/core/internal';
import {
  CRAFT_SERVICE_PROVIDER_BRAND,
  SERVICE_RUNTIME_OVERRIDES,
  HOST_TAG_LIST,
  executeTemplateTrace,
  isCraftException,
  isYieldableReactiveValue,
  provideHostName,
  type CraftServiceProvider,
  type AnyCraftException,
  type CraftRenderIdentity,
  craftUse,
} from '@craft-ts/core';
import type { EffectRef } from '../../host-runtime';
import {
  HostElementRef,
  CraftInjector,
  inject,
  type Provider,
} from '../../host-runtime';
import type { NativeElement } from './host-nodes';
import type { RenderAmbient } from './render-context';

export function traceComponentLifecycle(
  injector: CraftInjector,
  phase: 'create' | 'destroy',
  componentName: string,
  renderCount: number,
): void {
  executeTemplateTrace(
    injector,
    {
      kind: 'component',
      phase,
      componentName,
      renderCount,
    },
    () => [],
  );
}

/**
 * Resolves the providers of abstract services through the scope's injector: the
 * value an implementation returns may be an exception, which has to reach the
 * component's handlers even when the template never reads the service. Every
 * other service is created when it is first read.
 */
export function eagerlyResolveBrandedProviders(
  providers: readonly CraftServiceProvider[],
  injector: CraftInjector,
  abstract = false,
  serviceName?: string,
): AnyCraftException | undefined {
  for (const provider of providers) {
    if (Array.isArray(provider)) {
      const providerMetadata = Reflect.get(
        provider,
        CRAFT_SERVICE_PROVIDER_BRAND,
      ) as
        | {
            readonly name?: string;
            readonly implementsRequirement?: boolean;
          }
        | undefined;
      const exception = eagerlyResolveBrandedProviders(
        provider,
        injector,
        abstract || providerMetadata?.implementsRequirement === true,
        serviceName ?? providerMetadata?.name,
      );
      if (exception) {
        return exception;
      }
      continue;
    }

    if (!abstract || typeof provider !== 'object' || provider === null) {
      continue;
    }

    const token = Reflect.get(provider, 'provide');
    const useFactory = Reflect.get(provider, 'useFactory');
    if (token === undefined || typeof useFactory !== 'function') {
      continue;
    }
    if (
      typeof serviceName === 'string' &&
      injector.get(SERVICE_RUNTIME_OVERRIDES).get(serviceName)?.kind ===
        'notReached'
    ) {
      continue;
    }
    // The injector cache: sibling services share this instance, and input
    // reads do not become scope-recreation dependencies.
    const value = injector.get(token);
    if (isCraftException(value)) {
      return value;
    }
  }
  return undefined;
}

export function findResourceException(
  value: unknown,
  seen = new Set<object>(),
): AnyCraftException | undefined {
  if (typeof value !== 'object' || value === null || seen.has(value)) {
    return undefined;
  }
  seen.add(value);

  const candidate = value as {
    readonly exceptions?: () => { readonly list?: readonly unknown[] };
  };
  if (typeof candidate.exceptions === 'function') {
    const exceptions = (
      isYieldableReactiveValue(candidate.exceptions)
        ? craftUse(candidate.exceptions())
        : candidate.exceptions()
    ) as { readonly list?: readonly unknown[] };
    const exception = exceptions.list?.find(isCraftException);
    if (exception) return exception;
  }

  if (Array.isArray(value)) {
    for (const child of value) {
      const exception = findResourceException(child, seen);
      if (exception) return exception;
    }
    return undefined;
  }

  for (const child of Object.values(value)) {
    const exception = findResourceException(child, seen);
    if (exception) return exception;
  }
  return undefined;
}

export function scopeTokens(parent: string | undefined, own: string): string {
  return [parent, own].filter(Boolean).join(' ');
}

// The directives composed around a definition never change.
const composedDirectiveNames = new WeakMap<object, readonly string[]>();

export function directiveNamesOf(definition: {
  readonly scopeOwners: readonly { readonly name: string }[];
}): readonly string[] {
  let names = composedDirectiveNames.get(definition);
  if (names === undefined) {
    names = definition.scopeOwners.slice(1).map((owner) => owner.name);
    composedDirectiveNames.set(definition, names);
  }
  return names;
}

export const NO_HOST_TAGS: readonly string[] = [];

export function componentHostName(
  injector: CraftInjector,
  name: string,
  tags: readonly string[] = injector.get(HOST_TAG_LIST, NO_HOST_TAGS),
): string {
  const current = tags[tags.length - 1];
  if (current?.startsWith('component:')) {
    return current;
  }
  return allocateCraftHostName(injector, 'component', name);
}

export function allocateCraftHostName(
  injector: CraftInjector,
  kind: 'component' | 'directive',
  name: string,
): string {
  const register = ɵinjectComponentRegister() ?? ɵfallbackComponentRegister;
  return `${kind}:${name}#${register.next()}`;
}

// The HostName/HostTagList declarations of a component, reused for the same
// definition and name. They hold no instance state: the tag factory reads the
// parent's tags and draws the instance ordinal when each injector resolves it,
// and every injector keeps its own records and values. A new name rebuilds
// the declarations.
const componentHostDeclarations = new WeakMap<
  object,
  { readonly name: string; readonly providers: Provider[] }
>();

export function componentHostProviders(definition: {
  readonly name: string;
}): Provider[] {
  const cached = componentHostDeclarations.get(definition);
  if (cached?.name === definition.name) return cached.providers;
  const providers = provideHostName(`component:${definition.name}`);
  componentHostDeclarations.set(definition, {
    name: definition.name,
    providers,
  });
  return providers;
}

/** What differs between two injectors of the same component definition. */
export class ComponentScope {
  readonly identity: CraftRenderIdentity;
  readonly element: NativeElement | null;
  /** Names the instance, when the definition declares no provider. */
  ambient: RenderAmbient | undefined = undefined;
  /** The render effect, which stops with the injector. */
  effect: EffectRef | undefined = undefined;

  constructor(identity: CraftRenderIdentity, element: NativeElement | null) {
    this.identity = identity;
    this.element = element;
  }

  ɵinjectorDestroyed(): void {
    this.effect?.destroy();
  }
}

const componentScope = (injector: CraftInjector): ComponentScope =>
  ɵinjectorInstance(injector) as ComponentScope;

// Shared by every component injector: each reads its own scope.
const SCOPE_RENDER_IDENTITY = ɵprovideCraftRenderIdentityReading(
  (injector) => componentScope(injector).identity,
) as Provider;
const SCOPE_ELEMENT_REF: Provider = {
  provide: HostElementRef,
  useFactory: () =>
    new HostElementRef(componentScope(inject(CraftInjector)).element),
};

// The tags of an instance its ambient names: the ambient keeps the value.
const SCOPE_HOST_TAGS = {
  token: HOST_TAG_LIST,
  useFactory: (injector: CraftInjector) =>
    componentScope(injector).ambient?.ownerTags ?? NO_HOST_TAGS,
  ɵtransient: true,
};

// The providers of a component's own injector, prepared once for a
// definition and its name: the same declarations as the list built for a
// component that receives additional providers, in the same order.
const componentScopeProviders = new WeakMap<
  object,
  {
    readonly name: string;
    readonly prepared: ReturnType<typeof ɵprepareChildInjectorProviders>;
  }
>();

export function preparedComponentProviders(definition: {
  readonly name: string;
  readonly meta: { readonly providers?: readonly unknown[] };
  readonly service: readonly unknown[];
}): ReturnType<typeof ɵprepareChildInjectorProviders> {
  const cached = componentScopeProviders.get(definition);
  if (cached?.name === definition.name) return cached.prepared;
  const namedByAmbient =
    (definition.meta.providers?.length ?? 0) === 0 &&
    definition.service.length === 0;
  const hostProviders = componentHostProviders(definition);
  const prepared = namedByAmbient
    ? ɵprepareChildInjectorProviders(
        [
          ...hostProviders.filter(
            (provider) => Reflect.get(provider, 'provide') !== HOST_TAG_LIST,
          ),
          SCOPE_RENDER_IDENTITY,
          SCOPE_ELEMENT_REF,
        ],
        [SCOPE_HOST_TAGS],
      )
    : ɵprepareChildInjectorProviders([
        ...hostProviders,
        SCOPE_RENDER_IDENTITY,
        ...(definition.meta.providers ?? []),
        SCOPE_ELEMENT_REF,
      ]);
  componentScopeProviders.set(definition, { name: definition.name, prepared });
  return prepared;
}
