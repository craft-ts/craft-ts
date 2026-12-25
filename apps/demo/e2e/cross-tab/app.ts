/**
 * The page of the `crossTab` scenario. It is not part of the demo: Vite serves
 * it in development only, and the scenario plays the server.
 */
import {
  asyncStateNode,
  bootstrapCraft,
  button,
  craftComponent,
  div,
  p,
  pendingNode,
  provideCraftRootComponent,
} from '@craft-ts/component';
import {
  craftAppConfig,
  craftComputed,
  CraftHttpClient,
  craftMethod,
  craftService,
  insertReactOnMutation,
  mutation,
  query,
  state,
  withProviders,
} from '@craft-ts/core';
import { example } from '../../src/app/examples/shared/example.style';

const { Animals } = craftService(
  { name: 'animals', providedIn: 'global' },
  function* () {
    // The session lives in this tab only: a new tab starts signed out.
    const session = yield* state('session', '', function* ({ set }) {
      yield* craftMethod('signIn', () => set('ada'));
      yield* craftMethod('signOut', () => set(''));
    });

    const addAnimal = yield* mutation('addAnimal', {
      method: (name: string) => ({ name }),
      loader: function* ({ params }) {
        return yield* CraftHttpClient.post(({ response }) => ({
          url: `/cross-tab-api/animals?name=${params.name}`,
          payload: params,
          success: response<{ name: string }>(),
        }));
      },
    });

    const animals = yield* query(
      'animals',
      {
        params: function* () {
          return (yield* session()) || undefined;
        },
        loader: function* ({ params: user }) {
          return yield* CraftHttpClient.get(({ response }) => ({
            url: `/cross-tab-api/animals?user=${user}`,
            success: response<string[]>(),
          }));
        },
      },
      insertReactOnMutation(addAnimal, {
        reload: { onMutationResolved: true },
        crossTab: true,
      }),
    );

    yield* craftComputed('list', function* () {
      return ((yield* animals.value()) ?? []).join(', ');
    });
  },
);

const App = craftComponent('CrossTabApp', () =>
  div([
    button(
      'sign-in',
      { type: 'button', click: Animals.session.signIn },
      'Sign in',
    ),
    button(
      'sign-out',
      { type: 'button', click: Animals.session.signOut },
      'Sign out',
    ),
    button(
      'add',
      {
        type: 'button',
        *click() {
          yield* Animals.addAnimal.mutate('Otter');
        },
      },
      'Add an otter',
    ),
    div({ class: example.statusSlot }, [
      asyncStateNode(Animals.animals, {
        loading: () => p('Loading…'),
        reloading: () => p('Refreshing…'),
      }),
    ]),
    div([p({ 'data-testid': 'animals' }, Animals.list)]).pipe(pendingNode()),
  ]),
);

bootstrapCraft({
  config: craftAppConfig({}).pipe(
    withProviders(() => [provideCraftRootComponent(App)]),
  ),
  mode: 'development',
});
