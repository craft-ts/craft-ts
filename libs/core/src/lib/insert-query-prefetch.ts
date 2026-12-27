import { computed, ɵdataEffect, untracked } from './host/craft-compat';
import type {
  InsertionByIdParams,
  ResourceExceptionConstraints,
} from './query.core';
import { rawReactiveFacade } from './reactive-read';

export type QueryPrefetchOptions<Params, Value> = {
  /** Derive the next request from the selected, successfully resolved entry. */
  readonly next: (context: {
    readonly params: NonNullable<Params>;
    readonly value: Exclude<Value, undefined>;
  }) => NonNullable<Params> | undefined;
};

/**
 * Warm a second entry in an indexed query using its own loader and cache.
 * Does not select the entry or overwrite an existing (including in-flight or
 * failed) entry. A prefetched entry can only drive the policy once selected.
 */
export function insertQueryPrefetch<Params, Value extends object>(
  options: QueryPrefetchOptions<Params, Value>,
) {
  return function* <
    Identifier extends string,
    Exceptions extends ResourceExceptionConstraints,
    Previous,
    Name extends string,
  >(
    context: InsertionByIdParams<
      Identifier,
      Value,
      Params,
      Exceptions,
      NoInfer<Previous>,
      Name
    >,
  ): Generator<never, void, unknown> {
    if (!('resourceById' in context)) {
      throw new TypeError('insertQueryPrefetch requires a query identifier.');
    }
    const { identifier, resourceById, resourceParamsSrc } = context;
    const resources = rawReactiveFacade(resourceById);
    const params = rawReactiveFacade(resourceParamsSrc);
    const selected = computed(() => {
      const current = params();
      return current == null ? undefined : resources()[identifier(current)];
    });

    ɵdataEffect(() => {
      const current = params();
      const resource = selected();
      if (current == null || resource?.status() !== 'resolved') return;
      const value = resource.value();
      if (value === undefined) return;

      // Checking/inserting the target must not make its lifecycle a dependency
      // of this reaction. Only the selected entry can trigger the next policy.
      untracked(() => {
        const next = options.next({ params: current, value });
        if (next !== undefined && resources()[identifier(next)] === undefined) {
          resourceById.add(next);
        }
      });
    });
  };
}
