import { type Signal } from './host/craft-compat';
import {
  type CraftServiceProvider,
  ɵcraftValueService,
  ɵresolveOptionalService,
  ɵSERVICE_NOT_FOUND,
} from './craft-service';
import { rawReactiveFacade } from './reactive-read';

export type PrimitiveMethodRuntimeKind =
  | 'state'
  | 'query'
  | 'asyncProcess'
  | 'mutation'
  | 'queryParams';

export type PrimitiveMethodRuntimeContext<
  Kind extends PrimitiveMethodRuntimeKind = PrimitiveMethodRuntimeKind,
> = Readonly<{
  kind: Kind;
  get(): unknown;
  set(value: unknown): unknown;
  update(updater: (current: unknown) => unknown): unknown;
  patch(updater: (current: unknown) => object): unknown;
  originalSource: string;
}>;

export type QueryMethodRuntimeContext = PrimitiveMethodRuntimeContext<'query'>;
export type AsyncProcessMethodRuntimeContext =
  PrimitiveMethodRuntimeContext<'asyncProcess'>;
export type MutationMethodRuntimeContext =
  PrimitiveMethodRuntimeContext<'mutation'>;
export type QueryParamsMethodRuntimeContext =
  PrimitiveMethodRuntimeContext<'queryParams'>;

type PrimitiveInsertionContext = Readonly<{
  state: Signal<unknown>;
  set(value: unknown): unknown;
  update(updater: (current: unknown) => unknown): unknown;
  patch(updater: (current: unknown) => object): unknown;
}>;

const primitiveMethodRuntimeContextService = ɵcraftValueService(
  { name: 'PrimitiveMethodRuntimeContext', providedIn: 'toProvide' },
  (inputs: { $provided?: PrimitiveMethodRuntimeContext }) => inputs.$provided,
) as unknown as {
  PrimitiveMethodRuntimeContext: () => Generator<
    unknown,
    PrimitiveMethodRuntimeContext | undefined,
    unknown
  >;
  providePrimitiveMethodRuntimeContext: (
    value: PrimitiveMethodRuntimeContext,
  ) => CraftServiceProvider;
  PRIMITIVE_METHOD_RUNTIME_CONTEXT_META_DATA: {
    inject(): PrimitiveMethodRuntimeContext | undefined;
  };
};

export function injectPrimitiveMethodRuntimeContext():
  | PrimitiveMethodRuntimeContext
  | undefined {
  try {
    // Asked for at every call of every function the dev tools wrap, and absent
    // from nearly all of them: a miss is a value here, never a thrown Error
    // (each one costs a stack trace; a page of templates made hundreds of
    // thousands of them in seconds).
    const context = ɵresolveOptionalService(
      primitiveMethodRuntimeContextService.PRIMITIVE_METHOD_RUNTIME_CONTEXT_META_DATA,
    );
    return context === ɵSERVICE_NOT_FOUND
      ? undefined
      : (context as PrimitiveMethodRuntimeContext | undefined);
  } catch {
    // No injection context at all.
    return undefined;
  }
}

export function injectQueryMethodRuntimeContext():
  | QueryMethodRuntimeContext
  | undefined {
  return injectRuntimeContextFor('query');
}

export function injectAsyncProcessMethodRuntimeContext():
  | AsyncProcessMethodRuntimeContext
  | undefined {
  return injectRuntimeContextFor('asyncProcess');
}

export function injectMutationMethodRuntimeContext():
  | MutationMethodRuntimeContext
  | undefined {
  return injectRuntimeContextFor('mutation');
}

export function injectQueryParamsMethodRuntimeContext():
  | QueryParamsMethodRuntimeContext
  | undefined {
  return injectRuntimeContextFor('queryParams');
}

export function ɵprovidePrimitiveMethodRuntimeContext(
  kind: PrimitiveMethodRuntimeKind,
  context: PrimitiveInsertionContext,
  originalFactory: (...args: never[]) => unknown,
): CraftServiceProvider {
  return primitiveMethodRuntimeContextService.providePrimitiveMethodRuntimeContext(
    {
      kind,
      get: () => rawReactiveFacade(context.state)(),
      set: (value: unknown) => context.set(value),
      update: (updater: (current: unknown) => unknown) =>
        context.update(updater),
      patch: (updater: (current: unknown) => object) => context.patch(updater),
      originalSource: originalFactory.toString(),
    } satisfies PrimitiveMethodRuntimeContext,
  );
}

function injectRuntimeContextFor<Kind extends PrimitiveMethodRuntimeKind>(
  kind: Kind,
): PrimitiveMethodRuntimeContext<Kind> | undefined {
  const context = injectPrimitiveMethodRuntimeContext();
  return context?.kind === kind
    ? (context as PrimitiveMethodRuntimeContext<Kind>)
    : undefined;
}
