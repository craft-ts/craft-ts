import { CraftToken } from './host/craft-compat';
import type { CraftQueryParams } from './host/craft-router-runtime';
import type { QueryParamsNavigationOptions } from './query-params';

export type QueryParamsDefaults = Pick<
  QueryParamsNavigationOptions,
  'history' | 'limitUrlUpdates' | 'queryParamsHandling' | 'preserveFragment'
> & {
  processUrlSearchParams?: (params: CraftQueryParams) => CraftQueryParams;
};
export const QUERY_DEFAULTS = new CraftToken<QueryParamsDefaults>(
  'QueryParamsDefaults',
);
export function withQueryParamsDefaults(defaults: QueryParamsDefaults) {
  return { provide: QUERY_DEFAULTS, useValue: defaults };
}
export function isQueryDefaults(
  feature: unknown,
): feature is ReturnType<typeof withQueryParamsDefaults> {
  return (
    !!feature &&
    typeof feature === 'object' &&
    'provide' in feature &&
    feature.provide === QUERY_DEFAULTS
  );
}
