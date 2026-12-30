import { ɵdataEffect, untracked } from './host/craft-compat';
import type {
  InsertionByIdParams,
  ResourceExceptionConstraints,
} from './query.core';
import { rawReactiveFacade } from './reactive-read';

/**
 * A `switchMap` per key for an indexed query: **leaving a key whose load is
 * pending cancels it, and coming back to it loads it again.**
 *
 * Without it, an indexed query keeps every key it asked for: select page 2,
 * then page 3 at once, and both answers land in the cache. With it, the load
 * of the key you left is aborted when you leave, and a key left before its
 * first answer loads again when it becomes the current one.
 *
 * - A key left **while it loads for the first time** is aborted and empty
 *   (`idle`). It loads again when it is current again.
 * - A key left **while it reloads** goes back to the value it held before the
 *   reload, and stays there: a key that holds a value is never asked again by
 *   this insertion, which is also what an indexed query does without it.
 * - A key that already settled (`resolved`, `error`, `local`) is left alone.
 *
 * `select(id).cancelLoading()` keeps its contract: it is an explicit gesture on
 * one key, it never loads anything by itself. This insertion is the policy that
 * decides, for the key you leave, to cancel it and to bring it back.
 *
 * ```ts
 * query('pages', { params: address, identifier: ({ page }) => String(page), loader },
 *   insertCancelOnLeave(),
 *   insertPaginationPlaceholderData({ initialValue }));
 * ```
 */
export function insertCancelOnLeave() {
  return function* <
    Identifier extends string,
    Value extends object | undefined,
    Params,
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
      throw new TypeError('insertCancelOnLeave requires a query identifier.');
    }
    const { identifier, resourceById, resourceParamsSrc } = context;
    const resources = rawReactiveFacade(resourceById);
    const params = rawReactiveFacade(resourceParamsSrc);
    let current: Identifier | undefined;

    ɵdataEffect(() => {
      const next = params();
      const key = next == null ? undefined : identifier(next);
      untracked(() => {
        const left = current;
        current = key;
        if (left === key) return;
        const entries = resources();
        // Leave first, so a quick round trip never has two loads of one key.
        if (left !== undefined) entries[left]?.cancelLoading();
        const returned = key === undefined ? undefined : entries[key];
        if (returned?.status() === 'idle' && returned.value() === undefined) {
          returned.reload();
        }
      });
    });
  };
}
