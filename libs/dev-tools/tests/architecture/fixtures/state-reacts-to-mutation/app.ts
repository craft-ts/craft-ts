import {
  craftService,
  insertStateReactOnMutation,
  mutation,
  state,
} from '../craft-runtime';

// A purely local history: no server source, the mutation is read by a state.
export const { Chat } = craftService(
  { name: 'Chat', providedIn: 'global' },
  function* () {
    const send = yield* mutation('send', {});
    yield* state(
      'history',
      [] as string[],
      insertStateReactOnMutation(send, {
        update: ({ mutationValue, stateValue }: any) => [
          ...stateValue,
          mutationValue,
        ],
      }),
    );
  },
);
