import {
  button,
  craftComponent,
  div,
  forNode,
  ifNode,
  option,
  select,
  span,
  heading,
  td,
  tr,
  table,
  tbody,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  insertQueryCache,
  craftUnique,
  insertPaginationPlaceholderData,
  insertQueryPipe,
  query,
  queryParams,
  craftComputed,
  craftMethod,
} from '@craft-ts/core';
import { paginationQueryParams } from '../../../query-params.utils';
import { StatusComponent } from '../../../ui/status.component';
import { ApiService, type User } from './api.service';
import { example } from '../../shared/example.style';
import { buttonUi } from '@craft-ts/ui/style';

export const { ListWithPaginationView, provideListWithPaginationView } =
  craftService(
    { name: 'listWithPaginationView', providedIn: 'toProvide' },
    function* () {
      // eslint-disable-next-line craft-ts/no-query-params-outside-route -- demonstrates the queryParams primitive in a service; the route form of this list is the `query-params` demo
      const pagination = yield* queryParams(
        'pagination',
        paginationQueryParams(),
        function* ({ patch, state }) {
          yield* craftMethod('nextPage', function* () {
            const _state = yield* state();
            return yield* patch({ page: _state.page + 1 });
          });
          yield* craftMethod('previousPage', function* () {
            const _state = yield* state();
            return yield* patch({ page: Math.max(1, _state.page - 1) });
          });
          yield* craftMethod('updatePageSize', function* (pageSize: number) {
            return yield* patch({ pageSize, page: 1 });
          });
        },
      );
      // eslint-disable-next-line craft-ts/prefer-insert-entity-cache -- a page of a pagination: no other query reads one of its users
      yield* query(
        'usersQuery',
        {
          params: pagination,
          identifier: ({ page, pageSize }) => `${page}-${pageSize}`,
          loader: function* ({ params }) {
            return yield* ApiService.getDataList(params);
          },
        },
        insertQueryPipe(
          insertQueryCache(
            craftUnique({
              storeName: 'demo-app',
              key: 'list-with-pagination',
            }),
          ),
          insertPaginationPlaceholderData(
            { initialValue: Array<User>() },
            function* ({ currentPageStatus }) {
              yield* craftComputed('isCurrentPageResolved', function* () {
                return (yield* currentPageStatus()) === 'resolved';
              });
            },
          ),
        ),
      );
    },
  );

const ListWithPagination = craftComponent('ListWithPagination', () =>
  // The placeholder insertion answers `loading` itself: the table keeps the
  // previous page's rows and the badge reads the status, which never suspends.
  // No `asyncStateNode` or `pendingNode` is needed around either.
  div({ class: example.panel }, [
    heading({ class: example.title }, [
      'User Management: ',
      span({}, [
        StatusComponent({
          status: ListWithPaginationView.usersQuery.currentPageStatus,
        }),
      ]),
    ]),
    table(
      { class: example.table },
      tbody(
        forNode(
          ListWithPaginationView.usersQuery.currentPageData,
          {
            track: (user) => user.id,
            empty: () =>
              tr(
                td(
                  { class: example.td },
                  ifNode(
                    ListWithPaginationView.usersQuery.isCurrentPageResolved,
                    () => 'No users found',
                    () => 'Loading…',
                  ),
                ),
              ),
          },
          (user) =>
            tr({ class: example.tableRow }, [
              td({ class: example.td }, function* () {
                return (yield* user()).id;
              }),
              td({ class: example.td }, function* () {
                return (yield* user()).name;
              }),
            ]),
        ),
      ),
      // The empty slot only shows on the very first load: once a page has been
      // shown, the placeholder keeps `currentPageData` non-empty.
    ),
    div({ class: example.pagination, 'data-testid': 'pagination' }, [
      select(
        'PageSize',
        {
          class: example.pageSize,
          'aria-label': 'Page size',
          value: function* () {
            return String(
              (yield* ListWithPaginationView.pagination()).pageSize,
            );
          },
          change: function* (event) {
            yield* ListWithPaginationView.pagination.updatePageSize(
              Number(event.currentTarget.value),
            );
          },
        },
        [2, 4, 8, 16].map((size) =>
          option(
            {
              value: String(size),
              selected: function* () {
                return (
                  size === (yield* ListWithPaginationView.pagination()).pageSize
                );
              },
            },
            size,
          ),
        ),
      ),
      button(
        'PreviousPage',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          click: ListWithPaginationView.pagination.previousPage,
        },
        'Previous',
      ),
      span(
        'CurrentPage',
        { class: example.currentPage, 'data-testid': 'current-page' },
        function* () {
          return (yield* ListWithPaginationView.pagination()).page;
        },
      ),
      button(
        'NextPage',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          click: ListWithPaginationView.pagination.nextPage,
        },
        'Next',
      ),
    ]),
  ]),
).pipe(withProviders(() => [provideListWithPaginationView()]));

export default ListWithPagination;
