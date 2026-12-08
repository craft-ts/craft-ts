import {
  inject,
  CraftInjector,
  isSignal,
  runInCraftContext,
} from './host/craft-compat';
import { isGenerator } from './craft-generator-runtime';
import { injectFnWrapper } from './fn-wrapper';
import { ɵcreateHostTaggedInjector } from './craft-service';
import { isSource } from './util/util';
import {
  createYieldableInsertionMethod,
  isCraftMethod,
  isNonYieldableInsertionMethod,
  isYieldableMethod,
  type YieldableInsertionMethods,
} from './yieldable';
import {
  isYieldableReactiveValue,
  nameInsertedReactiveValue,
} from './reactive-read';
import {
  isCraftExposeRequest,
  stripExposeRequest,
  type InsertionOutputs,
} from './craft-primitive-gen';
import {
  ɵinsertionExposeRequest,
  ɵinsertionNotGeneratorError,
  ɵinsertionReturnedValueError,
  type InsertionGenerator,
} from './insertion-runtime';

// `craftPipe` composes several insertions into ONE, with the primitive's
// context passed EXPLICITLY:
// `primitive(config, function* (context) { yield* craftPipe(context, m1, m2); })`.
//
// Why explicit context: the outer insertion is context-sensitive, so the
// primitive types `context` concretely BEFORE the pipe call is resolved, and
// the pipe's `Ctx` generic infers from a VALUE argument. No per-primitive
// alias, no conditional resource/by-id handling, and the pipe also works
// INSIDE `insertSelect` (each level re-passes its own context).
//
// In member parameter types, `Ctx` is wrapped in `NoInfer` so member
// arguments (e.g. non-higher-order factories) can never pollute the context
// inference; only the `context` argument is an inference source.

// Primitives type `insertions` as `keyof P extends string ? P : never`;
// normalize `never` (empty previous outputs) back to `{}` before merging.
type NormalizeIns<T> = [T] extends [never] ? {} : T;
type CtxWithIns<Ctx, I> = Omit<Ctx, 'insertions'> & {
  insertions: YieldableInsertionMethods<I>;
};
// The previous outputs a member sees: the primitive's own `insertions` plus the
// earlier members' (`I`, whose `Yielded` union already types a name exposed by
// several members as the union of their refs). A name present on both sides is
// merged as a union too, never intersected (`{ tag: 'a' } & { tag: 2 }` would
// be `never`): at runtime the later one wins, but a yield type does not prove
// the yield ran (`if (override) yield* craftExpose(...)`).
type MergeOutputs<A, B> = 0 extends 1 & A
  ? any
  : 0 extends 1 & B
    ? any
    : [keyof A & keyof B] extends [never]
      ? A & B
      : Omit<A, keyof B> &
          Omit<B, keyof A> & {
            [Key in keyof A & keyof B]: A[Key] | B[Key];
          };
type MergedIns<Ctx extends { insertions?: any }, I> = MergeOutputs<
  NormalizeIns<Ctx['insertions']>,
  I
>;

/**
 * Composes several insertions into a single one, for ANY primitive
 * (`query`, `mutation`, `asyncProcess`, `state`, `queryParams`) and for the
 * nested insertions of `insertSelect`.
 *
 * ```typescript
 * const users = yield* query(config, function* (context) {
 *   yield* craftPipe(
 *     context,
 *     insertStoragePersister(craftUnique({ storeName: 'app', key: 'users' })),
 *     insertReactOnMutation(deleteUser, { ... }),
 *   );
 * });
 * ```
 *
 * Semantics are identical to passing the members directly:
 * - members run left to right,
 * - each member sees the previous members' exposures on `context.insertions`,
 * - the pipe exposes the union of all members' exposures (on a name conflict
 *   the rightmost member wins at runtime; the type is the union of the
 *   members' values, since a yield type does not prove the yield ran),
 * - tracked dependencies (primitive generator yields, craft-service yields)
 *   are the union of all members',
 * - each member factory is individually wrapped with the fn-wrapper chain
 *   (correlation-id tracking, app snapshots observe each member).
 */
export function craftPipe<
  Ctx extends { insertions?: any },
  Y1 = never,
  Y2 = never,
>(
  context: Ctx,
  m1: (context: NoInfer<Ctx>) => InsertionGenerator<Y1>,
  m2: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1>>
    >,
  ) => InsertionGenerator<Y2>,
): InsertionGenerator<Y1 | Y2>;
export function craftPipe<
  Ctx extends { insertions?: any },
  Y1 = never,
  Y2 = never,
  Y3 = never,
>(
  context: Ctx,
  m1: (context: NoInfer<Ctx>) => InsertionGenerator<Y1>,
  m2: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1>>
    >,
  ) => InsertionGenerator<Y2>,
  m3: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2>>
    >,
  ) => InsertionGenerator<Y3>,
): InsertionGenerator<Y1 | Y2 | Y3>;
export function craftPipe<
  Ctx extends { insertions?: any },
  Y1 = never,
  Y2 = never,
  Y3 = never,
  Y4 = never,
>(
  context: Ctx,
  m1: (context: NoInfer<Ctx>) => InsertionGenerator<Y1>,
  m2: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1>>
    >,
  ) => InsertionGenerator<Y2>,
  m3: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2>>
    >,
  ) => InsertionGenerator<Y3>,
  m4: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3>>
    >,
  ) => InsertionGenerator<Y4>,
): InsertionGenerator<Y1 | Y2 | Y3 | Y4>;
export function craftPipe<
  Ctx extends { insertions?: any },
  Y1 = never,
  Y2 = never,
  Y3 = never,
  Y4 = never,
  Y5 = never,
>(
  context: Ctx,
  m1: (context: NoInfer<Ctx>) => InsertionGenerator<Y1>,
  m2: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1>>
    >,
  ) => InsertionGenerator<Y2>,
  m3: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2>>
    >,
  ) => InsertionGenerator<Y3>,
  m4: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3>>
    >,
  ) => InsertionGenerator<Y4>,
  m5: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3 | Y4>>
    >,
  ) => InsertionGenerator<Y5>,
): InsertionGenerator<Y1 | Y2 | Y3 | Y4 | Y5>;
export function craftPipe<
  Ctx extends { insertions?: any },
  Y1 = never,
  Y2 = never,
  Y3 = never,
  Y4 = never,
  Y5 = never,
  Y6 = never,
>(
  context: Ctx,
  m1: (context: NoInfer<Ctx>) => InsertionGenerator<Y1>,
  m2: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1>>
    >,
  ) => InsertionGenerator<Y2>,
  m3: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2>>
    >,
  ) => InsertionGenerator<Y3>,
  m4: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3>>
    >,
  ) => InsertionGenerator<Y4>,
  m5: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3 | Y4>>
    >,
  ) => InsertionGenerator<Y5>,
  m6: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3 | Y4 | Y5>>
    >,
  ) => InsertionGenerator<Y6>,
): InsertionGenerator<Y1 | Y2 | Y3 | Y4 | Y5 | Y6>;
export function craftPipe<
  Ctx extends { insertions?: any },
  Y1 = never,
  Y2 = never,
  Y3 = never,
  Y4 = never,
  Y5 = never,
  Y6 = never,
  Y7 = never,
>(
  context: Ctx,
  m1: (context: NoInfer<Ctx>) => InsertionGenerator<Y1>,
  m2: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1>>
    >,
  ) => InsertionGenerator<Y2>,
  m3: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2>>
    >,
  ) => InsertionGenerator<Y3>,
  m4: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3>>
    >,
  ) => InsertionGenerator<Y4>,
  m5: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3 | Y4>>
    >,
  ) => InsertionGenerator<Y5>,
  m6: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3 | Y4 | Y5>>
    >,
  ) => InsertionGenerator<Y6>,
  m7: (
    context: CtxWithIns<
      NoInfer<Ctx>,
      MergedIns<NoInfer<Ctx>, InsertionOutputs<Y1 | Y2 | Y3 | Y4 | Y5 | Y6>>
    >,
  ) => InsertionGenerator<Y7>,
): InsertionGenerator<Y1 | Y2 | Y3 | Y4 | Y5 | Y6 | Y7>;
export function* craftPipe(
  context: { insertions?: Record<string, unknown> },
  ...members: Array<(context: any) => unknown>
): Generator<unknown, void, unknown> {
  // This generator is driven by the primitive's insertion runtime, inside
  // the insertion injector: inject() is available on the first synchronous
  // segment. Capture the fn-wrapper adapter here so each member keeps its own
  // wrapping (per-member observability), exactly like the primitives' own
  // insertion loop.
  const wrap = injectFnWrapper();
  const injector = inject(CraftInjector);
  let acc: Record<string, unknown> = {};
  let exposedAcc: Record<string, unknown> = {};
  for (const member of members) {
    const wrappedMember = wrap(member);
    const result = wrappedMember({
      ...context,
      insertions: { ...(context.insertions ?? {}), ...exposedAcc },
    });
    if (!isGenerator(result)) {
      throw ɵinsertionNotGeneratorError('craftPipe');
    }
    // Drive the member ourselves: its exposures are recorded (the next
    // members read them on `insertions`) and stripped, so the pipe exposes
    // the merged result once, rightmost winning.
    const rawOutput: Record<string, unknown> = {};
    let current = result.next();
    while (!current.done) {
      const yielded = current.value;
      if (isCraftExposeRequest(yielded)) {
        if (Object.prototype.hasOwnProperty.call(rawOutput, yielded.name)) {
          throw new Error(
            `craftPipe: an insertion exposes "${yielded.name}" twice. Rename one, or keep it internal with craftPrivate(...).`,
          );
        }
        rawOutput[yielded.name] = yielded.ref;
        current = result.next(yield stripExposeRequest(yielded));
        continue;
      }
      current = result.next(yield yielded);
    }
    if (current.value !== undefined) {
      throw ɵinsertionReturnedValueError('craftPipe');
    }
    acc = { ...acc, ...rawOutput };

    const nextExposed = Object.entries(rawOutput).reduce(
      (previous, [key, value]) => {
        if (isYieldableReactiveValue(value)) {
          previous[key] = nameInsertedReactiveValue(
            value,
            key,
            'craftPipe',
            `craftPipe.${key}`,
          );
          return previous;
        }

        if (isCraftMethod(value)) {
          previous[key] = createYieldableInsertionMethod(
            value as (...args: unknown[]) => unknown,
            {
              injector,
              invalidYieldErrorMessage: CRAFT_PIPE_INVALID_YIELD,
              multipleAppStartErrorMessage: CRAFT_PIPE_APP_START,
              onAppStartNotSupportedErrorMessage: CRAFT_PIPE_APP_START,
            },
          );
          return previous;
        }

        if (isSource(value) || isSignal(value) || isYieldableMethod(value)) {
          previous[key] = value;
          return previous;
        }

        if (
          typeof value === 'function' &&
          !isNonYieldableInsertionMethod(value)
        ) {
          const methodInjector = ɵcreateHostTaggedInjector(
            injector,
            `method:${key}`,
          );
          const wrappedFn = runInCraftContext(methodInjector, () =>
            injectFnWrapper()(value as (...args: unknown[]) => unknown),
          );
          previous[key] = createYieldableInsertionMethod(wrappedFn, {
            injector: methodInjector,
            invalidYieldErrorMessage: CRAFT_PIPE_INVALID_YIELD,
            multipleAppStartErrorMessage: CRAFT_PIPE_APP_START,
            onAppStartNotSupportedErrorMessage: CRAFT_PIPE_APP_START,
          });
          return previous;
        }

        previous[key] = value;
        return previous;
      },
      {} as Record<string, unknown>,
    );
    exposedAcc = { ...exposedAcc, ...nextExposed };
  }
  for (const [name, ref] of Object.entries(acc)) {
    yield ɵinsertionExposeRequest(name, ref);
  }
}

const CRAFT_PIPE_INVALID_YIELD =
  'craftPipe insertion method generators can only yield craftService dependencies or exposed dependency helpers.';
const CRAFT_PIPE_APP_START =
  'craftPipe insertion methods do not support onAppStart(...).';
