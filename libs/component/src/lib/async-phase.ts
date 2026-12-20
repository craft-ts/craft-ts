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
import {
  AsyncPresence,
  bypassesTiming,
  type AsyncPresenceView,
  type AsyncTiming,
} from './async-presence';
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

/** What an element bound to async sources wears, as readers for its attributes. */
export interface AsyncPhaseBindings {
  /** `data-async-phase`: the phase **shown** — the real one, behind the tiers. */
  readonly phase: () => AsyncPhaseName;
  /** `data-async-slow`: present while a shown activity has become slow. */
  readonly slow: () => true | undefined;
}

type BindingKey = AsyncTiming | 'default';
const bindings = new WeakMap<
  object,
  WeakMap<object, Map<BindingKey, AsyncPhaseBindings>>
>();

function resourcesOf(source: unknown): readonly AsyncStateResource[] {
  return (
    Array.isArray(source) ? source : [source]
  ) as readonly AsyncStateResource[];
}

/**
 * The reactive readers behind `data-async-phase` and `data-async-slow`.
 *
 * Several sources collapse to the most urgent phase: any `loading`, else any
 * `reloading`, else any `exception`, else `idle`, else `resolved`. That is the
 * **real** phase; what the element wears is the real phase seen through the
 * tiers of smart loading (see {@link AsyncPresence}) — a `loading` /
 * `reloading` shows only after `after` ms and stays `minimum` ms, and
 * `data-async-slow` joins it after `slow` ms. Until the activity shows, the
 * phase that was on screen stays. `exception`, `idle`, `resolved` and `local`
 * are never delayed. Under SSR and hydration nothing is delayed.
 *
 * A resource is read the way a template reads it — through its notice — so one
 * a service provides resolves like one the component created. Cached by
 * context, source and timing, so a re-render hands the renderer the same
 * function and the binding is not torn down and rebuilt.
 */
export function asyncPhaseBindings(
  source: unknown,
  context: RenderContext,
  timing?: AsyncTiming,
): AsyncPhaseBindings {
  let bySource = bindings.get(context);
  if (!bySource) bindings.set(context, (bySource = new WeakMap()));
  let byTiming = bySource.get(source as object);
  if (!byTiming) bySource.set(source as object, (byTiming = new Map()));
  const key: BindingKey = timing ?? 'default';
  const cached = byTiming.get(key);
  if (cached) return cached;
  const resources = resourcesOf(source);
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
  // A click is acknowledged at once; a query follows its params and may wait.
  const actionsOnly = (): boolean => {
    const notices = resources.flatMap((resource) =>
      noticesOfResource(resource, context),
    );
    return (
      notices.length > 0 &&
      notices.every(
        (notice) =>
          notice.kind === 'mutation' || notice.kind === 'asyncProcess',
      )
    );
  };
  let presence: AsyncPresence | undefined;
  let shownBefore: AsyncPhaseName | undefined;
  let view: AsyncPresenceView = {
    kind: undefined,
    slow: false,
    holding: false,
  };
  // Each attribute is its own effect, and both must hear the presence's timers:
  // both derive (idempotently); only the phase reports what it shows.
  const derive = (report: boolean): AsyncPhaseName => {
    let worst: AsyncPhaseName = 'resolved';
    const sources: string[] = [];
    for (const resource of resources) {
      for (const notice of noticesOfResource(resource, context)) {
        sources.push(notice.source);
        const phase = phaseOfNotice(notice);
        if (RANK[phase] > RANK[worst]) worst = phase;
      }
    }
    presence ??= new AsyncPresence({
      injector: context.injector,
      immediate:
        (timing ?? (actionsOnly() ? 'immediate' : 'smart')) === 'immediate',
      // The attribute paints; it never stands in for content.
      replacesContent: false,
      bypass: () => bypassesTiming(context),
    });
    const activity =
      worst === 'loading' || worst === 'reloading' ? worst : undefined;
    view = presence.read(activity);
    let shown: AsyncPhaseName;
    if (view.kind) {
      shown = view.kind;
      if (report)
        reportShownAsyncFeedback(context.componentName, sources, view.kind);
    } else if (activity) {
      // Not worth showing yet: the phase on screen stays.
      shown = shownBefore ?? (activity === 'loading' ? 'idle' : 'resolved');
    } else {
      shown = worst;
    }
    if (report) shownBefore = shown;
    return shown;
  };
  const phase = (): AsyncPhaseName => derive(true);
  const slow = (): true | undefined => {
    derive(false);
    return view.slow ? true : undefined;
  };
  const entry = { phase, slow };
  byTiming.set(key, entry);
  return entry;
}

/** The `data-async-phase` reader alone; see {@link asyncPhaseBindings}. */
export function asyncPhaseBinding(
  source: unknown,
  context: RenderContext,
  timing?: AsyncTiming,
): () => AsyncPhaseName {
  return asyncPhaseBindings(source, context, timing).phase;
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
