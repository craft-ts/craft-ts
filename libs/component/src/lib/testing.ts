import type { HostShowsComponent } from './template-contract';
import {
  withProviders,
  provideCraftHost,
  type CraftHostVocabularyOf,
} from '@craft-ts/core';
import {
  ɵcreateCraftCleanup,
  ɵcraftTestProviders,
} from '@craft-ts/core/internal';
import {
  createCraftChildInjector,
  HostElementRef,
  CraftInjector,
  runInCraftContext,
  ɵEffectScheduler,
  ɵCRAFT_INJECTOR_SCOPE,
} from './host-runtime';
import {
  CRAFT_SERVICE_PROVIDER_BRAND,
  createExposedServiceValue,
  getRegisteredAppStartServices,
  getServiceMetaData,
  runServiceAppStart,
  SERVICE_RUNTIME_OVERRIDES,
  type ServiceRuntimeOverride,
  type CraftServiceProvider,
  type CompleteServiceDependencyMapFromYielded,
  type ComponentDepsOf,
  type FlattenDependencyTree,
  type ProvidedServiceNames,
  type UnknownComponentContractKey,
} from '@craft-ts/core';
import {
  mountInterpretedComponent,
  mountInterpretedComponentTemplate,
} from './render/interpreter';
import {
  createCraftTestHost,
  type CraftTestElement,
  type CraftTestHost,
} from './render/test-host';
import { craftComponent } from './component';
import { executeCraftComponentFactory } from './factory-runtime';
import {
  CRAFT_COMPONENT,
  CRAFT_DIRECTIVE,
  type ComponentFactory,
  type ComponentTemplate,
  type CraftComponent,
  type CraftDirective,
  type FactoryContext,
  type FactoryYielded,
  type PropsOf,
  type TemplateDependencies,
} from './types';
import type { CraftTemplateLocatorApi } from './locator';

type IsAny<T> = 0 extends 1 & T ? true : false;

type ComponentFactoryOf<Component> =
  Component extends CraftComponent<
    any,
    any,
    infer Factory extends ComponentFactory
  >
    ? Factory
    : ComponentFactory;

type ComponentContextOf<Component> = FactoryContext<
  ComponentFactoryOf<Component>
>;

type ComponentTemplateDepsOf<Component> =
  Component extends CraftComponent<any, any, any, any, any, infer TemplateDeps>
    ? TemplateDeps
    : {};

type LogicDependenciesOf<Component> =
  Component extends CraftComponent<any, infer Dependencies extends object>
    ? Omit<Dependencies, 'missingProvider'> & { missingProvider: {} }
    : {};

type ComponentProvidedServiceNames<Component> =
  LogicDependenciesOf<Component> extends {
    provided: infer Provided extends object;
  }
    ? Extract<keyof Provided, string>
    : never;

type ServiceNamesFromNodeMap<Dependencies extends object> =
  IsAny<Dependencies> extends true
    ? never
    : string extends keyof Dependencies
      ? never
      : Extract<keyof FlattenDependencyTree<Dependencies>, string>;

type ServiceNamesFromProperties<Properties extends object> = {
  [Name in Extract<keyof Properties, string>]: Properties[Name] extends object
    ? ServiceNamesFromNodeMap<Properties[Name]>
    : never;
}[Extract<keyof Properties, string>];

type ServiceNamesFromContract<Contract> = Contract extends object
  ?
      | (Contract extends { deps: infer Dependencies extends object }
          ? ServiceNamesFromNodeMap<Dependencies>
          : never)
      | (Contract extends {
          propertiesDeps: infer Properties extends object;
        }
          ? ServiceNamesFromProperties<Properties>
          : never)
      | (Contract extends {
          missingProvider: infer Missing extends object;
        }
          ? ServiceNamesFromNodeMap<Missing>
          : never)
  : never;

/**
 * The services a component test has to decide about: the ones its own template
 * yields, and the ones the nodes it renders reach.
 */
export type CraftComponentTemplateDepsOf<Component> = {
  deps: Record<
    Extract<
      | ServiceNamesFromContract<ComponentTemplateDepsOf<Component>>
      | ServiceNamesFromContract<LogicDependenciesOf<Component>>,
      string
    >,
    unknown
  >;
  propertiesDeps: {};
  provided: {};
  publicProperties: {};
  missingProvider: {};
};

type TemplateContractForTemplate<Template extends ComponentTemplate<any>> = {
  deps: Record<
    Extract<ServiceNamesFromContract<TemplateDependencies<Template>>, string>,
    unknown
  >;
};

type DirectiveTemplateDependenciesOf<Directive> =
  Directive extends CraftDirective<infer Template, any>
    ? Template extends (baseTemplate: ComponentTemplate<any>) => infer Decorated
      ? TemplateDependencies<Decorated>
      : {}
    : {};

/** The service dependencies used by a directive's template decorator. */
export type CraftDirectiveTemplateDepsOf<Directive> = {
  deps: Record<
    Extract<
      ServiceNamesFromContract<DirectiveTemplateDependenciesOf<Directive>>,
      string
    >,
    unknown
  >;
  propertiesDeps: {};
  provided: {};
  publicProperties: {};
  missingProvider: {};
};

type RegisterValue =
  | 'real'
  | 'provided'
  | 'notReached'
  | CraftServiceProvider
  | Record<string, unknown>;

type RegisterForNames<Names extends string> = {
  // The unknown-contract entry is not a service: it marks a child whose
  // contract was lost (typed by hand). No register value can stand for the
  // services nobody can name any more, so none is accepted; the key itself
  // tells the developer to seal the child instead of typing it.
  [Name in Names]: Name extends UnknownComponentContractKey
    ? never
    : RegisterValue;
};

type RegisterForContract<Contract> = RegisterForNames<
  Extract<ServiceNamesFromContract<Contract>, string>
>;

type AppStartDecision = 'run' | 'ignore';

type CraftTestingOptions = {
  providers?: CraftServiceProvider[];
  appStart?: Record<string, AppStartDecision>;
};

type TemplateOptions<Inputs, Contract> = CraftTestingOptions & {
  /** What the caller passes the component: its one input object. */
  inputs: Inputs;
  register: RegisterForContract<Contract>;
  detectChanges?: boolean;
};

type TemplateOptionsWithProviderOverrides<Component, Inputs, Contract> = Omit<
  TemplateOptions<Inputs, Contract>,
  'register'
> & {
  // Components install these services themselves; the register may still
  // replace one explicitly when a template test needs a focused fake.
  register: RegisterForContract<Contract> &
    Partial<RegisterForNames<ComponentProvidedServiceNames<Component>>>;
};

type RegisterRuntimeEntry =
  | RegisterValue
  | { readonly [CRAFT_SERVICE_PROVIDER_BRAND]?: unknown };

function isProvider(value: unknown): value is CraftServiceProvider {
  return (
    typeof value === 'object' &&
    value !== null &&
    CRAFT_SERVICE_PROVIDER_BRAND in value
  );
}

function createTestingInjector(
  providers: readonly CraftServiceProvider[] | undefined,
) {
  return createCraftChildInjector(
    [
      { provide: ɵCRAFT_INJECTOR_SCOPE, useValue: 'root' },
      ...ɵcraftTestProviders(),
      ...(providers ?? []),
    ],
    CraftInjector.NULL as CraftInjector,
    'CraftComponentTestRoot',
  );
}

function createRuntimeProviders(
  register: Record<string, RegisterRuntimeEntry>,
): { providers: CraftServiceProvider[]; mocks: Record<string, unknown> } {
  const providers: CraftServiceProvider[] = [];
  const overrides = new Map<string, ServiceRuntimeOverride>();
  const mocks: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(register)) {
    if (entry === 'notReached') {
      overrides.set(name, { kind: 'notReached' });
      continue;
    }
    if (entry === 'real' || entry === 'provided') {
      continue;
    }

    if (isProvider(entry)) {
      providers.push(entry);
      continue;
    }

    const value = createExposedServiceValue(entry);
    overrides.set(name, { kind: 'useValue', value });
    mocks[name] = value;
  }

  providers.push({
    provide: SERVICE_RUNTIME_OVERRIDES,
    useValue: overrides,
  });

  return { providers, mocks };
}

function createComponentInjector(
  component: CraftComponent<any>,
  parent: CraftInjector,
  host: Element,
  register: Record<string, RegisterRuntimeEntry>,
): { injector: CraftInjector; mocks: Record<string, unknown> } {
  const definition = component[CRAFT_COMPONENT];
  const { providers, mocks } = createRuntimeProviders(register);
  const injector = createCraftChildInjector(
    [
      ...(definition.meta.providers ?? []),
      { provide: HostElementRef, useValue: new HostElementRef(host) },
      ...providers,
    ],
    parent,
    'CraftComponentTest',
  );

  return { injector, mocks };
}

function isActiveRegisterEntry(entry: RegisterRuntimeEntry | undefined) {
  return entry === 'real' || entry === 'provided' || isProvider(entry);
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

async function waitForAppStart(result: unknown): Promise<void> {
  if (isPromiseLike(result)) {
    await result;
    return;
  }

  if (
    typeof result === 'object' &&
    result !== null &&
    'subscribe' in result &&
    typeof result.subscribe === 'function'
  ) {
    await new Promise<void>((resolve, reject) => {
      (
        result as {
          subscribe: (observer: {
            error: (error: unknown) => void;
            complete: () => void;
          }) => unknown;
        }
      ).subscribe({ error: reject, complete: resolve });
    });
  }
}

async function runConfiguredAppStart(
  register: Record<string, RegisterRuntimeEntry>,
  appStart: Record<string, AppStartDecision> | undefined,
  injector: CraftInjector,
): Promise<void> {
  const references = new Map(
    getRegisteredAppStartServices().map((reference) => {
      const metadata = getServiceMetaData(reference);
      return [metadata.name, reference] as const;
    }),
  );

  const missingDecisions = Array.from(references.keys()).filter(
    (name) =>
      isActiveRegisterEntry(register[name]) && appStart?.[name] === undefined,
  );
  if (missingDecisions.length > 0) {
    throw new Error(
      `Craft testing requires appStart decisions for: ${missingDecisions.join(', ')}.`,
    );
  }

  for (const [name, decision] of Object.entries(appStart ?? {})) {
    if (decision !== 'run' && decision !== 'ignore') {
      throw new Error(
        `Invalid appStart decision for "${name}". Expected "run" or "ignore".`,
      );
    }

    const entry = register[name];
    if (!isActiveRegisterEntry(entry) || decision === 'ignore') {
      continue;
    }

    const reference = references.get(name);
    if (!reference) {
      throw new Error(
        `Register entry "${name}" is not a craftService configured with appStart: true.`,
      );
    }

    await runInCraftContext(injector, async () => {
      const metadata = getServiceMetaData(reference);
      const value = metadata.inject();
      await waitForAppStart(runServiceAppStart(reference, value));
    });
  }
}

function componentTemplateMount<Component extends CraftComponent<any>, Context>(
  component: Component,
  context: Context,
  register: Record<string, RegisterRuntimeEntry>,
  providers: readonly CraftServiceProvider[] | undefined,
) {
  const runtime = createRuntimeProviders(register);
  const parent = createTestingInjector([
    ...(providers ?? []),
    ...runtime.providers,
  ]);
  const host = document.createElement('div');
  document.body.append(host);
  const mounted = mountInterpretedComponentTemplate(
    component,
    host,
    parent,
    context,
    runtime.providers,
    { scopeNames: new Map() },
  );

  return { host, mounted, mocks: runtime.mocks, parent };
}

type TemplateTestResult<
  Component extends CraftComponent<any>,
  Inputs,
> = CraftTemplateLocatorApi<Component> & {
  nativeElement: HTMLDivElement;
  element: HTMLDivElement;
  mocks: Record<string, unknown>;
  detectChanges(): void;
  updateInputs(inputs: Inputs): void;
  destroy(): void;
  toBeAccessible(): Promise<void>;
  getByRole(role: string, options?: { name?: string | RegExp }): HTMLElement;
  queryByRole(
    role: string,
    options?: { name?: string | RegExp },
  ): HTMLElement | undefined;
  getByLabel(name: string | RegExp): HTMLElement;
  queryByLabel(name: string | RegExp): HTMLElement | undefined;
};

function matchesName(
  actual: string,
  expected: string | RegExp | undefined,
): boolean {
  if (expected === undefined) return true;
  if (typeof expected === 'string') {
    return actual === expected;
  }
  const lastIndex = expected.lastIndex;
  try {
    expected.lastIndex = 0;
    return expected.test(actual);
  } finally {
    expected.lastIndex = lastIndex;
  }
}

function findById(root: ParentNode, id: string): Element | undefined {
  return Array.from(root.querySelectorAll<HTMLElement>('[id]')).find(
    (element) => element.id === id,
  );
}

function findLabelFor(root: ParentNode, id: string): Element | undefined {
  return Array.from(root.querySelectorAll<HTMLLabelElement>('label')).find(
    (label) => label.htmlFor === id,
  );
}

function accessibleName(element: Element, root: ParentNode): string {
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      .map((id) => findById(root, id)?.textContent ?? '')
      .join(' ')
      .trim();
  }
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel) return ariaLabel.trim();
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLButtonElement
  ) {
    if (element.id) {
      const label = findLabelFor(root, element.id);
      if (label) return (label.textContent ?? '').trim();
    }
  }
  return (element.textContent ?? '').trim();
}

function implicitRole(element: Element): string | null {
  const explicit = element.getAttribute('role');
  if (explicit) return explicit;
  const tag = element.tagName.toLowerCase();
  if (tag === 'button') return 'button';
  if (tag === 'a' && element.hasAttribute('href')) return 'link';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'input') {
    const type = (element as HTMLInputElement).type;
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'submit' || type === 'button' || type === 'reset')
      return 'button';
    return 'textbox';
  }
  if (tag === 'img') return 'img';
  if (tag === 'nav') return 'navigation';
  if (tag === 'main') return 'main';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  return null;
}

function queryAllByRole(
  root: Element,
  role: string,
  options?: { name?: string | RegExp },
): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('*')).filter((node) => {
    if (implicitRole(node) !== role) return false;
    return matchesName(accessibleName(node, root), options?.name);
  });
}

function requireSingle(
  elements: HTMLElement[],
  query: string,
  allowEmpty: boolean,
): HTMLElement | undefined {
  if (elements.length > 1) {
    throw new Error(`Found ${elements.length} elements with ${query}`);
  }
  if (elements.length === 0) {
    if (allowEmpty) return undefined;
    throw new Error(`Unable to find ${query}`);
  }
  return elements[0];
}

function createAccessibleQueries(root: HTMLElement) {
  return {
    getByRole(role: string, options?: { name?: string | RegExp }) {
      const query = `role "${role}"${
        options?.name === undefined
          ? ''
          : ` with name "${String(options.name)}"`
      }`;
      return requireSingle(queryAllByRole(root, role, options), query, false)!;
    },
    queryByRole(role: string, options?: { name?: string | RegExp }) {
      const query = `role "${role}"${
        options?.name === undefined
          ? ''
          : ` with name "${String(options.name)}"`
      }`;
      return requireSingle(queryAllByRole(root, role, options), query, true);
    },
    getByLabel(name: string | RegExp) {
      const labelled = Array.from(
        root.querySelectorAll<HTMLElement>('input, textarea, select, button'),
      ).filter((node) => matchesName(accessibleName(node, root), name));
      return requireSingle(labelled, `label "${String(name)}"`, false)!;
    },
    queryByLabel(name: string | RegExp) {
      const labelled = Array.from(
        root.querySelectorAll<HTMLElement>('input, textarea, select, button'),
      ).filter((node) => matchesName(accessibleName(node, root), name));
      return requireSingle(labelled, `label "${String(name)}"`, true);
    },
  };
}

function setupCraftComponentTemplateTestImpl<
  Component extends CraftComponent<any>,
  const Contract extends
    CraftComponentTemplateDepsOf<Component> = CraftComponentTemplateDepsOf<Component>,
  Inputs = unknown,
>(
  component: Component,
  options: TemplateOptions<Inputs, Contract>,
): Promise<TemplateTestResult<Component, Inputs>>;

function setupCraftComponentTemplateTestImpl<
  Component extends CraftComponent<any>,
  const Contract extends
    CraftComponentTemplateDepsOf<Component> = CraftComponentTemplateDepsOf<Component>,
  Inputs = unknown,
>(
  component: Component,
  options: TemplateOptionsWithProviderOverrides<Component, Inputs, Contract>,
): Promise<TemplateTestResult<Component, Inputs>>;

async function setupCraftComponentTemplateTestImpl<
  Component extends CraftComponent<any>,
  const Contract extends
    CraftComponentTemplateDepsOf<Component> = CraftComponentTemplateDepsOf<Component>,
  Inputs = unknown,
>(
  component: Component,
  options:
    | TemplateOptions<Inputs, Contract>
    | TemplateOptionsWithProviderOverrides<Component, Inputs, Contract>,
) {
  const { host, mounted, mocks, parent } = componentTemplateMount(
    component,
    options.inputs,
    options.register as Record<string, RegisterRuntimeEntry>,
    options.providers,
  );

  const detectChanges = () => parent.get(ɵEffectScheduler).flush();
  if (options.detectChanges ?? true) {
    detectChanges();
  }

  const locator: CraftTemplateLocatorApi<Component>['locator'] = (
    tag: keyof HTMLElementTagNameMap,
    criteria: Readonly<Record<string, unknown>>,
  ) =>
    mounted.locator(
      tag,
      criteria as Readonly<Record<string, unknown>>,
    ) as never;

  return {
    nativeElement: host,
    element: host,
    mocks: mocks as Record<string, unknown>,
    ...createAccessibleQueries(host),
    detectChanges,
    updateInputs(inputs: Inputs) {
      mounted.updateContext(inputs);
    },
    locator,
    toBeAccessible: () => assertAccessible(host),
    destroy: ɵcreateCraftCleanup([
      () => mounted.destroy(),
      () => host.remove(),
      () => parent.destroy(),
    ]),
  };
}

export const setupCraftComponentTemplateTest = Object.assign(
  setupCraftComponentTemplateTestImpl,
  { byRegister: setupCraftComponentTemplateTestImpl },
);

/**
 * The services `Component` still needs from its parent once `Providers` is
 * installed above it. Only a fixed list proves a service (see
 * `ProvidedServiceNames`). A component typed by hand, `any` or `never` is not
 * checked: its contract is gone, and the injector still fails at mount.
 */
export type CraftComponentMissingProviders<Component, Providers> =
  IsAny<Component> extends true
    ? never
    : [Component] extends [never]
      ? never
      : ComponentDepsOf<Component> extends {
            missingProvider: infer Missing extends object;
          }
        ? Exclude<
            Extract<keyof Missing, string>,
            ProvidedServiceNames<Providers> | UnknownComponentContractKey
          >
        : never;

type RenderOptions<Component, Providers> = {
  props?: PropsOf<Component>;
  providers?: Providers;
};

/**
 * The options of {@link renderCraftComponent}: optional when the component
 * needs nothing more, required and refused otherwise, with the services left
 * to provide named in the error.
 */
type RenderArgs<Component, Providers> = [
  CraftComponentMissingProviders<Component, Providers>,
] extends [never]
  ? [options?: RenderOptions<Component, Providers>]
  : [
      options: RenderOptions<Component, Providers> & {
        readonly 'services to provide': CraftComponentMissingProviders<
          Component,
          Providers
        >;
      },
    ];

/**
 * Mounts a component under a test injector holding `providers`.
 *
 * Like an application or a route, the test has to provide every service the
 * component does not provide itself: a missing one is a compile error naming
 * it, not a mount failure at runtime.
 */
export async function renderCraftComponent<
  Component extends CraftComponent<any>,
  const Providers extends readonly CraftServiceProvider[] = [],
>(component: Component, ...args: RenderArgs<Component, Providers>) {
  const options: RenderOptions<Component, Providers> = args[0] ?? {};
  const parent = createTestingInjector(options.providers);
  const host = document.createElement('div');
  document.body.append(host);
  const mounted = mountInterpretedComponent(
    component as never,
    host,
    parent,
    (options.props ?? {}) as PropsOf<Component>,
    // One render, one page: test files that share a process may each declare a
    // component of the same name.
    { scopeNames: new Map() },
  );
  const detectChanges = () => parent.get(ɵEffectScheduler).flush();
  let destroyed = false;
  const flush = async () => {
    if (destroyed) return;
    for (let index = 0; index < 5; index += 1) {
      detectChanges();
      await Promise.resolve();
    }
    if (!destroyed) {
      detectChanges();
    }
  };
  await flush();
  return {
    nativeElement: host,
    element: host,
    mounted,
    // The injector the component was mounted under, so a test can reach the
    // services its own `providers` installed.
    injector: parent,
    detectChanges,
    flush,
    destroy: ɵcreateCraftCleanup([
      () => {
        destroyed = true;
      },
      () => mounted.destroy(),
      () => host.remove(),
      () => parent.destroy(),
    ]),
  };
}

/**
 * Renders a component on the test host: plain-object nodes, no DOM, no jsdom.
 * `root` is the element the component is mounted into, and `host` fires
 * events and counts the operations a patch ran.
 *
 * Covers what any host can show. DOM capabilities (portals to `body`, modal
 * dialogs, focus restore, `deferNode` on viewport or idle) are not available.
 */
export async function renderCraftComponentOnTestHost<
  Component extends CraftComponent<any>,
  Host extends CraftTestHost = CraftTestHost,
>(
  // A host with its own vocabulary (`CraftTextHost`) refuses, at compile
  // time, a component whose template renders a tag it does not show.
  component: Component &
    HostShowsComponent<Component, CraftHostVocabularyOf<Host>>,
  options: {
    props?: PropsOf<Component>;
    providers?: CraftServiceProvider[];
    host?: Host;
  } = {},
) {
  const host = options.host ?? createCraftTestHost();
  // The host is provided like any service: every mount under this injector,
  // the root's and those of nested templates, renders on it.
  const parent = createTestingInjector([
    provideCraftHost(host) as CraftServiceProvider,
    ...(options.providers ?? []),
  ]);
  const root: CraftTestElement = host.createRoot();
  const mounted = mountInterpretedComponent(
    component as never,
    root as unknown as Element,
    parent,
    (options.props ?? {}) as PropsOf<Component>,
    // One render, one page: test files that share a process may each declare a
    // component of the same name.
    { scopeNames: new Map() },
  );
  const detectChanges = () => parent.get(ɵEffectScheduler).flush();
  let destroyed = false;
  const flush = async () => {
    if (destroyed) return;
    for (let index = 0; index < 5; index += 1) {
      detectChanges();
      await Promise.resolve();
    }
    if (!destroyed) detectChanges();
  };
  await flush();
  return {
    host,
    root,
    mounted,
    injector: parent,
    detectChanges,
    flush,
    destroy: ɵcreateCraftCleanup([
      () => {
        destroyed = true;
      },
      () => mounted.destroy(),
      () => parent.destroy(),
    ]),
  };
}

type DirectiveTemplateOptions<Inputs, Contract> = TemplateOptions<
  Inputs,
  Contract
> & {
  baseTemplate: ComponentTemplate<any>;
};

async function setupCraftDirectiveTemplateTestImpl<
  Directive extends CraftDirective,
  const BaseTemplate extends ComponentTemplate<any>,
  const Contract extends CraftDirectiveTemplateDepsOf<Directive> &
    TemplateContractForTemplate<BaseTemplate> = CraftDirectiveTemplateDepsOf<Directive> &
    TemplateContractForTemplate<BaseTemplate>,
  Inputs = unknown,
>(
  directive: Directive,
  options: DirectiveTemplateOptions<Inputs, Contract> & {
    baseTemplate: BaseTemplate;
  },
) {
  const definition = directive[CRAFT_DIRECTIVE];
  const decoratedTemplate = definition.template
    ? definition.template(options.baseTemplate)
    : options.baseTemplate;
  const synthetic = craftComponent(
    `CraftDirectiveTemplate:${definition.name}`,
    decoratedTemplate as ComponentTemplate,
  ).pipe(withProviders(() => definition.service));
  const { host, mounted, mocks, parent } = componentTemplateMount(
    synthetic,
    options.inputs,
    options.register as Record<string, RegisterRuntimeEntry>,
    options.providers,
  );

  const detectChanges = () => parent.get(ɵEffectScheduler).flush();
  if (options.detectChanges ?? true) {
    detectChanges();
  }

  return {
    nativeElement: host,
    element: host,
    mocks: mocks as Record<string, unknown>,
    ...createAccessibleQueries(host),
    detectChanges,
    updateInputs(inputs: Inputs) {
      mounted.updateContext(inputs);
    },
    destroy: ɵcreateCraftCleanup([
      () => mounted.destroy(),
      () => host.remove(),
      () => parent.destroy(),
    ]),
  };
}

export const setupCraftDirectiveTemplateTest = Object.assign(
  setupCraftDirectiveTemplateTestImpl,
  { byRegister: setupCraftDirectiveTemplateTestImpl },
);

/**
 * WCAG 2.2 AA smoke checks on a mounted Craft tree. Complements axe/AccessLint
 * in application CI: images have alt, controls have a name, tabindex is not
 * positive, ARIA attributes are known.
 */
export async function assertAccessible(container: Element): Promise<void> {
  const violations: string[] = [];

  container.querySelectorAll('img').forEach((image) => {
    if (!image.hasAttribute('alt')) {
      violations.push(
        `<img src="${image.getAttribute('src') ?? ''}"> is missing alt`,
      );
    }
  });

  container
    .querySelectorAll('button, a, [role="button"]')
    .forEach((control) => {
      const name = (
        control.getAttribute('aria-label') ||
        control.getAttribute('aria-labelledby') ||
        control.textContent ||
        ''
      ).trim();
      if (
        !name &&
        control.getAttribute('href') !== null &&
        !(control.textContent ?? '').trim()
      ) {
        violations.push(
          `<${control.tagName.toLowerCase()}> has no accessible name`,
        );
      } else if (!name && control.tagName === 'BUTTON') {
        violations.push('<button> has no accessible name');
      }
    });

  container.querySelectorAll('[tabindex]').forEach((node) => {
    const value = Number(node.getAttribute('tabindex'));
    if (Number.isFinite(value) && value > 0) {
      violations.push(`${node.tagName.toLowerCase()} has tabIndex=${value}`);
    }
  });

  container.querySelectorAll('iframe').forEach((frame) => {
    if (!frame.getAttribute('title')) {
      violations.push('<iframe> is missing title');
    }
  });

  if (violations.length > 0) {
    throw new Error(`Accessibility violations:\n- ${violations.join('\n- ')}`);
  }
}
