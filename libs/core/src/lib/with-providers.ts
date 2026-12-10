import type { CraftServiceProvider } from './craft-service/service-types';

/** Internal protocol shared by the hosts that accept `withProviders`. */
export const PROVIDERS_CALLBACK = Symbol('craft-providers-callback');

/**
 * A provider declaration whose input comes from the host's `.pipe(...)`.
 * Keep the callback a function-valued property (not a method): a callback
 * requiring inputs must not be accepted by a host that supplies none.
 */
export type ProvidersOperator<
  Input,
  Providers extends
    readonly CraftServiceProvider[] = readonly CraftServiceProvider[],
> = {
  readonly [PROVIDERS_CALLBACK]: (input: Input) => Providers;
};

/**
 * Declares the providers of a primitive, application or component scope.
 * Primitives and applications have no inputs. An application reads the list
 * when applied; a primitive reads it when created. A component callback may
 * receive the typed input readers of its template; that list is built once per
 * mounted instance. A component callback with no parameters is read when applied.
 *
 * The provider list stays fixed for the lifetime of the scope. To vary a value
 * with a component input, pass the reader to the service rather than reading a
 * snapshot or varying the list itself.
 *
 * The list type may be given alone, `withProviders<readonly [X]>(() => [x()])`:
 * the input then defaults to `unknown`, a callback reading none, which any host
 * accepts. To type the input too, give it second:
 * `withProviders<readonly [X], Inputs>(...)`. Inferred, neither is written.
 */
export function withProviders<
  const Providers extends readonly CraftServiceProvider[],
  Input = unknown,
>(providers: (input: Input) => Providers): ProvidersOperator<Input, Providers> {
  return { [PROVIDERS_CALLBACK]: providers };
}
