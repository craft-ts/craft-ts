/**
 * Upstream `pages/chat/model.ts` and `entities/session`, in one Craft service.
 *
 * Effector wires events, stores and effects with `sample` and `.on`. Here each
 * value names its own sources: the session and the history are queries loaded
 * when the page creates the service (`pageMounted`), the four effects are
 * mutations, and the queries say how each mutation result changes them
 * instead of a `sample` pushing it into a store.
 */
import {
  craftComputed,
  craftService,
  insertForm,
  insertFormSubmit,
  insertQueryPipe,
  insertReactOnMutation,
  insertStatePipe,
  insertStateReactOnMutation,
  mutation,
  query,
  state,
  type ValidatedFormValue,
} from '@craft-ts/core';
import { messageView, type Message } from './chat';
import {
  createSession,
  deleteMessage,
  deleteSession,
  loadHistory,
  loadSession,
  sendMessage,
} from './chat-backend';

const NO_MESSAGES: readonly Message[] = [];

export const { ChatModel, provideChatModel } = craftService(
  { name: 'ChatModel', providedIn: 'toProvide' },
  function* () {
    // Not upstream: makes the failure path of `saveHistory` reachable.
    const storageFull = yield* state('storageFull', false, insertForm());

    // `loginClicked` → `sessionCreateFx`
    const login = yield* mutation('login', {
      method: (request: 'login') => request,
      loader: function* () {
        return yield* createSession();
      },
    });

    // `logoutClicked` → `sessionDeleteFx`
    const logout = yield* mutation('logout', {
      method: (request: 'logout') => request,
      loader: function* () {
        return yield* deleteSession();
      },
    });

    // `$session`, loaded on `pageMounted`; `$isLogged` and `$userName` derive.
    const session = yield* query(
      'session',
      {
        params: () => 'stored-session',
        loader: function* () {
          return yield* loadSession();
        },
      },
      insertQueryPipe(
        insertReactOnMutation(login, {
          update: ({ mutationResource, queryResource }) =>
            mutationResource.value() ?? queryResource.value(),
        }),
        insertReactOnMutation(logout, { update: () => undefined }),
        function* ({ state }) {
          yield* craftComputed('loggedIn', function* () {
            return (yield* state()) !== undefined;
          });
          yield* craftComputed('userName', function* () {
            return (yield* state())?.name ?? '';
          });
        },
      ),
    );

    // `messageSend` → `sample({ source: { author: $session, text }, filter })`
    const send = yield* mutation(
      'send',
      {
        method: function* (text: NonNullable<ValidatedFormValue<string>>) {
          return {
            text,
            author: yield* session.value(),
            storageFull: yield* storageFull(),
          };
        },
        loader: function* ({ params }) {
          return yield* sendMessage(params);
        },
      },
      function* ({ resource }) {
        // `$messageSending = messageSendFx.pending`
        yield* craftComputed('buttonLabel', function* () {
          return (yield* resource.isLoading()) ? 'Envoi…' : 'Envoyer';
        });
      },
    );

    // `messageDeleteClicked` → `messageDeleteFx`
    const remove = yield* mutation('remove', {
      method: function* (id: string) {
        return { id, storageFull: yield* storageFull() };
      },
      loader: function* ({ params }) {
        return yield* deleteMessage(params);
      },
    });

    // `$messages`: loaded on `pageMounted`, then replaced by the history each
    // write saved (`messageSendFx.doneData`, `messageDeleteFx.done`).
    yield* query(
      'messages',
      {
        params: () => 'stored-history',
        loader: function* () {
          return yield* loadHistory();
        },
        defaultValue: NO_MESSAGES,
      },
      insertQueryPipe(
        insertReactOnMutation(send, {
          // ! on peut peut-être amélioré le typage des différents callback, ici avec update on sait forcément que value est valide, car update indique que c'est validé, à voir aussi pour les autres fiférnets cas
          update: ({ mutationResource, queryResource }) =>
            mutationResource.value() ?? queryResource.value() ?? NO_MESSAGES,
        }),
        insertReactOnMutation(remove, {
          update: ({ mutationResource, queryResource }) =>
            mutationResource.value() ?? queryResource.value() ?? NO_MESSAGES,
        }),
        function* ({ state }) {
          yield* craftComputed('rows', function* () {
            const deleting = yield* remove.isLoading();
            const current = yield* session.value();
            return (yield* state()).map((message) =>
              messageView(message, deleting, current),
            );
          });
          yield* craftComputed('countLabel', function* () {
            const count = (yield* state()).length;
            return count > 1 ? `${count} messages` : `${count} message`;
          });
        },
      ),
    );

    // `$messageText`: the draft stays in the field until the write succeeds;
    // a failed send therefore leaves it there (upstream clears it on send and
    // writes `params.text` back on `messageSendFx.fail`).
    yield* state(
      'composer',
      '',
      insertStatePipe(
        insertForm(insertFormSubmit(send)),
        insertStateReactOnMutation(send, { update: () => '' }),
      ),
    );
  },
);
