import {
  button,
  craftComponent,
  div,
  forNode,
  heading,
  headingSection,
  li,
  p,
  ul,
} from '@craft-ts/component';
import {
  craftMethod,
  craftService,
  insertEntityCache,
  query,
  state,
  withProviders,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { StatusComponent } from '../../../ui/status.component';
import { example } from '../../shared/example.style';
import UserDetail from './user-detail';
import { NO_USERS, type UserSummary } from './fake-server';
import { UsersApi } from './users-api';
import { UsersCache, provideEntityCacheUsersCache } from './users-cache';

const NO_OPENED: readonly number[] = [];

export const { EntityCacheList, provideEntityCacheList } = craftService(
  { name: 'EntityCacheList', providedIn: 'toProvide' },
  function* () {
    // The user whose detail is open: none, or one.
    yield* state('opened', NO_OPENED, function* ({ set }) {
      yield* craftMethod('open', ({ id }: UserSummary) => set([id]));
    });

    // The list feeds the cache with every user it loads.
    yield* query(
      'entityUsersRequest',
      {
        params: () => true,
        defaultValue: NO_USERS,
        loader: function* () {
          return yield* UsersApi.listUsers();
        },
      },
      insertEntityCache(UsersCache, { entities: (users) => users }),
    );
  },
);

const EntityCache = craftComponent('EntityCache', () =>
  div({ class: example.page }, [
    div({ class: example.card }, [
      heading({ class: example.title }, [
        'Users ',
        StatusComponent({
          status: EntityCacheList.entityUsersRequest.status,
        }),
      ]),
      ul(
        { 'data-testid': 'users' },
        forNode(
          EntityCacheList.entityUsersRequest.entities,
          { track: (user) => user.id },
          (user) =>
            li([
              button(
                'SelectUser',
                {
                  type: 'button',
                  class: buttonUi.root,
                  'data-variant': 'secondary',
                  'data-testid': 'select-user',
                  click: function* () {
                    yield* EntityCacheList.opened.open(yield* user());
                  },
                },
                function* () {
                  return (yield* user()).name;
                },
              ),
            ]),
        ),
      ),
    ]),
    headingSection([
      forNode(EntityCacheList.opened, { track: (id) => id }, (id) =>
        UserDetail({ userId: id }),
      ),
    ]),
    p(
      { class: example.note },
      'The list is read once: the detail of a listed user shows its name at once, then its email. Reload the page to start from the users the last visit kept.',
    ),
  ]),
).pipe(
  withProviders(() => [
    provideEntityCacheUsersCache(),
    provideEntityCacheList(),
  ]),
);

export default EntityCache;
