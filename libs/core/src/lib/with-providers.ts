import type { Provider } from './host/craft-compat';
import {
  ɵprimitiveProvidersOperator,
  type PrimitiveProvidersOperator,
} from './craft-primitive-gen';

/**
 * Declares the providers of a scope, applied through `.pipe(...)`:
 *
 * ```ts
 * yield* query('users', { params: () => true, loader: ... }).pipe(
 *   withProviders(() => [provideUserApi()]),
 * );
 * ```
 *
 * The callback is read once, when the primitive is created. The services it
 * provides leave the dependencies of what it is piped on.
 */
export function withProviders<const Providers extends readonly Provider[]>(
  providers: () => Providers,
): PrimitiveProvidersOperator<Providers> {
  return ɵprimitiveProvidersOperator(providers);
}
