import type { AsyncPhaseName, VariantsOf } from '@craft-ts/style';
import type { AsyncStateNames, AsyncStateSource } from './async-state-node';
import type { HandledState } from './pending-node';
import {
  carriedAsyncStateRegistration,
  carryAsyncStateRegistration,
  noticesOfResource,
  registerAsyncStateTargets,
  type AsyncStateRegistration,
} from './render/interpreter/async-state-notice';
import { reportShownAsyncFeedback } from './render/interpreter/async-feedback-probe';
import type { RenderContext } from './render/interpreter/render-context';
import {
  currentCraftRenderContext,
  type AsyncStateResource,
  type AsyncStateTarget,
} from './render/vnode';

/**
 * One async resource, or several, whose phase an element wears as
 * `data-async-phase`. Never an empty list: it would describe nothing.
 */
export type AsyncPhaseSource =
  | AsyncStateSource
  | readonly [AsyncStateSource, ...AsyncStateSource[]];

type PhasesStyledBy<Class> = Class extends readonly (infer Item)[]
  ? // A list of classes is applied together: what any of them styles counts.
    PhasesStyledBy<Item>
  : 'asyncPhase' extends keyof VariantsOf<Class>
    ? Extract<VariantsOf<Class>['asyncPhase'], AsyncPhaseName>
    : never;

/**
 * A union of classes (`cond ? a : b`) styles a phase only if **every**
 * alternative does — otherwise one branch would run with no feedback.
 */
type EveryClassStyles<Class, Phase extends string> = [Class] extends [never]
  ? false
  : (
        Class extends unknown
          ? [Phase] extends [PhasesStyledBy<Class>]
            ? true
            : false
          : never
      ) extends true
    ? true
    : false;

type PhasesOfEveryClass<Class> =
  | (EveryClassStyles<Class, 'loading'> extends true ? 'loading' : never)
  | (EveryClassStyles<Class, 'reloading'> extends true ? 'reloading' : never);

type NamesOfPhaseSource<Source> = Source extends readonly (infer Item)[]
  ? AsyncStateNames<Item>
  : AsyncStateNames<Source>;

/**
 * What an element's `asyncPhase` option answers: the `loading` and `reloading`
 * phases of its sources — and only the ones the element's own class styles
 * under `asyncPhase.loading` / `asyncPhase.reloading`.
 *
 * Reading the class off the same props object is what ties the decision to the
 * CSS that carries it: no style, no discharge, and the usual
 * `ERROR_async_source_*` stays.
 */
export type AsyncPhaseAnswers<Props> = Props extends {
  readonly asyncPhase: infer Source;
}
  ? [Source] extends [AsyncPhaseSource]
    ? AnswersOf<
        NamesOfPhaseSource<Source>,
        PhasesOfEveryClass<
          Props extends { readonly class: infer C } ? C : never
        >
      >
    : never
  : never;

type AnswersOf<Names extends string, Phases extends string> = [Phases] extends [
  never,
]
  ? never
  : HandledState<Names, Extract<Phases, 'loading' | 'reloading'>>;

/** What the notice of a resource exposes — see `noticeOfResource`. */
type PhaseNotice = {
  readonly status: () => unknown;
  readonly value: () => unknown;
  readonly hasException?: () => boolean;
};

/** The phase of one resource, read with the same rules the state nodes use. */
export function phaseOfNotice(notice: PhaseNotice): AsyncPhaseName {
  const status = notice.status();
  if (notice.hasException?.() === true || status === 'exception') {
    return 'exception';
  }
  const hasValue = notice.value() !== undefined;
  if (status === 'loading' || status === 'reloading') {
    return hasValue ? 'reloading' : 'loading';
  }
  if (status === 'idle') return hasValue ? 'resolved' : 'idle';
  return status === 'local' ? 'local' : 'resolved';
}

const RANK: Readonly<Record<AsyncPhaseName, number>> = {
  loading: 5,
  reloading: 4,
  exception: 3,
  idle: 2,
  local: 1,
  resolved: 0,
};

const bindings = new WeakMap<object, WeakMap<object, () => AsyncPhaseName>>();

/**
 * The reactive reader behind `data-async-phase`. Several sources collapse to
 * the most urgent phase: any `loading`, else any `reloading`, else any
 * `exception`, else `idle`, else `resolved`.
 *
 * A resource is read the way a template reads it — through its notice — so one
 * a service provides resolves like one the component created. Cached by
 * context and source, so a re-render hands the renderer the same function and
 * the binding is not torn down and rebuilt.
 */
export function asyncPhaseBinding(
  source: unknown,
  context: RenderContext,
): () => AsyncPhaseName {
  let bySource = bindings.get(context);
  if (!bySource) bindings.set(context, (bySource = new WeakMap()));
  const cached = bySource.get(source as object);
  if (cached) return cached;
  const resources = (
    Array.isArray(source) ? source : [source]
  ) as readonly AsyncStateResource[];
  for (const resource of resources) {
    if (
      typeof (resource as { readonly settledValue?: unknown } | undefined)
        ?.settledValue !== 'function' &&
      typeof resource !== 'function'
    ) {
      throw new Error(
        'CRAFT_ASYNC_PHASE_SOURCE_INVALID: `asyncPhase` takes a query, a mutation, an asyncProcess or a computed derived from them (or a non-empty array of them).',
      );
    }
  }
  const reader = (): AsyncPhaseName => {
    let worst: AsyncPhaseName = 'resolved';
    const sources: string[] = [];
    for (const resource of resources) {
      for (const notice of noticesOfResource(resource, context)) {
        sources.push(notice.source);
        const phase = phaseOfNotice(notice);
        if (RANK[phase] > RANK[worst]) worst = phase;
      }
    }
    if (worst === 'loading' || worst === 'reloading')
      reportShownAsyncFeedback(context.componentName, sources, worst);
    return worst;
  };
  bySource.set(source as object, reader);
  return reader;
}

// ─── what the runtime answers ───────────────────────────────────────────────

const answersLoadingAndReloading: AsyncStateTarget['handlers'] = {
  loading: () => [],
  reloading: () => [],
};

function targetsOf(source: unknown): readonly AsyncStateTarget[] {
  const resources = (
    Array.isArray(source) ? source : [source]
  ) as readonly AsyncStateResource[];
  return resources.map((resource) => ({
    resource,
    handlers: answersLoadingAndReloading,
  }));
}

/**
 * Registers, as the element is **created**, that it answers the activity of its
 * `asyncPhase` sources — the same moment an `asyncStateNode` does, so a read
 * mounted before the element still finds its answer.
 *
 * The runtime answers both phases whatever the class styles: refusing the
 * unstyled one is the type checker's job, and a class cannot be read back from
 * the string it compiles to.
 */
export function registerAsyncPhase(node: object, source: unknown): void {
  const context = currentCraftRenderContext() as RenderContext | undefined;
  if (!context?.asyncStates) return;
  carryAsyncStateRegistration(
    node,
    registerAsyncStateTargets(context.asyncStates, context, targetsOf(source)),
  );
}

/** Takes over what the vnode registered at creation, or registers now. */
export function adoptAsyncPhase(
  node: object,
  source: unknown,
  context: RenderContext,
): AsyncStateRegistration | undefined {
  const scope = context.asyncStates;
  if (!scope) return undefined;
  const carried = carriedAsyncStateRegistration(node);
  const registration =
    carried?.scope === scope
      ? carried
      : registerAsyncStateTargets(scope, context, targetsOf(source));
  registration.entries.forEach((entry) => scope.claim(entry));
  return registration;
}
