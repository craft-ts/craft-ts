import {
  completionOf,
  isObservableLike,
  type Subscribable,
} from '../stream-kernel/subscribable';
import { runCraftCleanups } from '../lifecycle';
import {
  createCraftInjector,
  getCurrentCraftInjector,
  ɵcreateChildFromProviderSet,
  ɵextendCraftProviders,
  ɵprepareCraftProviders,
  type CraftInjector as CraftInjectorApi,
  type CraftInjectToken,
  type CraftProvider,
  type ɵCraftProviderSet,
} from './craft-injector';
import {
  craftBatch,
  craftComputed,
  craftLinkedSignal,
  craftSignal,
  craftWatch,
  ɵcraftDataWatch,
  ɵcraftViewWatch,
  isCraftSignal,
  untracked as craftUntracked,
  type CraftSignal,
  type CraftWritableSignal,
} from './craft-signal';

export type Signal<T> = CraftSignal<T>;
export type WritableSignal<T> = Signal<T> & CraftWritableSignal<T>;
export type Type<T> = new (...args: any[]) => T;
export type AbstractType<T> = abstract new (...args: any[]) => T;
export type ValueEqualityFn<T> = (a: T, b: T) => boolean;

/**
 * A Craft injector: it resolves providers, runs code in its context and owns
 * what it created until it is destroyed. As a value, `CraftInjector` is also
 * the token that resolves to the injector asking for it.
 */
export type CraftInjector = CraftInjectorApi;

/** Narrow injector shape for option bags that leak into the public type graph. */
export type InjectorHandle = CraftInjector;

/** Providers grouped by a `provide…` helper, accepted wherever providers are. */
export type CraftProviders = {
  ɵbrand: 'CraftProviders';
};
export type ValueProvider = {
  provide: object;
  useValue: unknown;
  multi?: boolean;
  ɵcraftCollection?: boolean;
};
export type FactoryProvider = {
  provide: object;
  useFactory: (...args: any[]) => unknown;
  deps?: unknown[];
  multi?: boolean;
  ɵcraftCollection?: boolean;
};
export type ClassProvider = {
  provide: object;
  useClass: Type<unknown>;
  deps?: unknown[];
  multi?: boolean;
  ɵcraftCollection?: boolean;
};
export type ExistingProvider = {
  provide: object;
  useExisting: object;
  multi?: boolean;
};
export type TypeProvider = Type<unknown>;
export type CraftProviderValue =
  | TypeProvider
  | ValueProvider
  | FactoryProvider
  | ClassProvider
  | ExistingProvider
  | CraftProviders
  | any[];
export type Provider = CraftProviderValue;
export type CraftApplicationConfig = {
  providers: Array<Provider | CraftProviders>;
};

export type ResourceStatus =
  | 'idle'
  | 'error'
  | 'loading'
  | 'reloading'
  | 'resolved'
  | 'local';
export type ResourceSnapshot<T> = {
  value: T;
  status: ResourceStatus;
};
export type ResourceRef<T = unknown> = {
  value: Signal<T | undefined>;
  status: Signal<ResourceStatus>;
  isLoading: Signal<boolean>;
  hasValue(): boolean;
  reload(): boolean;
  destroy(): void;
  set(value: T): void;
  update(updateFn: (value: T) => T): void;
  asReadonly(): ResourceRef<T>;
};
export type ResourceLoaderParams<P> = {
  params: NoInfer<P>;
  abortSignal: AbortSignal;
  previous: {
    status: ResourceStatus;
    value?: unknown;
  };
};
export type ResourceOptions<T, P> = {
  params?: () => P;
  loader?: (params: ResourceLoaderParams<P>) => Promise<T> | T;
  stream?: ResourceStreamingLoader<T, P>;
  defaultValue?: T;
  injector?: InjectorHandle;
  equal?: ValueEqualityFn<T>;
};
export type ResourceStreamItem<T> = { value: T } | { error: Error };
export type ResourceStreamingLoader<T, P> = (
  params: ResourceLoaderParams<P>,
) =>
  | Promise<Signal<ResourceStreamItem<T> | { value: T } | undefined>>
  | Subscribable<{ value: T } | ResourceStreamItem<T>>
  | Signal<{ value: T } | ResourceStreamItem<T> | undefined>;
export type InputSignal<T> = Signal<T>;
export type InputSignalWithTransform<T, TransformT = unknown> = Signal<T> & {
  readonly transform?: (value: TransformT) => T;
};
export type CreateComputedOptions<T> = {
  equal?: ValueEqualityFn<T>;
  debugName?: string;
};
export type CreateEffectOptions = {
  injector?: CraftInjector;
  manualCleanup?: boolean;
  debugName?: string;
};

export type ProviderToken<T> =
  | CraftToken<T>
  | Type<T>
  | AbstractType<T>
  | CraftInjectToken<T>;
export type EffectCleanupRegisterFn = (cleanup: () => void) => void;
export type EffectRef = { destroy(): void };

const rootDefaultProviders: Provider[] = [];

/**
 * A dependency key that is not a class: a token's value comes from a
 * provider, or from its default `factory` when nothing provides it.
 */
export class CraftToken<T> {
  readonly debugName: string;
  readonly ɵfactory?: () => T;
  constructor(
    description: string,
    options?: {
      providedIn?: 'root' | 'platform' | 'any' | null;
      factory?: () => T;
      multi?: boolean;
    },
  ) {
    this.debugName = description;
    if (options?.factory) {
      this.ɵfactory = options.factory;
      if (
        !options.multi &&
        (options.providedIn === 'root' || options.providedIn === undefined)
      ) {
        rootDefaultProviders.push({
          provide: this,
          useFactory: () => this.ɵfactory!(),
        });
      }
    }
  }
}

export function getCraftRootDefaultProviders(): Provider[] {
  return rootDefaultProviders;
}

type DestroyRefState = {
  callbacks: Array<() => void>;
  closed: boolean;
};
// Kept on the ref itself, outside its type: a DestroyRef stays the one-method
// shape application code may implement, and reaching its state is a property
// read instead of a weak-map lookup for every view.
const DESTROY_REF_STATE = Symbol('craft-destroy-ref-state');

function getDestroyRefState(ref: DestroyRef): DestroyRefState {
  const holder = ref as DestroyRef & { [DESTROY_REF_STATE]?: DestroyRefState };
  return (holder[DESTROY_REF_STATE] ??= { callbacks: [], closed: false });
}

export class DestroyRef {
  onDestroy(callback: () => void): () => void {
    const state = getDestroyRefState(this);
    if (state.closed) {
      callback();
      return () => undefined;
    }
    state.callbacks.push(callback);
    return () => {
      const index = state.callbacks.indexOf(callback);
      if (index >= 0) {
        state.callbacks.splice(index, 1);
      }
    };
  }
}

export function ɵdestroyCraftDestroyRef(ref: DestroyRef): void {
  const state = getDestroyRefState(ref);
  if (state.closed) {
    return;
  }
  state.closed = true;
  runCraftCleanups(state.callbacks.splice(0));
}

const INJECTOR_TOKEN = new CraftToken<CraftInjector>('CraftInjector');

export const CraftInjector = Object.assign(INJECTOR_TOKEN, {
  NULL: createCraftInjector([]),
  create(options: {
    providers: readonly unknown[];
    parent?: CraftInjector | null;
    name?: string;
  }): CraftInjector {
    const parent = options.parent ?? createCraftInjector([]);
    return createCraftChildInjector(options.providers, parent, options.name);
  },
});

export const CRAFT_DOCUMENT = new CraftToken<Document>('CRAFT_DOCUMENT', {
  factory: () => globalThis.document,
});

export const CRAFT_LOCALE_ID = new CraftToken<string>('CRAFT_LOCALE_ID', {
  factory: () => 'en-US',
});

/**
 * The application's start work: `craftAppConfig` adds one entry per app-start
 * service, {@link provideAppStart} adds a plain function.
 */
export const CRAFT_APP_START = new CraftToken<Array<() => unknown>>(
  'CRAFT_APP_START',
  { factory: () => [], multi: true },
);

/**
 * Start functions are invoked synchronously when the status is first resolved;
 * the promise only represents completion of any asynchronous results they
 * return. That keeps startup side effects observable immediately while still
 * giving hosts one completion point to await.
 */
export class AppStartStatus {
  private _done = false;
  readonly donePromise: Promise<void>;

  constructor(
    initializers: readonly (() => unknown)[],
    run: <T>(initializer: () => T) => T = (initializer) => initializer(),
  ) {
    this.donePromise = new Promise<void>((resolve, reject) => {
      try {
        const results = initializers.map((initializer) => {
          const result = run(initializer);
          // A stream-shaped result (`appStart` may return one) is awaited until
          // it completes, like a Promise.
          return isObservableLike(result) ? completionOf(result) : result;
        });
        void Promise.all(results).then(() => {
          this._done = true;
          resolve();
        }, reject);
      } catch (error) {
        reject(error);
      }
    });
  }

  get done(): boolean {
    return this._done;
  }
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof (value as PromiseLike<unknown> | null | undefined)?.then ===
    'function'
  );
}

/**
 * Completion of what the start functions returned, `undefined` when none of
 * them returned a promise or a stream: the caller can then go on synchronously.
 */
export function appStartCompletion(
  results: readonly unknown[],
): Promise<void> | undefined {
  const pending = results.flatMap((result): PromiseLike<unknown>[] =>
    isObservableLike(result)
      ? [completionOf(result)]
      : isPromiseLike(result)
        ? [result]
        : [],
  );
  return pending.length === 0
    ? undefined
    : Promise.all(pending).then(() => undefined);
}

export class CraftErrorHandler {
  handleError(error: unknown): void {
    console.error(error);
  }
}

// The library is compiled without Node types, and only this name is read.
declare const process: { env: { NODE_ENV?: string } };

let craftDevMode: boolean | undefined;

export function ɵsetCraftDevMode(isDev: boolean | undefined): void {
  craftDevMode = isDev;
}

/**
 * Whether the app runs in development. A bundler answers when it builds: it
 * replaces `process.env.NODE_ENV`, written literally here, with the mode. A
 * runtime with `process` answers itself, and an unset `NODE_ENV` is
 * development. A browser given no mode at all is production: an app shipped
 * without a bundler must not get the development checks.
 */
export function isCraftDevMode(): boolean {
  if (craftDevMode !== undefined) {
    return craftDevMode;
  }
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return false;
  }
}

/** The host element of the component being created. */
export class HostElementRef<T = HTMLElement> {
  nativeElement: T;
  constructor(nativeElement: T) {
    this.nativeElement = nativeElement;
  }
}

export class Renderer2 {
  createElement(name: string): Element {
    return globalThis.document.createElement(name);
  }
  setProperty(el: object, name: string, value: unknown): void {
    (el as Record<string, unknown>)[name] = value;
  }
  listen(
    target: EventTarget,
    event: string,
    handler: EventListener,
  ): () => void {
    target.addEventListener(event, handler);
    return () => target.removeEventListener(event, handler);
  }
}

export class EventEmitter<T> {
  private readonly listeners = new Set<(value: T) => void>();
  emit(value: T): void {
    for (const listener of this.listeners) {
      listener(value);
    }
  }
  subscribe(next: ((value: T) => void) | { next?: (value: T) => void }): {
    unsubscribe(): void;
  } {
    const listener =
      typeof next === 'function' ? next : (next.next ?? (() => undefined));
    this.listeners.add(listener);
    return {
      unsubscribe: () => {
        this.listeners.delete(listener);
      },
    };
  }
}

function isInjectorToken(token: unknown): boolean {
  return token === INJECTOR_TOKEN;
}

function isDestroyRefToken(token: unknown): boolean {
  return token === DestroyRef;
}

export function inject<T>(token: CraftToken<T>): T;
export function inject<T>(token: Type<T>): T;
export function inject<T>(token: AbstractType<T>): T;
export function inject<T>(token: ProviderToken<T>): T;
export function inject<T>(
  token: ProviderToken<T>,
  options: { optional?: false; skipSelf?: boolean },
): T;
export function inject<T>(
  token: ProviderToken<T>,
  options: { optional: true; skipSelf?: boolean },
): T | null;
export function inject<T>(
  token: ProviderToken<T>,
  options?: { optional?: boolean; skipSelf?: boolean },
): T | null {
  let injector: CraftInjector = getCurrentCraftInjector();
  if (options?.skipSelf) {
    const parent = injector.ɵparent;
    if (!parent) {
      if (options.optional) {
        return null;
      }
      throw new Error(`No provider for Craft token "${String(token)}".`);
    }
    injector = parent;
  }
  if (isInjectorToken(token)) {
    return injector as T;
  }
  if (isDestroyRefToken(token)) {
    const fromInjector = injector.getOptional(DestroyRef);
    if (fromInjector) {
      return fromInjector as T;
    }
    const attached = attachedDestroyRef(injector);
    if (attached) {
      return attached as T;
    }
    if (options?.optional) {
      return null;
    }
    throw new Error('No provider for Craft token "DestroyRef".');
  }
  if (options?.optional) {
    return injector.getOptional(token as object) as T | null;
  }
  return injector.get(token as object) as T;
}

export function assertInCraftContext(
  _fn?: (...args: never[]) => unknown,
): void {
  inject(CraftInjector);
}

/** Runs `fn` in the context of `injector`, where `yield*` and `inject` resolve. */
export function runInCraftContext<T>(injector: CraftInjector, fn: () => T): T {
  return injector.run(fn);
}

function flattenProviders(providers: readonly unknown[]): Array<{
  provide: object;
  useValue?: unknown;
  useFactory?: (...args: any[]) => unknown;
  useExisting?: object;
  useClass?: Type<unknown>;
  deps?: unknown[];
  multi?: boolean;
  ɵcraftCollection?: boolean;
}> {
  const flattened: Array<{
    provide: object;
    useValue?: unknown;
    useFactory?: (...args: any[]) => unknown;
    useExisting?: object;
    useClass?: Type<unknown>;
    deps?: unknown[];
    multi?: boolean;
    ɵcraftCollection?: boolean;
  }> = [];
  for (const provider of providers) {
    if (Array.isArray(provider)) {
      flattened.push(...flattenProviders(provider));
      continue;
    }
    if (
      typeof provider === 'object' &&
      provider !== null &&
      'ɵproviders' in provider &&
      Array.isArray((provider as { ɵproviders?: unknown[] }).ɵproviders)
    ) {
      flattened.push(
        ...flattenProviders((provider as { ɵproviders: unknown[] }).ɵproviders),
      );
      continue;
    }
    if (
      typeof provider === 'object' &&
      provider !== null &&
      'provide' in provider
    ) {
      flattened.push(
        provider as {
          provide: object;
          useValue?: unknown;
          useFactory?: (...args: any[]) => unknown;
          useExisting?: object;
          useClass?: Type<unknown>;
          deps?: unknown[];
          multi?: boolean;
          ɵcraftCollection?: boolean;
        },
      );
    }
  }
  return flattened;
}

export function toCraftProviders(
  providers: readonly unknown[],
): CraftProvider[] {
  return flattenProviders(providers).map((provider) => {
    const token = provider.provide;
    const multi = provider.multi === true;
    const collection = provider.ɵcraftCollection === true;
    if ('useValue' in provider) {
      return { token, useValue: provider.useValue, multi, collection };
    }
    if (provider.useExisting) {
      const existing = provider.useExisting;
      return {
        token,
        multi,
        collection,
        useFactory: (injector) => injector.get(existing),
      };
    }
    if (provider.useClass) {
      const type = provider.useClass;
      return {
        token,
        multi,
        collection,
        useFactory: (injector) =>
          injector.run(() => new (type as new () => unknown)()),
      };
    }
    const factory = provider.useFactory ?? (() => undefined);
    const deps = provider.deps ?? [];
    return {
      token,
      multi,
      collection,
      useFactory: (injector) =>
        injector.run(() =>
          factory(...deps.map((dep) => injector.get(dep as object))),
        ),
    };
  });
}

// Declarations every child injector carries. Each factory builds its
// value from the injector that resolves it, and records, results and caches
// stay per injector, so the declarations themselves can be shared.
const STANDARD_ENVIRONMENT_PROVIDERS: readonly CraftProvider[] = [
  {
    token: INJECTOR_TOKEN,
    useFactory: (injector) => injector,
    ɵtransient: true,
  },
  {
    token: AppStartStatus,
    useFactory: (injector) =>
      new AppStartStatus(injector.get(CRAFT_APP_START, []), (fn) =>
        injector.run(fn),
      ),
  },
];

/**
 * A child of `parent` holding `providers`, with its own `DestroyRef`: the
 * application, test and component roots are created this way.
 */
export function createCraftChildInjector(
  providers: readonly unknown[],
  parent: CraftInjector,
  _debugName?: string,
): CraftInjector {
  const destroyRef = new DestroyRef();
  const child = parent.createChild([
    { token: DestroyRef, useValue: destroyRef },
    ...STANDARD_ENVIRONMENT_PROVIDERS,
    ...toCraftProviders(providers),
  ]);
  Object.assign(child, { ɵdestroyRef: destroyRef });
  (
    child as CraftInjector & { ɵonDestroy?: (callback: () => void) => void }
  ).ɵonDestroy?.(() => ɵdestroyCraftDestroyRef(destroyRef));
  return child;
}

/** What a native injector offers to hold a `DestroyRef` it creates late. */
type DestroyRefHolder = CraftInjector & {
  ɵdestroyRef?: DestroyRef;
  readonly ɵdefersDestroyRef?: boolean;
  readonly ɵreleasing?: boolean;
  ɵdeferDestroyRef?(): void;
  ɵonDestroyFirst?(callback: () => void): void;
};

/**
 * The DestroyRef attached to `injector`, if it has one. A prepared child
 * injector creates it here, the first time it is asked for.
 */
function attachedDestroyRef(injector: CraftInjector): DestroyRef | undefined {
  const holder = injector as DestroyRefHolder;
  const attached = holder.ɵdestroyRef;
  if (attached || !holder.ɵdefersDestroyRef) return attached;
  const destroyRef = new DestroyRef();
  holder.ɵdestroyRef = destroyRef;
  // Its callbacks come before the injector's own; once those are running, it
  // is closed.
  if (holder.ɵreleasing) ɵdestroyCraftDestroyRef(destroyRef);
  else {
    holder.ɵonDestroyFirst!(() => ɵdestroyCraftDestroyRef(destroyRef));
  }
  return destroyRef;
}

// The DestroyRef of a prepared child injector is the one attached to
// it: the declaration is shared, the value is not.
const ATTACHED_DESTROY_REF: CraftProvider = {
  token: DestroyRef,
  useFactory: attachedDestroyRef,
  ɵtransient: true,
};

/**
 * The providers of a child injector, prepared once for every injector
 * {@link ɵcreatePreparedChildInjector} creates from them. The providers
 * must hold nothing that belongs to one injector: what differs from one to
 * the next is attached to it and read through {@link ɵinjectorInstance}.
 */
export function ɵprepareChildInjectorProviders(
  providers: readonly unknown[],
  // Taken as they are: `toCraftProviders` keeps only what a `Provider` says.
  craftProviders: readonly CraftProvider[] = [],
): ɵCraftProviderSet {
  return ɵprepareCraftProviders([
    ATTACHED_DESTROY_REF,
    ...STANDARD_ENVIRONMENT_PROVIDERS,
    ...toCraftProviders(providers),
    ...craftProviders,
  ]);
}

/**
 * {@link createCraftChildInjector} from prepared providers. `instance` is
 * what the creator attaches to this injector for its providers to read.
 */
export function ɵcreatePreparedChildInjector(
  prepared: ɵCraftProviderSet,
  parent: CraftInjector,
  instance?: unknown,
): CraftInjector {
  const child = ɵcreateChildFromProviderSet(
    parent,
    prepared,
  ) as DestroyRefHolder & {
    ɵinstance?: unknown;
    ɵonDestroy?: (callback: () => void) => void;
  };
  child.ɵinstance = instance;
  if (child.ɵdeferDestroyRef) {
    child.ɵdeferDestroyRef();
  } else {
    const destroyRef = new DestroyRef();
    child.ɵdestroyRef = destroyRef;
    child.ɵonDestroy?.(() => ɵdestroyCraftDestroyRef(destroyRef));
  }
  return child;
}

/** `prepared` with `providers` of one injector added to them. */
export function ɵextendChildInjectorProviders(
  prepared: ɵCraftProviderSet,
  providers: readonly unknown[],
): ɵCraftProviderSet {
  return ɵextendCraftProviders(prepared, toCraftProviders(providers));
}

/**
 * Whether `injector` is destroyed with the `DestroyRef` that `ambient` answers:
 * that ref is the one attached to an injector above `injector`, which destroys
 * its children before it calls the ref. Registering the destruction of a child
 * of `injector` on it would then be done twice. An owner that closes that ref
 * before it destroys itself is the exception: the order then comes from the ref.
 */
export function ɵendsWithDestroyRefOf(
  ambient: CraftInjector,
  injector: CraftInjector,
): boolean {
  type Declaring = DestroyRefHolder & {
    ɵdeclared?(token: object): CraftProvider | undefined;
    ɵclosesDestroyRefFirst?: true;
  };
  let owner: Declaring | null | undefined = ambient;
  let declared: CraftProvider | undefined;
  while (owner) {
    // Not a native injector: nothing says what it does of its children.
    if (!owner.ɵdeclared) return false;
    declared = owner.ɵdeclared(DestroyRef);
    if (declared) break;
    owner = owner.ɵparent;
  }
  if (!owner || !declared || owner.ɵclosesDestroyRefFirst) return false;
  const attached =
    declared === ATTACHED_DESTROY_REF ||
    ('useValue' in declared && declared.useValue === owner.ɵdestroyRef);
  if (!attached) return false;
  let current: Declaring | null | undefined = injector;
  while (current && current !== owner) {
    if (!current.ɵdeclared) return false;
    current = current.ɵparent;
  }
  return current === owner;
}

/** What the creator of `injector` attached to it, if anything. */
export function ɵinjectorInstance(injector: CraftInjector): unknown {
  return (injector as CraftInjector & { ɵinstance?: unknown }).ɵinstance;
}

/**
 * Runs `fn` when the application starts, before it renders. The application
 * waits for a returned promise or stream to settle. The returned value only
 * serves that wait: a returned function is never called, so clean up through
 * `inject(DestroyRef).onDestroy(...)`. A service that owns its
 * start work declares it with `onAppStart` instead.
 */
export function provideAppStart(fn: () => unknown): Provider {
  return { provide: CRAFT_APP_START, useValue: fn, multi: true };
}

export const ɵCRAFT_INJECTOR_SCOPE = new CraftToken<string>(
  'CRAFT_INJECTOR_SCOPE',
  {
    factory: () => 'root',
  },
);

export const ɵEffectScheduler = new CraftToken<{ flush(): void }>(
  'EffectScheduler',
  {
    factory: () => ({
      flush(): void {
        // alien-signals flushes synchronously.
      },
    }),
  },
);

export function signal<T>(
  initial: T,
  options?: { equal?: ValueEqualityFn<T>; debugName?: string },
): CraftWritableSignal<T> {
  return craftSignal(initial, options);
}

export function computed<T>(
  compute: () => T,
  options?: CreateComputedOptions<T>,
): CraftSignal<T> {
  return options ? craftComputed(compute, options) : craftComputed(compute);
}

type LinkedPrevious<Source, T> = {
  source: Source;
  value: T;
};

export function linkedSignal<T>(source: () => T): CraftWritableSignal<T>;
export function linkedSignal<T>(
  source: () => T,
  options: { equal?: ValueEqualityFn<T>; debugName?: string },
): CraftWritableSignal<T>;
export function linkedSignal<Source, T>(options: {
  source: () => Source;
  computation: (source: Source, previous?: LinkedPrevious<Source, T>) => T;
  equal?: ValueEqualityFn<T>;
  debugName?: string;
  injector?: CraftInjector;
}): CraftWritableSignal<T>;
export function linkedSignal<T>(
  sourceOrOptions:
    | (() => T)
    | {
        source: () => unknown;
        computation: (
          source: unknown,
          previous?: LinkedPrevious<unknown, T>,
        ) => T;
        equal?: ValueEqualityFn<T>;
        debugName?: string;
        injector?: CraftInjector;
      },
  options?: { equal?: ValueEqualityFn<T>; debugName?: string },
): CraftWritableSignal<T> {
  if (typeof sourceOrOptions === 'function') {
    return craftLinkedSignal({
      source: sourceOrOptions,
      computation: sourceOrOptions,
      equal: options?.equal,
      debugName: options?.debugName,
    });
  }
  let previous: LinkedPrevious<unknown, T> | undefined;
  return craftLinkedSignal({
    source: sourceOrOptions.source,
    computation: () => {
      const source = sourceOrOptions.source();
      const value = sourceOrOptions.computation(source, previous);
      previous = { source, value };
      return value;
    },
    equal: sourceOrOptions.equal,
    debugName: sourceOrOptions.debugName,
  });
}

function bindWatchToDestroyRef(
  watch: { destroy(): void },
  options?: CreateEffectOptions,
): void {
  if (options?.manualCleanup) {
    return;
  }
  let destroyRef: DestroyRef | null = null;
  try {
    destroyRef = inject(DestroyRef, { optional: true });
  } catch {
    destroyRef = null;
  }
  destroyRef?.onDestroy(() => watch.destroy());
}

function ambientInjector(): CraftInjector | undefined {
  try {
    return inject(CraftInjector);
  } catch {
    return undefined;
  }
}

/**
 * An effect of application code: suspended with the kept view it is created
 * in, if any.
 */
export function effect(
  fn: (onCleanup: EffectCleanupRegisterFn) => void,
  options?: CreateEffectOptions,
): EffectRef {
  return ownedEffect(ɵcraftViewWatch, fn, options);
}

/**
 * An {@link effect} a primitive creates for its own data (a load, a cache, a
 * persistence, a reaction to a source). It is not work of the view it happens
 * to be created in: it keeps running while that view is kept in reserve. In a
 * reserve, it still runs after what guards the view (see `ɵcraftDataWatch`).
 */
export function ɵdataEffect(
  fn: (onCleanup: EffectCleanupRegisterFn) => void,
  options?: CreateEffectOptions,
): EffectRef {
  return ownedEffect(ɵcraftDataWatch, fn, options);
}

function ownedEffect(
  start: typeof craftWatch,
  fn: (onCleanup: EffectCleanupRegisterFn) => void,
  options?: CreateEffectOptions,
): EffectRef {
  const owner =
    (options?.injector as CraftInjector | undefined) ?? ambientInjector();
  const run = () => {
    // The kernel re-runs the body from the write that invalidated it, in the
    // writer's injection context or in none: each run opens the owner's.
    const watch = start(() => {
      const cleanups: Array<() => void> = [];
      const pass = () =>
        fn((cleanup) => {
          cleanups.push(cleanup);
        });
      if (owner) owner.run(pass);
      else pass();
      return () => {
        const clean = () => runCraftCleanups(cleanups.splice(0));
        if (owner && cleanups.length) owner.run(clean);
        else clean();
      };
    }, options);
    bindWatchToDestroyRef(watch, options);
    return watch;
  };
  const injector = options?.injector as CraftInjector | undefined;
  return injector ? injector.run(run) : run();
}

export function untracked<T>(fn: () => T): T {
  return craftUntracked(fn);
}

export function batch<T>(fn: () => T): T {
  return craftBatch(fn);
}

export function isSignal(value: unknown): value is Signal<unknown> {
  return isCraftSignal(value);
}

export function isWritableSignal(
  value: unknown,
): value is WritableSignal<unknown> {
  return (
    isSignal(value) && typeof (value as { set?: unknown }).set === 'function'
  );
}
