import {
  ɵexposeInsertionRecord,
  type ExposeRequestsOf,
} from '../insertion-expose-record';
import {
  computed,
  effect,
  inject,
  CraftInjector,
  runInCraftContext,
  Signal,
  untracked,
} from '../host/craft-compat';
import {
  AnyCraftException,
  ExcludeByCode,
  ExtractCodeFromCraftResultUnion,
  InsertMetaInCraftExceptionIfExists,
} from '../craft-exception';
import {
  ResourceByIdLikeMutationRef,
  ResourceLikeMutationRef,
} from '../mutation';
import { ResourceExceptionConstraints } from '../query.core';
import { MergeObjects } from '../util/util.type';
import { rawReactiveFacade } from '../reactive-read';
import type { YieldableReactiveValue } from '../reactive-read';
import {
  isGenerator,
  isGeneratorFunction,
  runCraftGenerator,
} from '../craft-generator-runtime';
import { executeYieldable } from '../yieldable';
import {
  FormWithInsertions,
  InsertionsFormFactory,
  ValidatedFormValue,
} from './insert-form-internals';

type SubmitContext<
  FormValue,
  SubmitCraftResource,
  CurrentExceptions,
  SubmitExceptions = ExtractCodeFromCraftResultUnion<CurrentExceptions>,
> = {
  submitCraftResource: SubmitCraftResource;
  form: FormWithInsertions<FormValue, {}>;
  exceptions: CurrentExceptions[];
  omit: <C extends string>(
    codes: readonly C[],
  ) => ExcludeByCode<CurrentExceptions, Extract<C, SubmitExceptions>>[];
};

type MutationSubmitExceptions<
  MutationExceptions extends ResourceExceptionConstraints,
  Identifier extends string | number | unknown,
> =
  | InsertMetaInCraftExceptionIfExists<
      MutationExceptions['params'],
      'params',
      Identifier
    >
  | InsertMetaInCraftExceptionIfExists<
      MutationExceptions['loader'],
      'loader',
      Identifier
    >;

type SubmitExceptionUnion<SubmitCraftResource> = SubmitCraftResource extends {
  exceptions: YieldableReactiveValue<{
    list: (infer ExceptionList)[];
  }>;
}
  ? ExceptionList
  : SubmitCraftResource extends ResourceLikeMutationRef<
        any,
        any,
        any,
        any,
        any,
        any,
        infer MutationExceptions,
        any
      >
    ? MutationSubmitExceptions<MutationExceptions, unknown>
    : SubmitCraftResource extends ResourceByIdLikeMutationRef<
          any,
          any,
          any,
          any,
          any,
          any,
          infer GroupIdentifier,
          infer MutationExceptions,
          any
        >
      ? MutationSubmitExceptions<MutationExceptions, GroupIdentifier>
      : SubmitCraftResource extends {
            exceptions: Signal<{ list: (infer ExceptionList)[] }>;
          }
        ? ExceptionList
        : never;

type SubmitMutation = {
  type: 'resourceLike';
  kind: 'mutation';
  mutate: (args: any) => any;
};

type SubmitMutationById = {
  type: 'resourceByGroupLike';
  kind: 'mutation';
  select: (id: any) => any;
  mutate?: (args: any) => any;
};

/**
 * A service member consumed through its property shortcut: `TodoStore.add`
 * when the service has no public inputs, or `Todos.add({ listId })` once the
 * bindings are given. Either way it resolves to the mutation, and what it
 * yields is the service dependency the form inherits.
 */
type ServiceMutationSource<Mutation> =
  | (() => Generator<any, Mutation, any>)
  | Generator<any, Mutation, any>;

type ResourceOfSource<Source> = Source extends () => Generator<
  any,
  infer Resource,
  any
>
  ? Resource
  : Source extends Generator<any, infer Resource, any>
    ? Resource
    : never;

type YieldedOfSource<Source> = Source extends () => Generator<
  infer Yielded,
  any,
  any
>
  ? Yielded
  : Source extends Generator<infer Yielded, any, any>
    ? Yielded
    : never;

type SelectedSubmitCraftResource<SubmitCraftResourceById> =
  SubmitCraftResourceById extends {
    select: (id: any) => infer SelectedResource;
  }
    ? NonNullable<SelectedResource>
    : never;

type MutationIdentifierOf<SubmitCraftResourceById> =
  SubmitCraftResourceById extends ResourceByIdLikeMutationRef<
    any,
    any,
    any,
    any,
    any,
    any,
    infer GroupIdentifier,
    any,
    any
  >
    ? GroupIdentifier
    : never;

type MaybeExceptions =
  | AnyCraftException
  | readonly AnyCraftException[]
  | undefined;
type MaybeYieldableExceptions =
  | MaybeExceptions
  | Generator<any, MaybeExceptions, unknown>;

type ExceptionRuleReturn<T> = T extends (...args: any[]) => infer Return
  ? Return extends Generator<any, infer Result, any>
    ? Result
    : Return
  : never;

type ExtractExceptionReturn<T> =
  Exclude<T, undefined> extends readonly (infer Exception)[]
    ? Exception
    : Exclude<T, undefined>;

type ResolvedCallbackReturn<T> =
  T extends Generator<any, infer Result, any> ? Result : T;

type ApplyExceptionRule<CurrentExceptions, Rule> =
  Exclude<ExceptionRuleReturn<Rule>, undefined> extends readonly unknown[]
    ? ExtractExceptionReturn<ExceptionRuleReturn<Rule>>
    : CurrentExceptions | ExtractExceptionReturn<ExceptionRuleReturn<Rule>>;

type ApplyExceptionRules<
  CurrentExceptions,
  Rules extends readonly unknown[],
> = Rules extends readonly [infer Rule, ...infer Tail]
  ? ApplyExceptionRules<ApplyExceptionRule<CurrentExceptions, Rule>, Tail>
  : CurrentExceptions;

type InsertMetaInCraftExceptionIfKnown<
  Exception,
  Scope extends string | undefined,
  Identifier extends string | number | unknown,
> = [unknown] extends [Exception]
  ? never
  : InsertMetaInCraftExceptionIfExists<Exception, Scope, Identifier>;

type InsertFormSubmitConfig<
  FormValue,
  SubmitCraftResource,
  SubmitExceptions,
  MutationIdentifier extends string | number | unknown,
  FormIdentifier extends string | number | unknown,
> = MergeObjects<
  [
    {
      /**
       * What a `submit()` does while a previous submission is still in flight.
       * - `'exhaust'` (default): ignore it; the running submission is kept.
       * - `'switch'`: start a new mutation, which replaces the running one.
       */
      concurrency?: 'exhaust' | 'switch';
      success?: (
        context: SubmitContext<
          FormValue,
          SubmitCraftResource,
          SubmitExceptions
        >,
      ) => MaybeYieldableExceptions;
      exception?: (
        context: SubmitContext<
          FormValue,
          SubmitCraftResource,
          SubmitExceptions
        >,
      ) => MaybeYieldableExceptions;
      exceptions?: readonly ((
        context: SubmitContext<
          FormValue,
          SubmitCraftResource,
          SubmitExceptions
        >,
      ) => MaybeYieldableExceptions)[];
    },
    [unknown] extends [FormIdentifier]
      ? {}
      : {
          filter?: ({
            formIdentifier,
            mutationIdentifier,
            mutationResource,
          }: {
            formIdentifier: FormIdentifier;
            mutationIdentifier: MutationIdentifier;
            mutationResource: SubmitCraftResource;
          }) => boolean;
        },
  ]
>;

function isCraftExceptionLike(value: unknown): value is AnyCraftException {
  return (
    typeof value === 'object' &&
    value !== null &&
    '_tag' in value &&
    typeof (value as { _tag?: unknown })._tag === 'string'
  );
}

function normalizeExceptionList(
  value: unknown,
): AnyCraftException[] | undefined {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) return value.filter(isCraftExceptionLike);
  if (isCraftExceptionLike(value)) return [value];
  return undefined;
}

function* triggerSubmitResource<FormValue>(
  submitCraftResource: ResourceLikeMutationRef<
    any,
    any,
    any,
    any,
    any,
    any,
    any
  >,
  validatedFormValue: ValidatedFormValue<FormValue>,
): Generator<unknown, void, unknown> {
  if ('mutate' in submitCraftResource && submitCraftResource.mutate) {
    yield* submitCraftResource.mutate(validatedFormValue);
  }
}

const SUBMIT_SOURCE_INVALID_YIELD_ERROR_MESSAGE =
  'insertFormSubmit can only resolve a service property shortcut such as `TodoStore.add`.';
const SUBMIT_SOURCE_APP_START_ERROR_MESSAGE =
  'insertFormSubmit cannot declare app-start hooks.';

/**
 * Turns what the caller passed into the mutation reference.
 *
 * A service property shortcut reaches here as a generator function
 * (`TodoStore.add`) or, once bound, as a generator (`Todos.add({ listId })`):
 * drive it to get the mutation. A mutation reference is a generator function
 * too (it can be `yield*`ed), but it carries `kind: 'mutation'`, whereas a
 * shortcut answers any property with a function.
 */
function createSubmitSourceResolver(source: unknown) {
  const isBoundShortcut = isGenerator(source);
  const isShortcut =
    isBoundShortcut ||
    (isGeneratorFunction(source) &&
      (source as { kind?: unknown }).kind !== 'mutation');

  // A bound shortcut can only be driven once, while a form insertion runs once
  // per form (a parallel form builds one per item): keep its result.
  let boundResult: { value: any } | undefined;

  return (injector: CraftInjector): any => {
    if (!isShortcut) return source;
    if (boundResult) return boundResult.value;

    const value = runInCraftContext(
      injector,
      () =>
        runCraftGenerator({
          iterator: isBoundShortcut
            ? (source as Generator<unknown, unknown, unknown>)
            : (source as () => Generator<unknown, unknown, unknown>)(),
          injector,
          hostScope: 'function',
          invalidYieldErrorMessage: SUBMIT_SOURCE_INVALID_YIELD_ERROR_MESSAGE,
          multipleAppStartErrorMessage: SUBMIT_SOURCE_APP_START_ERROR_MESSAGE,
          onAppStartNotSupportedErrorMessage:
            SUBMIT_SOURCE_APP_START_ERROR_MESSAGE,
        }).value,
    );

    if (isBoundShortcut) boundResult = { value };
    return value;
  };
}

type ToSubmitExceptions<
  SubmitExceptions extends AnyCraftException | undefined | unknown,
  Config,
  FormIdentifier extends string | number | unknown,
> = Exclude<
  | (Config extends {
      exceptions: infer ExceptionRules extends readonly unknown[];
    }
      ? ExceptionRules extends readonly []
        ? SubmitExceptions
        : ApplyExceptionRules<SubmitExceptions, ExceptionRules>
      : SubmitExceptions)
  | InsertMetaInCraftExceptionIfKnown<
      Config extends { success: (...args: any[]) => infer SuccessExceptions }
        ? ResolvedCallbackReturn<SuccessExceptions>
        : never,
      'insertFormSubmitSuccess',
      FormIdentifier
    >
  | InsertMetaInCraftExceptionIfKnown<
      Config extends {
        exception: (...args: any[]) => infer ExceptionExceptions;
      }
        ? ResolvedCallbackReturn<ExceptionExceptions>
        : never,
      'insertFormSubmitError',
      FormIdentifier
    >,
  undefined
>;

/**
 * `insertFormSubmit` is an insertion: it exposes its `Outputs` members by
 * yielding them (plus the submit source's own yields).
 */
type FormSubmitInsertion<
  FormValue,
  FormIdentifier extends string | number | unknown,
  Outputs,
  Yielded = never,
> = InsertionsFormFactory<
  FormValue,
  FormIdentifier,
  {},
  {},
  ExposeRequestsOf<Outputs> | Yielded
>;

export function insertFormSubmit<
  FormValue,
  SubmitCraftResource extends {
    type: 'resourceLike';
    kind: 'mutation';
    mutate: (args: any) => any;
  },
  SubmitExceptions = SubmitExceptionUnion<SubmitCraftResource>,
  const Config extends object = {},
>(
  submitCraftResource: SubmitCraftResource,
  config?: Config &
    InsertFormSubmitConfig<
      FormValue,
      SubmitCraftResource,
      SubmitExceptions,
      unknown,
      unknown
    >,
): FormSubmitInsertion<
  FormValue,
  unknown,
  {
    submit: () => void;
    hasSubmitExceptions: Signal<boolean>;
    submitExceptions: Signal<
      ToSubmitExceptions<SubmitExceptions, Config, unknown>[]
    >;
  }
>;
export function insertFormSubmit<
  FormValue,
  SubmitSource extends ServiceMutationSource<SubmitMutation>,
  SubmitCraftResource = ResourceOfSource<SubmitSource>,
  SubmitExceptions = SubmitExceptionUnion<SubmitCraftResource>,
  const Config extends object = {},
>(
  submitSource: SubmitSource,
  config?: Config &
    InsertFormSubmitConfig<
      FormValue,
      SubmitCraftResource,
      SubmitExceptions,
      unknown,
      unknown
    >,
): FormSubmitInsertion<
  FormValue,
  unknown,
  {
    submit: () => void;
    hasSubmitExceptions: Signal<boolean>;
    submitExceptions: Signal<
      ToSubmitExceptions<SubmitExceptions, Config, unknown>[]
    >;
  },
  YieldedOfSource<SubmitSource>
>;
export function insertFormSubmit<
  FormValue,
  SubmitCraftResourceById extends {
    type: 'resourceByGroupLike';
    kind: 'mutation';
    select: (id: any) => any;
    mutate?: (args: any) => any;
  },
  MutationIdentifier extends
    | string
    | number = MutationIdentifierOf<SubmitCraftResourceById> &
    (string | number),
  FormIdentifier extends string | number = MutationIdentifier,
  SubmitCraftResource = SelectedSubmitCraftResource<SubmitCraftResourceById>,
  SubmitExceptions = SubmitExceptionUnion<SubmitCraftResourceById>,
  const Config extends object = {},
>(
  submitCraftResourceById: SubmitCraftResourceById,
  config?: Config &
    InsertFormSubmitConfig<
      FormValue,
      SubmitCraftResource,
      SubmitExceptions,
      NoInfer<MutationIdentifier>,
      NoInfer<FormIdentifier>
    >,
): FormSubmitInsertion<
  FormValue,
  FormIdentifier,
  {
    submit: () => void;
    hasSubmitExceptions: Signal<boolean>;
    submitExceptions: Signal<
      ToSubmitExceptions<SubmitExceptions, Config, FormIdentifier>[]
    >;
  }
>;
export function insertFormSubmit<
  FormValue,
  SubmitSourceById extends ServiceMutationSource<SubmitMutationById>,
  SubmitCraftResourceById = ResourceOfSource<SubmitSourceById>,
  MutationIdentifier extends
    | string
    | number = MutationIdentifierOf<SubmitCraftResourceById> &
    (string | number),
  FormIdentifier extends string | number = MutationIdentifier,
  SubmitCraftResource = SelectedSubmitCraftResource<SubmitCraftResourceById>,
  SubmitExceptions = SubmitExceptionUnion<SubmitCraftResourceById>,
  const Config extends object = {},
>(
  submitSourceById: SubmitSourceById,
  config?: Config &
    InsertFormSubmitConfig<
      FormValue,
      SubmitCraftResource,
      SubmitExceptions,
      NoInfer<MutationIdentifier>,
      NoInfer<FormIdentifier>
    >,
): FormSubmitInsertion<
  FormValue,
  FormIdentifier,
  {
    submit: () => void;
    hasSubmitExceptions: Signal<boolean>;
    submitExceptions: Signal<
      ToSubmitExceptions<SubmitExceptions, Config, FormIdentifier>[]
    >;
  },
  YieldedOfSource<SubmitSourceById>
>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function insertFormSubmit(
  submitCraftResourceInput: any,
  config?: any,
): any {
  const resolveSubmitSource = createSubmitSourceResolver(
    submitCraftResourceInput,
  );

  return function* insertFormSubmitInsertion({
    field,
    setAttemptedSubmit,
    setSubmitting,
    formIdentifier,
    injector,
    validatedFormValue: validatedFormValueSignal,
  }: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    field: any;
    setAttemptedSubmit: () => void;
    setSubmitting: (submitting: boolean) => void;
    formIdentifier: unknown;
    injector: CraftInjector;
    validatedFormValue: Signal<ValidatedFormValue<unknown>>;
  }) {
    const callbackInjector = injector ?? inject(CraftInjector);
    const submitCraftResource = resolveSubmitSource(callbackInjector);
    const submitCraftResourceTarget = computed(() => {
      if (
        formIdentifier !== undefined &&
        typeof submitCraftResource?.select === 'function'
      ) {
        return (
          submitCraftResource as ResourceByIdLikeMutationRef<
            unknown,
            unknown,
            true,
            unknown,
            unknown,
            unknown,
            unknown,
            ResourceExceptionConstraints
          >
        ).select(formIdentifier as never);
      }

      return submitCraftResource as any;
    });

    const rawSubmitCraftResourceTarget = computed(() =>
      rawReactiveFacade(submitCraftResourceTarget()),
    );

    effect(() => {
      const target = rawSubmitCraftResourceTarget();
      const isLoading = target?.isLoading?.() ?? false;
      untracked(() => setSubmitting(isLoading));
    });

    effect(() => {
      const target = rawSubmitCraftResourceTarget();
      if (target?.status?.() === 'resolved') {
        untracked(() => field.reset?.());
      }
    });

    const hasSubmitExceptions = computed(() => {
      const target = rawSubmitCraftResourceTarget();
      return target &&
        'hasException' in target &&
        typeof target.hasException === 'function'
        ? !!target.hasException()
        : false;
    }) as Signal<boolean>;

    const submitExceptions = computed(() => {
      const target = rawSubmitCraftResourceTarget();
      const publicTarget = submitCraftResourceTarget();
      const resourceExceptions =
        target &&
        'exceptions' in target &&
        typeof target.exceptions === 'function'
          ? ((target.exceptions() as { list?: AnyCraftException[] })?.list ??
            [])
          : [];

      const omit = (codes: readonly string[]) =>
        resourceExceptions.filter(
          (e: AnyCraftException) => !codes.includes(e._tag as string),
        );

      const ctx = {
        submitCraftResource: publicTarget,
        form: field,
        exceptions: resourceExceptions,
        omit,
      };

      const status = target?.status?.();
      const hasResourceException =
        target &&
        'hasException' in target &&
        typeof target.hasException === 'function' &&
        target.hasException();

      let merged: AnyCraftException[] = resourceExceptions;

      // `exceptions` rules run as a small pipeline over the mutation exceptions.
      // Returning an array replaces the current list (used by `omit`), while
      // returning one exception appends it.
      if (hasResourceException && Array.isArray(config?.exceptions)) {
        for (const exceptionRule of config.exceptions) {
          const next = executeYieldable(
            exceptionRule,
            [{ ...ctx, exceptions: merged }],
            callbackInjector,
          );
          const normalized = normalizeExceptionList(next);
          if (!normalized) continue;
          merged = Array.isArray(next)
            ? normalized
            : [...merged, ...normalized];
        }
      }

      // `success` only fires when the mutation resolved without exception.
      if (
        status === 'resolved' &&
        !hasResourceException &&
        typeof config?.success === 'function'
      ) {
        const next = normalizeExceptionList(
          executeYieldable(
            config.success,
            [{ ...ctx, exceptions: merged }],
            callbackInjector,
          ),
        );
        if (next?.length) merged = [...merged, ...next];
      }

      // `exception` only fires on residual technical failures (not on
      // craft-exception responses, which flow through `exceptions`).
      if (status === 'exception' && typeof config?.exception === 'function') {
        const next = normalizeExceptionList(
          executeYieldable(
            config.exception,
            [{ ...ctx, exceptions: merged }],
            callbackInjector,
          ),
        );
        if (next?.length) merged = [...merged, ...next];
      }

      return merged;
    });

    const submitForm = function* () {
      setAttemptedSubmit();
      const validatedFormValue = validatedFormValueSignal();
      if (!validatedFormValue) return;
      if (!submitCraftResource) {
        console.warn(
          'No submit resource found for form submission. Please check that the resource is correctly passed to insertFormSubmit and that the formIdentifier (if used) is correct.',
        );
        return;
      }
      if (
        (config?.concurrency ?? 'exhaust') === 'exhaust' &&
        untracked(() => rawSubmitCraftResourceTarget()?.isLoading?.())
      ) {
        return;
      }
      yield* triggerSubmitResource(submitCraftResource, validatedFormValue);
    };

    yield* ɵexposeInsertionRecord({
      submit: submitForm,
      hasSubmitExceptions,
      submitExceptions,
    });
  };
}
