import { abstract, craftGen, craftService, queryParams, craftMethod } from '@craft-ts/core';
import { paginationQueryParams } from '../../../query-params.utils';

export const routePaginationQueryParams = craftGen(function* () {
  return yield* queryParams(
    'pagination',
    paginationQueryParams(),
    function* ({ patch, state }) {
      yield* craftMethod('nextPage', function* () {
        const current = yield* state();
        return yield* patch({ page: current.page + 1 });
      });
      yield* craftMethod('previousPage', function* () {
        const current = yield* state();
        return yield* patch({ page: Math.max(1, current.page - 1) });
      });
      yield* craftMethod('updatePageSize', function* (pageSize: number) {
        return yield* patch({ pageSize, page: 1 });
      });
    },
  );
});

type RoutePaginationQueryParamsRef = ReturnType<
  typeof routePaginationQueryParams
> extends Generator<infer _Yielded, infer Ref, infer _Next>
  ? Ref
  : never;

export const { RoutePaginationQueryParams, provideRoutePaginationQueryParams } =
  craftService(
    { name: 'RoutePaginationQueryParams', providedIn: 'abstract' },
    abstract<RoutePaginationQueryParamsRef>(),
  );
