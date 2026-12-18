import { craftMethod, routeQueryParams } from '@craft-ts/core';
import { paginationQueryParams } from '../../../query-params.utils';

export const routePaginationQueryParams = routeQueryParams(
  'routePagination',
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
