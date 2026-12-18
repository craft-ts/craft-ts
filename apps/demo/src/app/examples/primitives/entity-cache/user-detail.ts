import {
  button,
  craftComponent,
  div,
  heading,
  p,
  span,
  type Input,
} from '@craft-ts/component';
import {
  craftComputed,
  craftMethod,
  craftService,
  insertEntityCache,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
  withProviders,
  type CraftServiceInput,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { StatusComponent } from '../../../ui/status.component';
import { example } from '../../shared/example.style';
import { UsersApi } from './users-api';
import { UsersCache } from './users-cache';

export const { EntityCacheUserDetail, provideEntityCacheUserDetail } =
  craftService(
    { name: 'EntityCacheUserDetail', providedIn: 'toProvide' },
    function* (inputs: {
      readonly $provided: { readonly userId: CraftServiceInput<number> };
    }) {
      const { userId } = inputs.$provided;

      const renameEntityUser = yield* mutation('renameEntityUser', {
        method: (input: { id: number; name: string }) => input,
        loader: function* ({ params }) {
          return yield* UsersApi.renameUser(params);
        },
      });

      // Starts from the listed user, then follows what its own load says. A
      // rename made here reaches the list through the cache.
      const entityUserRequest = yield* query(
        'entityUserRequest',
        {
          params: userId,
          loader: function* ({ params }) {
            return yield* UsersApi.loadUser(params);
          },
        },
        insertQueryPipe(
          insertEntityCache(UsersCache, { entity: ({ params }) => params }),
          insertReactOnMutation(renameEntityUser, {
            patch: { name: ({ mutationParams }) => mutationParams.name },
          }),
          function* ({ insertions }) {
            yield* craftComputed('name', function* () {
              return (yield* insertions.entity())?.name ?? '';
            });
            // A listed user has no email yet: only the loader knows it.
            yield* craftComputed('email', function* () {
              const user = yield* insertions.entity();
              return user && 'email' in user ? user.email : '…';
            });
          },
        ),
      );

      yield* craftMethod('renameShown', function* () {
        const user = yield* entityUserRequest.entity();
        if (user)
          yield* renameEntityUser.mutate({
            id: user.id,
            name: `${user.name}!`,
          });
      });
    },
  );

const UserDetail = craftComponent(
  'EntityCacheUserDetailPage',
  (_inputs: { readonly userId: Input<number> }) =>
    div({ class: example.card, 'data-testid': 'detail' }, [
      heading({ class: example.title }, [
        'Detail ',
        StatusComponent({
          status: EntityCacheUserDetail.entityUserRequest.status,
        }),
      ]),
      p({ class: example.result }, [
        span(
          { 'data-testid': 'detail-name' },
          EntityCacheUserDetail.entityUserRequest.name,
        ),
        ' · ',
        span(
          { 'data-testid': 'detail-email' },
          EntityCacheUserDetail.entityUserRequest.email,
        ),
      ]),
      button(
        'RenameUser',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'primary',
          click: EntityCacheUserDetail.renameShown,
        },
        'Rename',
      ),
    ]),
).pipe(
  withProviders(({ userId }) => [provideEntityCacheUserDetail({ userId })]),
);

export default UserDetail;
