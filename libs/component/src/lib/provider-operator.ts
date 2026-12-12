import type { CraftServiceProvider } from '@craft-ts/core';
import { craftDirective } from './directive';
import { COMPONENT_OPERATOR, type ComponentOperator } from './types';

/**
 * The operator of a provider scope: a list known where the operator is applied
 * (`providers`), or one built once per rendered instance (`componentProviders`).
 */
export function providersOperator<
  Providers extends readonly CraftServiceProvider[],
>(
  definition:
    | { readonly providers: Providers }
    | { readonly componentProviders: (inputs: object) => Providers },
): ComponentOperator<Providers> {
  const operator = craftDirective(
    'withProviders',
    {},
    {},
    definition,
  ) as unknown as ComponentOperator<Providers>;

  Object.defineProperty(operator, COMPONENT_OPERATOR, {
    value: { kind: 'providers', ...definition },
    enumerable: false,
  });
  return operator;
}
