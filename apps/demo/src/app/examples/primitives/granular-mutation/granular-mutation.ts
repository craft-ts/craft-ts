import {
  button,
  craftComponent, withProviders,
  div,
  forNode,
  main,
  option,
  select,
  pendingNode,
  span,
  table,
  thead,
  th,
  td,
  heading,
  tr,
  tbody,
} from '@craft-ts/component';
import {
  craftService,
  insertQueryPipe,
  insertStoragePersister,
  craftUnique,
  insertPaginationPlaceholderData,
  insertReactOnMutation,
  mutation,
  query,
  queryParams,
  craftMethod,
} from '@craft-ts/core';
import { paginationQueryParams } from '../../../query-params.utils';
import { StatusComponent } from '../../../ui/status.component';
import { ApiService, type User } from './api.service';
import { eventValue } from '../../../event-value';
import { example } from '../../shared/example.style';
import { buttonUi } from '@craft-ts/ui/style';

export const { GranularMutationView, provideGranularMutationView } =
  craftService(
    { name: 'granularMutationView', providedIn: 'toProvide' },
    function* () {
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

      const updateUserName = yield* mutation('updateUserName', {
        method: (user: User) => ({ ...user, name: `${user.name}-` }),
        identifier: ({ id }) => id,
        loader: function* ({ params }) {
          return yield* ApiService.updateItem(params);
        },
      });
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
          insertStoragePersister(
            craftUnique({
              storeName: 'demo-app',
              key: 'granular',
            }),
          ),
          insertReactOnMutation(updateUserName, {
            filter: ({ mutationIdentifier, queryResource }) =>
              queryResource
                .value()
                ?.some(({ id }) => id === mutationIdentifier) ?? false,
            optimisticUpdate: ({
              queryResource,
              mutationIdentifier,
              mutationParams,
            }) =>
              (queryResource.value() ?? []).map((user) =>
                user.id === mutationIdentifier ? mutationParams : user,
              ),
          }),
          // Last on purpose: the pipe can only infer the outputs of
          // `insertPaginationPlaceholderData` (a generic factory) when no
          // later member depends on them.
          insertPaginationPlaceholderData({ initialValue: Array<User>() }),
        ),
      );
    },
  );

const GranularMutation = craftComponent(
  'GranularMutation',
  () => div({ class: example.page }, [
        main([
          div([
            div({ class: example.panel }, [
              heading({ class: example.title }, [
                'User Management: ',
                // `currentPageStatus` is a settled read: it suspends whenever the
                // page on screen has no value of its own. Its own boundary keeps
                // the suspension off the rows, which the placeholder insertion
                // keeps showing across a page change.
                span({}, [
                  StatusComponent({
                    status: GranularMutationView.usersQuery.currentPageStatus,
                  }),
                ]).pipe(pendingNode({ fallback: () => span({}, '⏳') })),
              ]),
              div([
                table({ class: example.table }, [
                  thead( [
                    tr({ class: example.tableRow }, [th({ class: example.th }, 'ID'), th({ class: example.th }, 'Name'), th({ class: example.th }, 'Action')]),
                  ]),
                  tbody(
                    forNode(
                      GranularMutationView.usersQuery.currentPageData,
                      { track: (user) => user.id },
                      (user) =>
                        tr({ class: example.tableRow }, [
                          td({ class: example.td }, function* () {
                            return (yield* user()).id;
                          }),
                          td({ class: example.td }, function* () {
                            return (yield* user()).name;
                          }),
                          td({ class: example.td }, button(
                              'UpdateUserName',
                              { type: 'button',
                                class: buttonUi.root,
                                'data-variant': 'tonal',
                                'data-testid': 'update-user',
                                disabled: function* () {
                                  // Read through the row's own mutation entry,
                                  // as the status badge below does: the entry's
                                  // status is the reactive reader it exposes.
                                  return (
                                    (yield* (
                                      yield* GranularMutationView.updateUserName.selectOrCreate(
                                        (yield* user()).id,
                                      )
                                    ).status()) === 'loading'
                                  );
                                },
                                *click() {
                                  yield* GranularMutationView.updateUserName.mutate(yield* user());
                                },
                              },
                              [
                                'Update Name',
                                StatusComponent({
                                  status: function* () {
                                    return yield* (
                                      yield* GranularMutationView.updateUserName.selectOrCreate(
                                        (yield* user()).id,
                                      )
                                    ).status();
                                  },
                                }),
                              ],
                            ),
                          ),
                        ]),
                    ),
                  ),
                ]),
              ]),
              div({ class: example.pagination, 'data-testid': 'pagination' }, [
                select(
                  'PageSize',
                  {
                    class: example.pageSize,
                    'aria-label': 'Page size',
                    value: function* () {
                      return String((yield* GranularMutationView.pagination()).pageSize);
                    },
                    change: function* (event: Event) {
                      yield* GranularMutationView.pagination.updatePageSize(
                        Number(eventValue(event)),
                      );
                    },
                  },
                  [2, 4, 8, 16].map((size) =>
                    option(
                      {
                        value: String(size),
                        selected: function* () {
                          return size === (yield* GranularMutationView.pagination()).pageSize;
                        },
                      },
                      size,
                    ),
                  ),
                ),
                button(
                  'PreviousPage',
                  { type: 'button', class: buttonUi.root, 'data-variant': 'secondary', click: GranularMutationView.pagination.previousPage },
                  'Previous',
                ),
                span(
                  'CurrentPage',
                  { class: example.currentPage, 'data-testid': 'current-page' },
                  function* () {
                    return (yield* GranularMutationView.pagination()).page;
                  },
                ),
                button(
                  'NextPage',
                  { type: 'button', class: buttonUi.root, 'data-variant': 'secondary', click: GranularMutationView.pagination.nextPage },
                  'Next',
                ),
              ]),
            ]),
          ]),
        ]),
      ]),
).pipe(withProviders([provideGranularMutationView()]));

export default GranularMutation;
