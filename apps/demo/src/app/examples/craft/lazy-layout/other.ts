import { craftComponent, div, p } from '@craft-ts/component';
import {
  withProviders,
  craftException,
  CraftHttpClient,
  craftService,
  query,
  craftExpose,
  craftComputed,
} from '@craft-ts/core';
import type { User } from '../../primitives/query/api.service';
import { OtherService, provideOtherService } from './to-provide.service';

const { UsersApiOnError } = craftService(
  { name: 'UsersApiOnError', providedIn: 'global' },
  function* () {
    const users = yield* CraftHttpClient.get(({ response }) => ({
      url: 'users',
      success: response<User[]>(),
      exceptions: [
        function* ({ status, code, content }) {
          if (
            (yield* status(400)) &&
            (yield* code('PASSWORD_REQUIRED')) &&
            (yield* content('Password is required'))
          ) {
            return craftException(
              { _tag: 'PASSWORD_REQUIRED', scope: 'AuthApi' },
              { field: 'password' },
            );
          }
          return;
        },
      ],
    }));
    // oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- a fixture list of the lazy-layout example: no other query reads one of its users
    yield* query('query', {
      params: () => true,
      loader: function* () {
        return users();
      },
    });
    yield* craftExpose('users', users);
  },
);

const { Test2 } = craftService(
  { name: 'test2', providedIn: 'global' },
  function* () {
    // Nothing to expose.
  },
);

export const { OtherView, provideOtherView } = craftService(
  { name: 'otherView', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('other', yield* OtherService());
    const users = yield* UsersApiOnError();
    yield* craftExpose('users', users);
    yield* craftComputed('queryStatusLabel', function* () {
      return `Query status: ${yield* users.query.status()}`;
    });
    yield* craftExpose('test', yield* Test2());
  },
);

export const OtherComponent = craftComponent('OtherComponent', () =>
  div([p(OtherView.other.getValue), p(OtherView.queryStatusLabel)]),
).pipe(withProviders(() => [provideOtherView(), provideOtherService()]));
