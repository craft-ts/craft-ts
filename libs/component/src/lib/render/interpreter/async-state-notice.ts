import { untracked } from '../../host-runtime';
import { ɵsettledNoticeOf } from '@craft-ts/core/internal';
import type { CraftSettledReadNotice } from '@craft-ts/core';
import type { AsyncStateResource, AsyncStateTarget } from '../vnode';
import type { RenderContext } from './render-context';
import { executeTemplateCallback } from './template-bindings';
import type { AsyncStateAnswering, AsyncStateScope } from './async-state-scope';

/**
 * The notice of a resource is built on the injector of the mount that reads
 * it, and a service hands every mount the same shortcut object. The cache is
 * keyed by the injector first: a second mount, or the next SSR request, must
 * not be served the notice of an injector that is gone.
 */
const noticesByInjector = new WeakMap<
  object,
  WeakMap<object, CraftSettledReadNotice | null>
>();

function noticesOf(
  context: RenderContext,
): WeakMap<object, CraftSettledReadNotice | null> {
  const injector = context.injector as object;
  let notices = noticesByInjector.get(injector);
  if (!notices) {
    notices = new WeakMap();
    noticesByInjector.set(injector, notices);
  }
  return notices;
}

/**
 * The notice behind a resource — its declared name and the signals that carry
 * its state. A resource is read the way a template reads it, so a resource a
 * service provides resolves like one the component created.
 */
export function noticeOfResource(
  resource: AsyncStateResource,
  context: RenderContext,
): CraftSettledReadNotice | undefined {
  const notices = noticesOf(context);
  const cached = notices.get(resource);
  if (cached !== undefined) return cached ?? undefined;
  const settled = (resource as { readonly settledValue?: unknown })
    .settledValue;
  if (typeof settled !== 'function') return undefined;
  const notice = untracked(() =>
    ɵsettledNoticeOf(() =>
      executeTemplateCallback(settled as () => unknown, [], context),
    ),
  );
  notices.set(resource, notice ?? null);
  return notice;
}

/** What a node registered with its component when it was created. */
export interface AsyncStateRegistration {
  readonly scope: AsyncStateScope;
  readonly entries: readonly AsyncStateAnswering[];
  release(): void;
}

/** The registration an `asyncStateNode` vnode carries until it is mounted. */
const carriedRegistrations = new WeakMap<object, AsyncStateRegistration>();

export function carryAsyncStateRegistration(
  node: object,
  registration: AsyncStateRegistration,
): void {
  carriedRegistrations.set(node, registration);
}

export function carriedAsyncStateRegistration(
  node: object,
): AsyncStateRegistration | undefined {
  return carriedRegistrations.get(node);
}

export function registerAsyncStateTargets(
  scope: AsyncStateScope,
  context: RenderContext,
  targets: readonly AsyncStateTarget[],
): AsyncStateRegistration {
  const entries = targets.map(
    (target): AsyncStateAnswering => ({
      notice: () => noticeOfResource(target.resource, context),
      get handlers() {
        return target.handlers;
      },
    }),
  );
  const releases = entries.map((entry) => scope.register(entry));
  return {
    scope,
    entries,
    release: () => releases.forEach((release) => release()),
  };
}
