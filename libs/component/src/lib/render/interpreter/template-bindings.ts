/**
 * Template bindings: the render effects that keep a binding live, the
 * resolution of template values, generators and yieldables, and the callbacks
 * that render the children of a block, a defer or a directive.
 */

import {
  ɵrunCraftCleanups,
  ɵcraftEffectRef,
  ɵCraftRenderEffect,
  ɵwithSettledReadObserver,
  ɵinjectCraftSsrPolicy,
} from '@craft-ts/core/internal';
import {
  executeYieldable,
  executeTemplateTrace,
  isCraftGenShortCircuit,
  isCraftNotSettled,
  isGeneratorFunction,
  isCraftField,
  isDeepYieldable,
  isGenerator,
  markYieldableValue,
  isYieldableValue,
  isYieldableMethod,
  isYieldableReactiveValue,
  toYieldable,
  YIELDABLE_VALUE,
  type TemplateTraceContext,
  type CraftSettledReadNotice,
  runInCraftContext,
} from '@craft-ts/core';
import {
  type CraftInjector,
  untracked,
  type EffectRef,
} from '../../host-runtime';
import { type CraftNodeChildren, withCraftRenderContext } from '../vnode';
import { CraftUnhandledPendingError } from '../../pending-node';
import { CraftUnhandledExceptionError } from '../../catch-node';
import {
  type RenderContext,
  ambientOf,
  tracePhase,
  traceContext,
  activeSsrRoute,
} from './render-context';

let templateGeneratorDepth = 0;

export function renderChildrenCallback(
  context: RenderContext,
  callback: (...args: any[]) => CraftNodeChildren,
  args: readonly unknown[] = [],
  kind: TemplateTraceContext['kind'] = 'callback',
  name?: string,
): CraftNodeChildren {
  if (!ambientOf(context).development) {
    return invokeChildrenCallback(context, callback, args);
  }
  const phase = tracePhase(context);
  return executeTemplateTrace(
    context.injector,
    traceContext(context, kind, phase, name ?? callback.name),
    () => invokeChildrenCallback(context, callback, args),
  );
}

function invokeChildrenCallback(
  context: RenderContext,
  callback: (...args: any[]) => CraftNodeChildren,
  args: readonly unknown[],
): CraftNodeChildren {
  return runInCraftContext(context.injector, () =>
    withCraftRenderContext(context, () => callback(...args)),
  );
}

export function renderBlockChildren(
  context: RenderContext,
  name: string | undefined,
  callback: (...args: any[]) => CraftNodeChildren,
  args: readonly unknown[] = [],
): CraftNodeChildren {
  if (!ambientOf(context).development) {
    return invokeChildrenCallback(context, callback, args);
  }
  return executeTemplateTrace(
    context.injector,
    traceContext(context, 'block', tracePhase(context), name),
    () => invokeChildrenCallback(context, callback, args),
  );
}

export function renderDeferChildren(
  context: RenderContext,
  name: string | undefined,
  callback: (...args: any[]) => CraftNodeChildren,
  args: readonly unknown[] = [],
): CraftNodeChildren {
  if (!ambientOf(context).development) {
    return invokeChildrenCallback(context, callback, args);
  }
  return executeTemplateTrace(
    context.injector,
    traceContext(context, 'defer', tracePhase(context), name),
    () => invokeChildrenCallback(context, callback, args),
  );
}

export function createRenderEffect(
  context: RenderContext,
  name: string,
  effectFn: () => void,
  clear?: () => void,
): EffectRef {
  return new RenderBindingEffect(context, name, effectFn, clear);
}

/**
 * The effect of one binding, and what it owes its boundaries.
 *
 * It is its own token: a binding that suspends holds it until it next runs to
 * completion. The effect stays subscribed across the suspension — the settled
 * read registered its source's `status` before throwing — so the boundary is
 * released without any polling.
 *
 * A binding whose first evaluation throws never becomes live: the kernel only
 * hands back its stop handle once that first run returns, so the failure is
 * held until the effect exists, the effect is stopped, and the failure is
 * rethrown to the node being created. Later failures propagate as they occur.
 */
class RenderBindingEffect implements EffectRef {
  // A binding that short-circuited must tell its boundary when it recovers —
  // but only that binding, so a sibling still in exception keeps its fallback.
  private shortCircuited = false;
  private destroyed = false;
  private initializing = true;
  private initialFailure: { readonly error: unknown } | undefined = undefined;
  private readonly effect: ɵCraftRenderEffect;
  private readonly context: RenderContext;
  private readonly effectFn: () => void;
  private subscriptions?: Map<CraftSettledReadNotice, () => void>;

  private readonly clear?: () => void;
  constructor(
    context: RenderContext,
    name: string,
    effectFn: () => void,
    clear?: () => void,
  ) {
    this.clear = clear;
    this.context = context;
    this.effectFn = effectFn;
    const ambient = ambientOf(context);
    this.effect = new ɵCraftRenderEffect(
      name,
      () => this.run(),
      context.injector,
      ambient,
    );
    this.initializing = false;
    const failure = this.initialFailure;
    if (failure === undefined) return;
    this.initialFailure = undefined;
    this.destroy();
    throw failure.error;
  }

  private run(): void {
    if (!this.initializing) {
      this.evaluate();
      return;
    }
    try {
      this.evaluate();
    } catch (error) {
      this.initialFailure = { error };
    }
  }

  // Reconcile rather than unsubscribe/re-subscribe on every evaluation: a
  // shared source must not lose its indicator between two cached reads.
  private evaluateBinding(): void {
    const subscribe = this.context.settledReadObserver;
    if (!subscribe) return ɵwithSettledReadObserver(undefined, this.effectFn);
    let seen: Set<CraftSettledReadNotice> | undefined;
    try {
      ɵwithSettledReadObserver((notice) => {
        (seen ??= new Set()).add(notice);
        if (this.destroyed || this.subscriptions?.has(notice)) return;
        const release = subscribe(notice);
        if (release) (this.subscriptions ??= new Map()).set(notice, release);
      }, this.effectFn);
    } finally {
      this.releaseUnused(seen);
    }
  }

  private releaseUnused(seen?: Set<CraftSettledReadNotice>): void {
    if (!this.subscriptions) return;
    for (const [notice, release] of this.subscriptions) {
      if (seen?.has(notice)) continue;
      this.subscriptions.delete(notice);
      release();
    }
  }

  private evaluate(): void {
    const context = this.context;
    try {
      // A settled read reports its source while it evaluates — that is how the
      // boundary learns about a source that is refetching rather than
      // suspending, since a refetch throws nothing.
      this.evaluateBinding();
    } catch (error) {
      context.ssr?.resume(this);
      if (isCraftNotSettled(error)) {
        const { source, reason, settledNotice } = error;
        if (context.pendingBoundary?.suspend(this, source, reason)) return;
        const answered = context.asyncStates?.answers(settledNotice, reason);
        // Pre-idle templates used loading as an implicit idle fallback. Only
        // use it after all explicit slots, including ancestors, have declined.
        if (
          !answered &&
          reason === 'idle' &&
          context.pendingBoundary?.suspend(this, source, reason, true)
        )
          return;
        if (context.ssr && reason === 'loading') {
          const routePolicy = ɵinjectCraftSsrPolicy();
          context.ssr.suspend(this, source, routePolicy?.mode, {
            route: activeSsrRoute(context),
            timeoutMs: routePolicy?.timeoutMs,
          });
          if (!answered) return;
        }
        if (!answered) throw new CraftUnhandledPendingError(source);
        // A remote indicator replaces no subtree. Invalidate this binding's
        // output explicitly, not its siblings or the indicator itself.
        if (this.clear) untracked(this.clear);
        return;
      }

      context.pendingBoundary?.resume(this);
      // Technical errors belong to the host, never to business handlers.
      if (!isCraftGenShortCircuit(error)) throw error;
      if (!context.exceptionBoundary?.(error.exception, this)) {
        if (
          context.asyncStates?.answersException(
            error.settledNotice,
            error.exception._tag,
          )
        ) {
          if (
            this.clear &&
            error.settledNotice &&
            !context.asyncStates.hasValue(error.settledNotice)
          )
            untracked(this.clear);
          return;
        }
        throw new CraftUnhandledExceptionError(error.exception);
      }
      this.shortCircuited = true;
      return;
    }

    if (context.ssr !== undefined) context.ssr.resume(this);
    if (context.pendingBoundary !== undefined) {
      context.pendingBoundary.resume(this);
    }
    if (this.shortCircuited) {
      this.shortCircuited = false;
      context.exceptionBoundaryResolved?.(this);
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const context = this.context;
    if (
      context.ssr === undefined &&
      context.pendingBoundary === undefined &&
      !this.shortCircuited
    ) {
      this.effect.destroy();
      return;
    }
    ɵrunCraftCleanups([
      () => this.releaseUnused(),
      () => context.ssr?.resume(this),
      () => context.pendingBoundary?.resume(this),
      () => {
        if (this.shortCircuited) context.exceptionBoundaryResolved?.(this);
      },
      () => this.effect.destroy(),
    ]);
  }
}

export function createEffectInInjector(
  injector: CraftInjector,
  name: string,
  effectFn: () => void,
): EffectRef {
  return untracked(() =>
    runInCraftContext(injector, () =>
      ɵcraftEffectRef(name, effectFn, { manualCleanup: true }),
    ),
  );
}

export function executeTemplateCallback(
  callback: (...args: any[]) => unknown,
  args: any[],
  context: RenderContext,
): unknown {
  const isGeneratorCallback = isGeneratorFunction(callback);
  if (isGeneratorCallback) templateGeneratorDepth++;
  try {
    return executeYieldable(
      callback,
      args,
      context.injector,
      ambientOf(context).fnAdapter,
    );
  } finally {
    if (isGeneratorCallback) templateGeneratorDepth--;
  }
}

/**
 * A `Service.member` shortcut resolves in two steps: driving it hands back the
 * member, and the member is the reader the binding wanted. Reading it here is
 * what makes `p(View.label)` render the label instead of the reference.
 */
export function readResolvedBinding(
  value: unknown,
  context: RenderContext,
): unknown {
  return isYieldableReactiveValue(value)
    ? executeTemplateCallback(value as (...args: any[]) => unknown, [], context)
    : value;
}

/**
 * The action side of the same two steps: a `Service.member.method` shortcut
 * resolves to the method, and the method is what the event wanted to run.
 */
export function runResolvedAction(
  resolved: unknown,
  args: unknown[],
  context: RenderContext,
): unknown {
  return isYieldableMethod(resolved)
    ? executeTemplateCallback(
        resolved as (...args: any[]) => unknown,
        args,
        context,
      )
    : resolved;
}

const resolvedTemplateGeneratorBindings = new WeakMap<object, unknown>();

function resolveTemplateGenerator(
  iterator: Generator<unknown, unknown, unknown>,
  context: RenderContext,
): unknown {
  const key = iterator as object;
  let resolved: unknown;
  if (resolvedTemplateGeneratorBindings.has(key)) {
    resolved = resolvedTemplateGeneratorBindings.get(key);
  } else {
    resolved = executeTemplateCallback(() => iterator, [], context);
    resolvedTemplateGeneratorBindings.set(key, resolved);
  }

  return typeof resolved === 'function'
    ? readResolvedBinding(
        executeTemplateCallback(
          resolved as (...args: any[]) => unknown,
          [],
          context,
        ),
        context,
      )
    : resolved;
}

export function resolveTemplateValue(
  value: unknown,
  context: RenderContext,
): unknown {
  if (isGenerator(value)) {
    return resolveTemplateGenerator(value, context);
  }

  return typeof value === 'function'
    ? readResolvedBinding(
        executeTemplateCallback(
          value as (...args: any[]) => unknown,
          [],
          context,
        ),
        context,
      )
    : value;
}

export function resolveTemplateContext(
  context: unknown,
  renderContext: RenderContext,
): unknown {
  if (typeof context === 'function') {
    return resolveTemplateValue(context, renderContext);
  }
  if (
    context === null ||
    typeof context !== 'object' ||
    Array.isArray(context)
  ) {
    return context;
  }

  return Object.fromEntries(
    Object.entries(context).map(([key, value]) => [
      key,
      typeof value === 'function' || isGenerator(value)
        ? resolveTemplateValue(value, renderContext)
        : value,
    ]),
  );
}

export function resolveProjectionValue(
  value: unknown,
  renderContext: RenderContext,
): unknown {
  let current = value;
  for (let depth = 0; depth < 3 && typeof current === 'function'; depth++) {
    current = resolveTemplateValue(current, renderContext);
  }
  return current;
}

function projectYieldableTemplateContext(
  value: unknown,
  seen = new WeakMap<object, unknown>(),
): unknown {
  // Field trees are dynamic proxies: copying their enumerable members would
  // discard lazily-created child fields such as `form.email`.
  if (isCraftField(value)) return value;

  if (isYieldableValue(value)) {
    const projected = (...args: any[]) => {
      const result = Reflect.apply(
        value as unknown as (...args: any[]) => unknown,
        undefined,
        args,
      );
      if (templateGeneratorDepth === 0) return result;
      return toYieldable(() => result)();
    };

    const namedProjected = markYieldableValue(
      projected,
      value[YIELDABLE_VALUE] as string,
    );

    if (
      typeof value === 'function' &&
      (Object.keys(value).length > 0 || isDeepYieldable(value))
    ) {
      return new Proxy(namedProjected, {
        get(_target, property) {
          return projectYieldableTemplateContext(
            Reflect.get(value, property),
            seen,
          );
        },
      });
    }

    return namedProjected;
  }

  if (typeof value === 'function') {
    if (isYieldableMethod(value)) {
      return (...args: any[]) => {
        const result = Reflect.apply(value, undefined, args);
        if (templateGeneratorDepth === 0) return result;
        return toYieldable(() => result)();
      };
    }

    // State and resource refs are callable objects with exposed insertions
    // (for example `counter.disabled`). Keep the callable ref intact while
    // projecting its nested yieldable members into the template context.
    if (Object.keys(value).length === 0) return value;
    if (seen.has(value)) return seen.get(value);

    const projected = new Proxy(value, {
      get(target, property, receiver) {
        return projectYieldableTemplateContext(
          Reflect.get(target, property, receiver),
          seen,
        );
      },
    });
    seen.set(value, projected);
    return projected;
  }
  if (typeof value !== 'object' || value === null) return value;

  // Craft nodes carry runtime objects such as RenderContext and the DOM adapter
  // through their declaration context. Copying them as plain objects would
  // strip prototype methods from those runtime services before projection.
  if (
    'kind' in value &&
    typeof (value as { readonly kind?: unknown }).kind === 'string'
  ) {
    return value;
  }

  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    seen.set(value, result);
    for (const item of value) {
      result.push(projectYieldableTemplateContext(item, seen));
    }
    return result;
  }
  const result: Record<string, unknown> = {};
  seen.set(value, result);
  for (const [key, child] of Object.entries(value)) {
    result[key] = projectYieldableTemplateContext(child, seen);
  }
  return result;
}
