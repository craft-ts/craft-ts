import {
  CraftInjector,
  DestroyRef,
  inject,
  runInCraftContext,
} from '../host/craft-compat';
import { isCraftReplaying } from '../craft-replay';
import { ɵjoinCrossTab } from '../cross-tab-scope';
import type { ResourceByIdRef } from '../resource-by-id';
import type {
  ResourceAttemptEvent,
  ResourceAttemptEvents,
  ResourceAttemptStartCause,
} from '../resource-attempt-events';
import type { CraftResourceRef } from './craft-resource-ref';
import {
  createNestedStateUpdate,
  getNestedStateValue,
} from './update-state.util';
import {
  readOptimisticBase,
  trackOptimisticChange,
  type OptimisticChange,
} from './optimistic-changes';

// The public insertion has already matched each producer/consumer type. The
// heterogeneous indexed map and dotted patches are erased at this boundary.
// A reload asked for by a mutation says so on the `started` event it causes.
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type Resource = CraftResourceRef<any, any> & {
  reload(cause: ResourceAttemptStartCause): boolean;
};
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type ResourceMap = ResourceByIdRef<string, any, any>;
type Mutation = {
  events$: ResourceAttemptEvents;
  /** The name the mutation was declared with: all `crossTab` ever sends. */
  ɵmutationName?: string;
} & (
  | ({ type: 'resourceLike' } & Resource)
  | { type: 'resourceByGroupLike'; _resourceById: ResourceMap }
);
type Context = {
  queryResource: Resource;
  mutationResource: Resource;
  mutationParams: unknown;
  queryIdentifier: string | undefined;
  queryResources: ResourceMap | undefined;
  mutationIdentifier: string | undefined;
  mutationResources: ResourceMap | undefined;
};
type Options = {
  crossTab?: true;
  filter?: (context: Context) => boolean;
  optimisticUpdate?: (context: Context) => unknown;
  update?: (context: Context & { mutationValue: unknown }) => unknown;
  optimisticPatch?: Record<
    string,
    (context: Context & { targetedState: unknown }) => unknown
  >;
  patch?: Record<
    string,
    (
      context: Context & { targetedState: unknown; mutationValue: unknown },
    ) => unknown
  >;
  reload?:
    | false
    | {
        onMutationLoading?: boolean | ((context: Context) => boolean);
        onMutationResolved?:
          | boolean
          | ((context: Context & { mutationValue: unknown }) => boolean);
        onMutationException?:
          | boolean
          | ((context: Context & { mutationError: unknown }) => boolean);
      };
};

export function reactOnMutationEffect(
  targets: {
    queryTargeted: Resource | ResourceMap;
    mutationTargeted: Mutation;
  },
  options: Options,
): void {
  const { queryTargeted, mutationTargeted } = targets;
  const injector = inject(CraftInjector);
  const mutationResources =
    mutationTargeted.type === 'resourceByGroupLike'
      ? mutationTargeted._resourceById
      : undefined;
  const queryResources =
    'hasValue' in queryTargeted ? undefined : queryTargeted;
  let destroyed = false;

  const lookup = (identifier: string | undefined) =>
    mutationTargeted.type === 'resourceLike'
      ? mutationTargeted
      : identifier === undefined
        ? undefined
        : mutationResources?.()[identifier];

  // The optimistic changes of the attempts still in flight.
  const optimistic = new Map<string, OptimisticChange[]>();
  const attemptKey = (event: ResourceAttemptEvent) =>
    JSON.stringify([event.identifier ?? null, event.attemptId]);

  function close(event: ResourceAttemptEvent) {
    if (event.type === 'started') return;
    const key = attemptKey(event);
    const changes = optimistic.get(key);
    if (!changes) return;
    optimistic.delete(key);
    // An attempt replaced by a newer call, or whose value was written directly,
    // may have reached the server: its change stays. Otherwise the write was
    // given up, and the previous value comes back.
    const givenUp =
      event.type === 'cancelled' &&
      event.reason !== 'params' &&
      event.reason !== 'set';
    for (const change of changes) {
      if (givenUp) change.revert();
      else change.settle();
    }
  }

  function react(
    event: Exclude<ResourceAttemptEvent, { type: 'cancelled' }>,
    mutationResource: Resource,
  ) {
    const reload = options.reload || undefined;
    if (
      event.type === 'started' &&
      !options.optimisticUpdate &&
      !options.optimisticPatch &&
      !reload?.onMutationLoading
    )
      return;
    if (
      event.type === 'resolved' &&
      !options.update &&
      !options.patch &&
      !reload?.onMutationResolved
    )
      return;
    if (event.type === 'failed' && !reload?.onMutationException) return;
    const selected = queryResources
      ? Object.entries(queryResources())
      : [[undefined, queryTargeted as Resource] as const];
    for (const [queryIdentifier, queryResource] of selected) {
      if (!queryResource) continue;
      const context: Context = {
        queryResource,
        mutationResource,
        mutationParams: event.params,
        queryIdentifier,
        queryResources,
        mutationIdentifier: event.identifier,
        mutationResources,
      };
      if (options.filter && !options.filter(context)) continue;
      switch (event.type) {
        case 'started': {
          const before = readOptimisticBase(queryResource);
          const update = () => {
            if (!options.optimisticUpdate) return undefined;
            const value = options.optimisticUpdate(context);
            queryResource.set(value);
            return { value };
          };
          const patch = () => patchQuery(options.optimisticPatch, context);
          const updated = update();
          reloadWhen(reload?.onMutationLoading, context);
          const written = patch() ?? updated;
          const change =
            written &&
            trackOptimisticChange(queryResource, before, written.value, () => {
              const replayed = update();
              return patch() ?? replayed;
            });
          if (change) {
            const key = attemptKey(event);
            optimistic.set(key, [...(optimistic.get(key) ?? []), change]);
          }
          break;
        }
        case 'resolved': {
          const resolved = { ...context, mutationValue: event.value };
          if (options.update) queryResource.set(options.update(resolved));
          reloadWhen(reload?.onMutationResolved, resolved);
          patchQuery(options.patch, resolved);
          break;
        }
        case 'failed':
          reloadWhen(reload?.onMutationException, {
            ...context,
            mutationError: event.error,
          });
          break;
      }
    }
  }

  const destroyRef = inject(DestroyRef);
  // The types refuse `crossTab` next to an identifier.
  const name = mutationTargeted.ɵmutationName;
  const crossTab =
    options.crossTab &&
    name !== undefined &&
    mutationTargeted.type === 'resourceLike' &&
    'hasValue' in queryTargeted
      ? ɵjoinCrossTab(
          name,
          () =>
            runInCraftContext(injector, () => queryTargeted.reload('mutation')),
          destroyRef,
        )
      : undefined;

  const subscription = mutationTargeted.events$.subscribe((event) => {
    // Only a success of this tab is published: a received signal reloads a
    // query, which is not a mutation, so it cannot travel back.
    if (event.type === 'resolved' && crossTab && !isCraftReplaying())
      void crossTab.then((link) => link?.publish(event));
    const deliver = () => {
      if (destroyed) return;
      // A destroyed entry is no longer found: its changes are closed first.
      runInCraftContext(injector, () => close(event));
      if (event.type === 'cancelled') return;
      const resource = lookup(event.identifier);
      if (resource) runInCraftContext(injector, () => react(event, resource));
    };
    if (event.type === 'cancelled' || lookup(event.identifier)) deliver();
    // The first attempt of an indexed resource starts during its creation,
    // before the register exposes its ref. Preserve event order, even if a
    // synchronous loader failure also arrives before the entry is installed.
    else queueMicrotask(deliver);
  });
  destroyRef.onDestroy(() => {
    destroyed = true;
    subscription.unsubscribe();
  });
}

function reloadWhen<C extends Context>(
  predicate: boolean | ((context: C) => boolean) | undefined,
  context: C,
) {
  if (typeof predicate === 'function' ? predicate(context) : predicate)
    context.queryResource.reload('mutation');
}

function patchQuery<C extends Context>(
  patch:
    | Record<string, (context: C & { targetedState: unknown }) => unknown>
    | undefined,
  context: C,
): { value: unknown } | undefined {
  if (!patch) return undefined;
  let written: { value: unknown } | undefined;
  for (const [path, compute] of Object.entries(patch)) {
    const state = context.queryResource.hasValue()
      ? context.queryResource.value()
      : undefined;
    // No value yet (first load, or in error): there is nothing to patch, and
    // making up a partial value would be worse. The write goes on.
    if (state === undefined || state === null) return written;
    const keysPath = path.split('.');
    const value = compute({
      ...context,
      targetedState: getNestedStateValue({ state, keysPath }),
    });
    written = { value: createNestedStateUpdate({ state, keysPath, value }) };
    context.queryResource.set(written.value);
  }
  return written;
}
