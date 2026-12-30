import type { CraftExceptionMarker } from './craft-primitive-registry';
import type { ResourceExceptionReplay } from './resource-exception-replay';
import {
  inject,
  untracked,
  type Provider,
  type Signal,
} from './host/craft-compat';
import { ɵcraftValueService } from './craft-service';
import { ɵregisterCraftPrimitive } from './craft-primitive-registry';
import type { ResourceAttemptEvents } from './resource-attempt-events';

export type PrimitiveResourceRuntimeKind =
  | 'query'
  | 'asyncProcess'
  | 'mutation'
  | 'queryParams';

export type PrimitiveResourceRuntimeContext<
  Kind extends PrimitiveResourceRuntimeKind = PrimitiveResourceRuntimeKind,
> = Readonly<{
  kind: Kind;
  grouped: boolean;
  ids(): readonly string[];
  get(id?: string): unknown;
  set(value: unknown, id?: string): unknown;
  update(updater: (current: unknown) => unknown, id?: string): unknown;
  patch(updater: (current: unknown) => object, id?: string): unknown;
  /** Re-runs the loader from the params in force. */
  reload?(): boolean;
  /**
   * Puts back a value the resource had produced itself. Unlike `set`, which
   * marks the resource local and detaches it from its loader, a restored value
   * settles as resolved.
   */
  restore?(value: unknown, id?: string): unknown;
  /** Restores a loader failure without rerunning the loader. */
  restoreError?(error: unknown, id?: string): unknown;
  /** Restores a recorded Craft exception without rerunning the loader. */
  restoreException?(marker: CraftExceptionMarker): void;
  status?(id?: string): string;
  error?(id?: string): unknown;
  /** The Craft exception the resource currently ends in, if any. */
  exception?(): unknown;
}>;

export type PrimitiveResourceRuntimeObserver = (
  context: PrimitiveResourceRuntimeContext,
) => void;

type WritableResourceTarget = Readonly<{
  state: Signal<unknown>;
  set(value: unknown): unknown;
  update(updater: (current: unknown) => unknown): unknown;
  reload?(): boolean;
  restore?(value: unknown): unknown;
  restoreError?(error: unknown): unknown;
  status?: Signal<string>;
  error?: Signal<unknown>;
}>;

type ResourceByIdTarget = Readonly<{
  state: Signal<unknown>;
  set(value: unknown): unknown;
  update(updater: (current: unknown) => unknown): unknown;
  addById(id: string, options?: Readonly<{ defaultValue?: unknown }>): unknown;
  select?(id: string): WritableResourceTarget | undefined;
}> &
  (() => Record<string, WritableResourceTarget | undefined>);

const primitiveResourceObserverService = ɵcraftValueService(
  {
    name: 'PrimitiveResourceRuntimeObservers',
    providedIn: 'toProvide',
    collection: true,
  },
  (inputs: { $provided?: PrimitiveResourceRuntimeObserver }) =>
    inputs.$provided ? [inputs.$provided] : [],
) as unknown as {
  providePrimitiveResourceRuntimeObservers: (
    value?: PrimitiveResourceRuntimeObserver,
  ) => unknown;
  PRIMITIVE_RESOURCE_RUNTIME_OBSERVERS_META_DATA: {
    inject(): readonly PrimitiveResourceRuntimeObserver[];
  };
};

const injectPrimitiveResourceObservers =
  (): readonly PrimitiveResourceRuntimeObserver[] => {
    try {
      return primitiveResourceObserverService.PRIMITIVE_RESOURCE_RUNTIME_OBSERVERS_META_DATA.inject();
    } catch {
      return [];
    }
  };

export function providePrimitiveResourceRuntimeObserver(
  observer: PrimitiveResourceRuntimeObserver,
): Provider {
  return primitiveResourceObserverService.providePrimitiveResourceRuntimeObservers(
    observer,
  ) as Provider;
}

export function ɵobservePrimitiveResourceRuntimeContext(
  context: PrimitiveResourceRuntimeContext,
  name?: string,
  attempts?: ResourceAttemptEvents,
): void {
  // A primitive is created inside whatever computation is running the
  // function that declares it (a component, a function-scoped service). An
  // observer that reads the primitive (`context.get()`, a session capture)
  // must not subscribe that computation to it: the first state change would
  // re-run the declaring function, which creates another primitive, which is
  // observed again — an endless remount loop.
  untracked(() => {
    for (const observer of injectPrimitiveResourceObservers()) {
      observer(context);
    }
  });

  // The same handle, addressable: the observer sees every resource as it is
  // created, the registry lets tooling find one again by name afterwards.
  if (name !== undefined) {
    ɵregisterCraftPrimitive({
      kind: context.kind,
      name,
      read: () => context.get(),
      // A registry write puts a value BACK; it is not an application deciding
      // to override one, so it must not detach the resource from its loader.
      write: (value) =>
        context.restore ? context.restore(value) : context.set(value),
      ...(context.restoreError
        ? { restoreError: (error: unknown) => context.restoreError!(error) }
        : {}),
      ...(context.restoreException
        ? {
            restoreException: (marker: CraftExceptionMarker) =>
              context.restoreException?.(marker),
          }
        : {}),
      reload: () => context.reload?.() ?? false,
      ...(context.status ? { status: () => context.status!() } : {}),
      ...(context.error ? { error: () => context.error!() } : {}),
      ...(context.exception ? { exception: () => context.exception!() } : {}),
      ...(attempts ? { attempts } : {}),
    });
  }
}

export function ɵcreatePrimitiveResourceRuntimeContext(
  kind: PrimitiveResourceRuntimeKind,
  target: WritableResourceTarget,
  replay?: ResourceExceptionReplay,
): PrimitiveResourceRuntimeContext {
  return {
    kind,
    grouped: false,
    ids: () => [],
    reload: () => target.reload?.() ?? false,
    ...(target.status ? { status: () => target.status!() } : {}),
    ...(target.error ? { error: () => target.error!() } : {}),
    // Read lazily: query and mutation attach `exception` to the target after
    // this context is created.
    exception: () => {
      if (replay) return replay.exception();
      const exception = (target as { exception?: unknown }).exception;
      return typeof exception === 'function' ? exception() : undefined;
    },
    ...(replay
      ? { restoreException: (marker) => replay.restoreException(marker) }
      : {}),
    restore: (value, id) => {
      const resolved = rootTarget(target, id);
      replay?.clearException();
      return resolved.restore ? resolved.restore(value) : resolved.set(value);
    },
    ...(target.restoreError
      ? {
          restoreError: (error: unknown, id?: string) => {
            const resolved = rootTarget(target, id);
            replay?.clearException();
            return resolved.restoreError!(error);
          },
        }
      : {}),
    get: (id) => rootTarget(target, id).state(),
    set: (value, id) => rootTarget(target, id).set(value),
    update: (updater, id) => rootTarget(target, id).update(updater),
    patch: (updater, id) =>
      rootTarget(target, id).update((current) =>
        patchResourceValue(current, updater(current)),
      ),
  };
}

export function ɵcreatePrimitiveResourceByIdRuntimeContext(
  kind: PrimitiveResourceRuntimeKind,
  target: ResourceByIdTarget,
): PrimitiveResourceRuntimeContext {
  return {
    kind,
    grouped: true,
    ids: () => Object.keys(target()),
    restore: (value, id) => {
      if (id !== undefined) {
        const selected = selectedTarget(target, id);
        return selected.restore ? selected.restore(value) : selected.set(value);
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value))
        return target.set(value);
      for (const [resourceId, result] of Object.entries(value)) {
        const selected = target.select?.(resourceId) ?? target()[resourceId];
        if (selected?.restore) selected.restore(result);
        else selected?.set(result);
      }
      return undefined;
    },
    restoreError: (error, id) => {
      if (id !== undefined) {
        const selected = selectedTarget(target, id);
        if (selected.restoreError) return selected.restoreError(error);
        return selected.set(undefined);
      }
      if (isRecord(error)) {
        for (const [resourceId, resourceError] of Object.entries(error)) {
          const selected = target.select?.(resourceId) ?? target()[resourceId];
          if (selected?.restoreError) selected.restoreError(resourceError);
          else selected?.set(undefined);
        }
      }
      return undefined;
    },
    get: (id) =>
      id === undefined ? target.state() : selectedTarget(target, id).state(),
    set: (value, id) => {
      if (id === undefined) {
        return target.set(value);
      }
      const selected = target()[id];
      if (selected !== undefined) {
        return selected.set(value);
      }
      target.addById(id, { defaultValue: value });
      return value;
    },
    update: (updater, id) =>
      id === undefined
        ? target.update(updater)
        : selectedTarget(target, id).update(updater),
    patch: (updater, id) => {
      const patchTarget =
        id === undefined
          ? { state: target.state, update: target.update, set: target.set }
          : selectedTarget(target, id);
      return patchTarget.update((current) =>
        patchResourceValue(current, updater(current)),
      );
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function patchResourceValue(current: unknown, patch: object): object {
  if (
    current === null ||
    typeof current !== 'object' ||
    Array.isArray(current)
  ) {
    throw new Error(
      'Primitive value patch requires an object value; use update to replace arrays or primitives',
    );
  }
  return { ...current, ...patch };
}

function rootTarget(
  target: WritableResourceTarget,
  id: string | undefined,
): WritableResourceTarget {
  if (id !== undefined) {
    throw new Error(
      'This primitive value is not grouped; params.id is not supported',
    );
  }
  return target;
}

function selectedTarget(
  target: ResourceByIdTarget,
  id: string,
): WritableResourceTarget {
  const selected = target.select?.(id) ?? target()[id];
  if (selected === undefined) {
    throw new Error(`Grouped primitive value "${id}" is not available`);
  }
  return selected;
}
