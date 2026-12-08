import type {
  PrimitiveMethodRuntimeContext,
  PrimitiveMethodRuntimeKind,
} from './primitive-method-runtime-context';
import type {
  PrimitiveResourceRuntimeContext,
  PrimitiveResourceRuntimeKind,
} from './primitive-resource-runtime-context';
import { ɵregisterCraftMcpBridgeMethod } from './dev-tools-bridge-methods';

/**
 * The function registry of a development tab: every Craft method and primitive
 * value the app ran, by host key (`hostName <= ancestry`), so an AI can list,
 * call, read, write and override them over the MCP bridge (`registry/*`).
 */
export type CraftFunctionRegistryEntry = Readonly<{
  key: string;
  hostName: string;
  ancestry: readonly string[];
  capabilities: readonly string[];
  overrideActive: boolean;
}>;

export type CraftFunctionRegistryEntryDetails = CraftFunctionRegistryEntry &
  Readonly<{
    originalSource?: string;
    primitive?: Readonly<{
      kind: PrimitiveResourceRuntimeKind;
      grouped: boolean;
      ids: readonly string[];
    }>;
    override?: Readonly<{ source: string; installedAt: string }>;
  }>;

export type CraftFunctionRegistryLog = Readonly<{
  id: number;
  timestamp: string;
  event:
    | 'registered'
    | 'removed'
    | 'call-started'
    | 'call-succeeded'
    | 'call-failed'
    | 'override-installed'
    | 'override-removed'
    | 'override-succeeded'
    | 'override-failed'
    | 'primitive-read'
    | 'primitive-mutated'
    | 'primitive-failed'
    | 'bridge';
  key?: string;
  message: string;
}>;

export type CraftOverrideExecution =
  | Readonly<{ matched: false }>
  | Readonly<{ matched: true; result: unknown }>;

type FunctionRef = (...args: unknown[]) => unknown;
type RuntimeOverride = (context: Readonly<Record<string, unknown>>) => unknown;

export type CraftFunctionRegistry = Readonly<{
  entries(): readonly CraftFunctionRegistryEntry[];
  logs(): readonly CraftFunctionRegistryLog[];
  register(
    hostName: string,
    ancestry: readonly string[],
    functionRef: FunctionRef,
    runtimeContext?: PrimitiveMethodRuntimeContext,
  ): () => void;
  registerResource(
    hostName: string,
    ancestry: readonly string[],
    resourceContext: PrimitiveResourceRuntimeContext,
  ): () => void;
  get(key: string): CraftFunctionRegistryEntryDetails | undefined;
  invoke(key: string, args?: readonly unknown[]): unknown;
  resourceGet(
    key: string,
    id?: string,
    kind?: PrimitiveResourceRuntimeKind,
  ): unknown;
  resourceSet(
    key: string,
    value: unknown,
    id?: string,
    kind?: PrimitiveResourceRuntimeKind,
  ): unknown;
  resourceUpdate(
    key: string,
    source: string,
    id?: string,
    kind?: PrimitiveResourceRuntimeKind,
  ): unknown;
  resourcePatch(
    key: string,
    source: string,
    id?: string,
    kind?: PrimitiveResourceRuntimeKind,
  ): unknown;
  override(key: string, source: string): CraftFunctionRegistryEntryDetails;
  restore(key: string): CraftFunctionRegistryEntryDetails | undefined;
  executeOverride(
    key: string,
    args: readonly unknown[],
    runtimeContext?: PrimitiveMethodRuntimeContext,
  ): CraftOverrideExecution;
  logBridge(message: string): void;
  /** Called after every change of entries or logs; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}>;

/** What answers `registry/*`: a core registry, or one an app built itself. */
export type CraftRegistryRequestTarget = Pick<
  CraftFunctionRegistry,
  | 'get'
  | 'invoke'
  | 'resourceGet'
  | 'resourceSet'
  | 'resourceUpdate'
  | 'resourcePatch'
  | 'override'
  | 'restore'
> &
  Readonly<{
    entries(): readonly unknown[];
    logs(): readonly Readonly<{ id: number }>[];
  }>;

export const CRAFT_REGISTRY_BRIDGE_METHODS = [
  'registry/list',
  'registry/get',
  'registry/call',
  'registry/resource/get',
  'registry/resource/set',
  'registry/resource/update',
  'registry/resource/patch',
  'registry/override',
  'registry/restore',
  'registry/logs',
] as const;

export type CraftRegistryBridgeMethod =
  (typeof CRAFT_REGISTRY_BRIDGE_METHODS)[number];

const RUNTIME_OPERATIONS = ['get', 'set', 'update', 'patch'] as const;
const MAX_LOG_ENTRIES = 500;
const MAX_SOURCE_LENGTH = 20_000;

type InternalEntry = Readonly<{
  key: string;
  hostName: string;
  ancestry: readonly string[];
  functionRef: FunctionRef;
  runtimeContext?: PrimitiveMethodRuntimeContext;
  resourceContext?: PrimitiveResourceRuntimeContext;
}>;

type InternalOverride = Readonly<{
  source: string;
  installedAt: string;
  functionRef: RuntimeOverride;
}>;

export function ɵbuildCraftFunctionRegistryKey(
  hostName: string,
  ancestry: readonly string[],
): string {
  return ancestry.length === 0
    ? hostName
    : `${hostName} <= ${ancestry.join(' > ')}`;
}

export function ɵcreateCraftFunctionRegistry(): CraftFunctionRegistry {
  const internalEntries = new Map<string, InternalEntry>();
  const overrides = new Map<string, InternalOverride>();
  const listeners = new Set<() => void>();
  let publicEntries: readonly CraftFunctionRegistryEntry[] = [];
  let publicLogs: readonly CraftFunctionRegistryLog[] = [];
  let nextLogId = 1;

  const notify = (): void => {
    for (const listener of listeners) listener();
  };
  const appendLog = (
    event: CraftFunctionRegistryLog['event'],
    message: string,
    key?: string,
  ): void => {
    publicLogs = [
      ...publicLogs,
      {
        id: nextLogId++,
        timestamp: new Date().toISOString(),
        event,
        message,
        ...(key === undefined ? {} : { key }),
      },
    ].slice(-MAX_LOG_ENTRIES);
    notify();
  };

  const toPublicEntry = (entry: InternalEntry): CraftFunctionRegistryEntry => {
    const methodKind = entry.runtimeContext?.kind;
    const resourceKind = entry.resourceContext?.kind;
    return {
      key: entry.key,
      hostName: entry.hostName,
      ancestry: entry.ancestry,
      capabilities: [
        ...new Set([
          ...(methodKind === undefined ? [] : operationsOf(methodKind)),
          ...(resourceKind === undefined
            ? []
            : [
                ...operationsOf(resourceKind),
                ...(entry.resourceContext?.grouped
                  ? [`${resourceKind}.ids`, `${resourceKind}.select`]
                  : []),
              ]),
        ]),
      ],
      overrideActive: overrides.has(entry.key),
    };
  };

  const toDetails = (
    entry: InternalEntry,
  ): CraftFunctionRegistryEntryDetails => {
    const override = overrides.get(entry.key);
    return {
      ...toPublicEntry(entry),
      ...(entry.runtimeContext === undefined
        ? {}
        : { originalSource: entry.runtimeContext.originalSource }),
      ...(entry.resourceContext === undefined
        ? {}
        : {
            primitive: {
              kind: entry.resourceContext.kind,
              grouped: entry.resourceContext.grouped,
              ids: entry.resourceContext.ids(),
            },
          }),
      ...(override === undefined
        ? {}
        : {
            override: {
              source: override.source,
              installedAt: override.installedAt,
            },
          }),
    };
  };

  const publishEntries = (): void => {
    publicEntries = Array.from(internalEntries.values(), toPublicEntry);
    notify();
  };

  const add = (entry: InternalEntry, label: string): (() => void) => {
    internalEntries.set(entry.key, entry);
    publishEntries();
    appendLog('registered', `Registered ${label}${entry.key}`, entry.key);
    return () => {
      if (internalEntries.get(entry.key) !== entry) return;
      internalEntries.delete(entry.key);
      publishEntries();
      appendLog('removed', `Removed ${label}${entry.key}`, entry.key);
    };
  };

  const requireResource = (
    key: string,
    expectedKind: PrimitiveResourceRuntimeKind | undefined,
  ): PrimitiveResourceRuntimeContext => {
    const resource = requireEntry(internalEntries, key).resourceContext;
    if (resource === undefined)
      throw new Error(
        `Registry entry "${key}" does not expose primitive value capabilities`,
      );
    if (expectedKind !== undefined && resource.kind !== expectedKind)
      throw new Error(
        `Registry entry "${key}" exposes ${resource.kind} capabilities, not ${expectedKind}`,
      );
    return resource;
  };

  /** Runs one direct primitive value operation and logs its outcome. */
  const onResource = (
    key: string,
    operation: (typeof RUNTIME_OPERATIONS)[number],
    id: string | undefined,
    run: () => unknown,
  ): unknown => {
    try {
      const result = run();
      const success = `Primitive value ${operation} succeeded for ${target(key, id)}`;
      if (operation === 'get') {
        appendLog('primitive-read', success, key);
        return result;
      }
      appendLog('primitive-mutated', success, key);
      publishEntries();
      return result;
    } catch (error) {
      appendLog(
        'primitive-failed',
        `Primitive value ${operation} failed for ${target(key, id)}: ${messageOf(error)}`,
        key,
      );
      throw error;
    }
  };

  const observe = (
    result: unknown,
    succeeded: () => void,
    failed: (error: unknown) => void,
  ): unknown => {
    if (!isPromiseLike(result)) {
      succeeded();
      return result;
    }
    return result.then(
      (value) => {
        succeeded();
        return value;
      },
      (error: unknown) => {
        failed(error);
        throw error;
      },
    );
  };

  return {
    entries: () => publicEntries,
    logs: () => publicLogs,

    register(hostName, ancestry, functionRef, runtimeContext) {
      return add(
        {
          key: ɵbuildCraftFunctionRegistryKey(hostName, ancestry),
          hostName,
          ancestry: [...ancestry],
          functionRef,
          ...(runtimeContext === undefined ? {} : { runtimeContext }),
        },
        '',
      );
    },

    registerResource(hostName, ancestry, resourceContext) {
      return add(
        {
          key: ɵbuildCraftFunctionRegistryKey(hostName, ancestry),
          hostName,
          ancestry: [...ancestry],
          functionRef: () => resourceContext.get(),
          resourceContext,
        },
        'primitive value ',
      );
    },

    get(key) {
      const entry = internalEntries.get(key);
      return entry === undefined ? undefined : toDetails(entry);
    },

    invoke(key, args = []) {
      const entry = internalEntries.get(key);
      if (entry === undefined) {
        const message = `Registry entry "${key}" is not available`;
        appendLog('call-failed', message, key);
        throw new Error(message);
      }
      const failed = (error: unknown) =>
        appendLog(
          'call-failed',
          `Call to ${key} failed: ${messageOf(error)}`,
          key,
        );
      appendLog('call-started', `Calling ${key}`, key);
      try {
        return observe(
          entry.functionRef(...args),
          () => appendLog('call-succeeded', `Called ${key}`, key),
          failed,
        );
      } catch (error) {
        failed(error);
        throw error;
      }
    },

    resourceGet(key, id, kind) {
      const resource = requireResource(key, kind);
      return onResource(key, 'get', id, () => resource.get(id));
    },

    resourceSet(key, value, id, kind) {
      const resource = requireResource(key, kind);
      return onResource(key, 'set', id, () => {
        resource.set(value, id);
        return resource.get(id);
      });
    },

    resourceUpdate(key, source, id, kind) {
      const resource = requireResource(key, kind);
      const updater = compileResourceUpdater(source, 'update');
      return onResource(key, 'update', id, () => {
        resource.update(updater, id);
        return resource.get(id);
      });
    },

    resourcePatch(key, source, id, kind) {
      const resource = requireResource(key, kind);
      const updater = compileResourceUpdater(source, 'patch') as (
        current: unknown,
      ) => object;
      return onResource(key, 'patch', id, () => {
        resource.patch(updater, id);
        return resource.get(id);
      });
    },

    override(key, source) {
      const entry = requireEntry(internalEntries, key);
      if (entry.runtimeContext === undefined)
        throw new Error(
          `Registry entry "${key}" does not expose primitive runtime capabilities`,
        );
      const functionRef = compile(
        source,
        'Invalid override source',
        'Override source must evaluate to a function',
        'Override source must not be empty',
      );
      overrides.set(key, {
        source,
        installedAt: new Date().toISOString(),
        functionRef: functionRef as RuntimeOverride,
      });
      publishEntries();
      appendLog('override-installed', `Override installed for ${key}`, key);
      return toDetails(entry);
    },

    restore(key) {
      if (!overrides.delete(key))
        throw new Error(`Registry entry "${key}" has no active override`);
      publishEntries();
      appendLog('override-removed', `Override removed for ${key}`, key);
      const entry = internalEntries.get(key);
      return entry === undefined ? undefined : toDetails(entry);
    },

    executeOverride(key, args, runtimeContext) {
      const override = overrides.get(key);
      if (override === undefined) return { matched: false };
      const failed = (error: unknown) =>
        appendLog(
          'override-failed',
          `Override for ${key} failed: ${messageOf(error)}`,
          key,
        );
      if (runtimeContext === undefined) {
        const error = new Error(
          `Registry entry "${key}" lost its primitive runtime capabilities`,
        );
        failed(error);
        throw error;
      }
      const primitive = Object.freeze({
        get: () => runtimeContext.get(),
        set: (value: unknown) => runtimeContext.set(value),
        update: (updater: (current: unknown) => unknown) =>
          runtimeContext.update(updater),
        patch: (updater: (current: unknown) => object) =>
          runtimeContext.patch(updater),
      });
      const context = Object.freeze({
        args: Object.freeze([...args]),
        [runtimeContext.kind]: primitive,
      });
      try {
        return {
          matched: true,
          result: observe(
            override.functionRef(context),
            () =>
              appendLog(
                'override-succeeded',
                `Override called for ${key}`,
                key,
              ),
            failed,
          ),
        };
      } catch (error) {
        failed(error);
        throw error;
      }
    },

    logBridge(message) {
      appendLog('bridge', message);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * Answers one `registry/*` request from `registry`; throws what the broker
 * relays as the error of the call.
 */
export function ɵanswerCraftRegistryRequest(
  registry: CraftRegistryRequestTarget,
  method: CraftRegistryBridgeMethod,
  params: Readonly<Record<string, unknown>>,
): unknown {
  switch (method) {
    case 'registry/list':
      return registry.entries();
    case 'registry/get': {
      const key = requiredString(params, 'key');
      const entry = registry.get(key);
      if (entry === undefined)
        throw new Error(`Registry entry "${key}" is not available`);
      return entry;
    }
    case 'registry/call': {
      const key = requiredString(params, 'key');
      const args = params['args'];
      if (args !== undefined && !Array.isArray(args))
        throw new Error('registry/call params.args must be an array');
      return registry.invoke(key, args);
    }
    case 'registry/resource/get':
      return registry.resourceGet(
        requiredString(params, 'key'),
        optionalString(params, 'id'),
        optionalResourceKind(params),
      );
    case 'registry/resource/set': {
      const key = requiredString(params, 'key');
      const id = optionalString(params, 'id');
      const kind = optionalResourceKind(params);
      if (!Object.prototype.hasOwnProperty.call(params, 'value'))
        throw new Error('registry/resource/set params.value is required');
      return registry.resourceSet(key, params['value'], id, kind);
    }
    case 'registry/resource/update':
    case 'registry/resource/patch': {
      const key = requiredString(params, 'key');
      const id = optionalString(params, 'id');
      const kind = optionalResourceKind(params);
      const source = requiredSource(params, method);
      return method === 'registry/resource/update'
        ? registry.resourceUpdate(key, source, id, kind)
        : registry.resourcePatch(key, source, id, kind);
    }
    case 'registry/override':
      return registry.override(
        requiredString(params, 'key'),
        requiredSource(params, method),
      );
    case 'registry/restore':
      return registry.restore(requiredString(params, 'key'));
    case 'registry/logs': {
      const sinceId = params['sinceId'];
      if (sinceId !== undefined && typeof sinceId !== 'number')
        throw new Error('registry/logs params.sinceId must be a number');
      return registry
        .logs()
        .filter((entry) => sinceId === undefined || entry.id > sinceId);
    }
  }
}

export function ɵisCraftRegistryBridgeMethod(
  value: unknown,
): value is CraftRegistryBridgeMethod {
  return (CRAFT_REGISTRY_BRIDGE_METHODS as readonly unknown[]).includes(value);
}

/** Answers every `registry/*` method of the bridge from `registry`. */
export function ɵregisterCraftRegistryBridgeMethods(
  registry: CraftRegistryRequestTarget,
): () => void {
  const unregister = CRAFT_REGISTRY_BRIDGE_METHODS.map((method) =>
    ɵregisterCraftMcpBridgeMethod(method, (params) =>
      ɵanswerCraftRegistryRequest(registry, method, params),
    ),
  );
  return () => {
    for (const remove of unregister) remove();
  };
}

function operationsOf(kind: PrimitiveMethodRuntimeKind): string[] {
  return RUNTIME_OPERATIONS.map((operation) => `${kind}.${operation}`);
}

function requireEntry(
  entries: ReadonlyMap<string, InternalEntry>,
  key: string,
): InternalEntry {
  const entry = entries.get(key);
  if (entry === undefined)
    throw new Error(`Registry entry "${key}" is not available`);
  return entry;
}

function compileResourceUpdater(
  source: string,
  operation: 'update' | 'patch',
): (current: unknown) => unknown {
  return compile(
    source,
    `Invalid primitive value ${operation} source`,
    `Primitive value ${operation} source must evaluate to a function`,
    `registry.${operation} params.source must not be empty`,
  ) as (current: unknown) => unknown;
}

function compile(
  source: string,
  invalid: string,
  notAFunction: string,
  empty: string,
): (...args: never[]) => unknown {
  if (source.trim().length === 0) throw new Error(empty);
  let candidate: unknown;
  try {
    // Development-only dynamic code path: the agent on the bridge wrote it.
    // eslint-disable-next-line craft-ts/no-unsafe-html -- Runtime registry overrides and updates are intentionally evaluated in this development-only tool. craft-security-ignore CRAFT_SECURITY_DYNAMIC_CODE
    candidate = new Function(`"use strict"; return (${source});`)();
  } catch (error) {
    throw new Error(`${invalid}: ${messageOf(error)}`);
  }
  if (typeof candidate !== 'function') throw new Error(notAFunction);
  return candidate as (...args: never[]) => unknown;
}

function requiredString(
  params: Readonly<Record<string, unknown>>,
  name: string,
): string {
  const value = params[name];
  if (typeof value !== 'string' || value.length === 0)
    throw new Error(`params.${name} must be a non-empty string`);
  return value;
}

function requiredSource(
  params: Readonly<Record<string, unknown>>,
  method: CraftRegistryBridgeMethod,
): string {
  const source = requiredString(params, 'source');
  if (source.length > MAX_SOURCE_LENGTH)
    throw new Error(
      `${method} params.source exceeds ${MAX_SOURCE_LENGTH} characters`,
    );
  return source;
}

function optionalString(
  params: Readonly<Record<string, unknown>>,
  name: string,
): string | undefined {
  const value = params[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length === 0)
    throw new Error(`params.${name} must be a non-empty string when provided`);
  return value;
}

function optionalResourceKind(
  params: Readonly<Record<string, unknown>>,
): PrimitiveResourceRuntimeKind | undefined {
  const value = params['kind'];
  if (value === undefined) return undefined;
  if (
    value !== 'query' &&
    value !== 'asyncProcess' &&
    value !== 'mutation' &&
    value !== 'queryParams'
  )
    throw new Error(
      'params.kind must be query, asyncProcess, mutation or queryParams when provided',
    );
  return value;
}

function target(key: string, id: string | undefined): string {
  return id === undefined ? key : `${key}#${id}`;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
