import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  heading,
  ifNode,
  input,
  noFeedback,
  p,
  pre,
  type Input,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  insertQueryCache,
  craftUnique,
  insertReactOnMutation,
  insertQueryPipe,
  mutation,
  query,
  state,
  craftMethod,
  craftComputed,
  type CraftServiceInput,
} from '@craft-ts/core';
import { StatusComponent } from '../../../ui/status.component';
import { ApiService, type User } from './api.service';
import { example } from '../../shared/example.style';
import { buttonUi } from '@craft-ts/ui/style';
import { userIdPathParam } from '../../shared/user-id-path-params';

export const { MutationDemoView, provideMutationDemoView } = craftService(
  { name: 'mutationDemoView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly userId: CraftServiceInput<string> };
  }) {
    const { userId } = inputs.$provided;

    const updateUserName = yield* mutation('updateUserName', {
      method: (payload: { userName: string; user: User }) => ({
        ...payload.user,
        name: payload.userName,
      }),
      loader: function* ({ params: user }) {
        return yield* ApiService.updateItem(user);
      },
    });
    yield* state('nameInput', '', function* ({ set }) {
      yield* craftMethod('setName', (value: string) => {
        return set(value.trim());
      });
    });
    const userQuery = yield* query(
      'userQuery',
      {
        params: userId,
        loader: function* ({ params }) {
          return yield* ApiService.getItemById(params);
        },
        preservePreviousValue: () => true,
      },
      insertQueryPipe(
        insertQueryCache(
          craftUnique({
            storeName: 'demo-app',
            key: 'mutation',
          }),
        ),
        function* ({ resource }) {
          yield* craftComputed('hasUser', () => resource.hasValue());
          yield* craftComputed('userValueJson', function* () {
            return JSON.stringify(yield* resource.value(), null, 2);
          });
        },
        insertReactOnMutation(updateUserName, {
          optimisticPatch: {
            name: ({ mutationParams }: { mutationParams: { name: string } }) =>
              mutationParams.name,
          },
        }),
      ),
    );
    const userIdPathParams = yield* userIdPathParam();
    yield* craftMethod('goTo', function* (offset: number) {
      return yield* userIdPathParams.shiftUser(offset);
    });
    yield* craftMethod('update', function* (name: string | undefined) {
      if (!name) {
        return;
      }
      const _userQueryvalue = yield* userQuery.value();
      const user = _userQueryvalue;
      if (user) {
        yield* updateUserName.mutate({
          userName: name,
          user,
        });
      }
    });
  },
);

const MutationDemoComponent = craftComponent(
  'MutationDemoComponent',
  (_inputs: { readonly userId: Input<string> }) =>
    div({ class: example.card, 'data-exampleCard': 'dark' }, [
      asyncStateNode(MutationDemoView.updateUserName, {
        busy: noFeedback('The save status below reads isLoading and status.'),
      }),
      heading({ class: example.title }, 'Update user'),
      div({ class: example.text }, [
        'User ',
        StatusComponent({
          status: function* () {
            const { userQuery } = yield* MutationDemoView();
            return yield* userQuery.status();
          },
        }),
        ifNode(
          'hasUser',
          function* () {
            const { userQuery } = yield* MutationDemoView();
            return yield* userQuery.hasUser();
          },
          () =>
            pre('UserValue', { class: example.code }, function* () {
              const { userQuery } = yield* MutationDemoView();
              return yield* userQuery.userValueJson();
            }),
        ),
      ]),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'Reload to see the cached result; update the name optimistically.',
      ),
      div({ class: example.row }, [
        input('NameInput', {
          class: example.input,
          type: 'text',
          placeholder: 'New name',
          *input(event) {
            yield* (yield* MutationDemoView()).nameInput.setName(
              event.currentTarget.value,
            );
          },
        }),
        button(
          'UpdateUserNameButton',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            'data-testid': 'update-user-name',
            disabled: function* () {
              const { updateUserName } = yield* MutationDemoView();
              return yield* updateUserName.isLoading();
            },
            click: function* () {
              // This example intentionally demonstrates direct mutation wiring;
              // the form-based variant is covered by the full-demo example.

              (yield* MutationDemoView()).update(
                yield* (yield* MutationDemoView()).nameInput(),
              );
            },
          },
          [
            'Update name ',
            StatusComponent({
              status: function* () {
                const { updateUserName } = yield* MutationDemoView();
                return yield* updateUserName.status();
              },
            }),
          ],
        ),
      ]),
      div({ class: example.actions }, [
        button(
          'PreviousUser',
          {
            class: buttonUi.root,
            'data-variant': 'secondary',
            type: 'button',
            click: function* () {
              (yield* MutationDemoView()).goTo(-1);
            },
          },
          'Previous user',
        ),
        button(
          'NextUser',
          {
            class: buttonUi.root,
            'data-variant': 'secondary',
            type: 'button',
            click: function* () {
              (yield* MutationDemoView()).goTo(1);
            },
          },
          'Next user',
        ),
      ]),
    ]),
).pipe(withProviders(({ userId }) => [provideMutationDemoView({ userId })]));

export default MutationDemoComponent;
