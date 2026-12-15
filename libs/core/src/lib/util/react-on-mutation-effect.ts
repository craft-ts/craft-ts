import {
  CraftInjector,
  DestroyRef,
  inject,
  runInCraftContext,
} from '../host/craft-compat';
import type { ResourceByIdRef } from '../resource-by-id';
import {
  ɵsubscribeToResourceAttempts,
  type ResourceAttemptEvents,
  type ResourceAttemptWithParams,
} from '../resource-attempt-events';
import type { CraftResourceRef } from './craft-resource-ref';
import { unwrapMethodParams } from './method-trigger-nonce';
import {
  createNestedStateUpdate,
  getNestedStateValue,
} from './update-state.util';

// The public insertion has already matched each producer/consumer type. The
// heterogeneous indexed map and dotted patches are erased at this boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Resource = CraftResourceRef<any, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ResourceMap = ResourceByIdRef<string, any, any>;
type Mutation = { events$: ResourceAttemptEvents } & (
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

  function react(
    { event, params }: ResourceAttemptWithParams,
    mutationResource: Resource,
  ) {
    // A cancellation describes what happened; nothing reacts to it.
    if (event.type === 'cancelled') return;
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
        mutationParams: unwrapMethodParams(params),
        queryIdentifier,
        queryResources,
        mutationIdentifier: event.identifier,
        mutationResources,
      };
      if (options.filter && !options.filter(context)) continue;
      switch (event.type) {
        case 'started':
          if (options.optimisticUpdate)
            queryResource.set(options.optimisticUpdate(context));
          reloadWhen(reload?.onMutationLoading, context);
          patchQuery(options.optimisticPatch, context);
          break;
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

  const subscription = ɵsubscribeToResourceAttempts(
    mutationTargeted.events$,
    (details) => {
      const deliver = () => {
        if (destroyed) return;
        const resource = lookup(details.event.identifier);
        if (resource)
          runInCraftContext(injector, () => react(details, resource));
      };
      if (lookup(details.event.identifier)) deliver();
      // The first attempt of an indexed resource starts during its creation,
      // before the register exposes its ref. Preserve event order, even if a
      // synchronous loader failure also arrives before the entry is installed.
      else queueMicrotask(deliver);
    },
  );
  inject(DestroyRef).onDestroy(() => {
    destroyed = true;
    subscription.unsubscribe();
  });
}

function reloadWhen<C extends Context>(
  predicate: boolean | ((context: C) => boolean) | undefined,
  context: C,
) {
  if (typeof predicate === 'function' ? predicate(context) : predicate)
    context.queryResource.reload();
}

function patchQuery<C extends Context>(
  patch:
    | Record<string, (context: C & { targetedState: unknown }) => unknown>
    | undefined,
  context: C,
) {
  if (!patch) return;
  for (const [path, compute] of Object.entries(patch)) {
    const state = context.queryResource.hasValue()
      ? context.queryResource.value()
      : undefined;
    const keysPath = path.split('.');
    const value = compute({
      ...context,
      targetedState: getNestedStateValue({ state, keysPath }),
    });
    context.queryResource.set(
      createNestedStateUpdate({ state, keysPath, value }),
    );
  }
}
