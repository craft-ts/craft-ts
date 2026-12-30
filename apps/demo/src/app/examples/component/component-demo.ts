import {
  button,
  craftComponent,
  deferNode,
  div,
  forNode,
  p,
  section,
  span,
  type Input,
  type Output,
  heading,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  isGenerator,
  state,
  craftMethod,
  craftComputed,
  deepYieldable,
  type CraftServiceInput,
} from '@craft-ts/core';
import { componentUi } from './component-demos.style';
import { buttonUi } from '@craft-ts/ui/style';

function* emitRemove(handler: (user: DemoUser) => unknown, user: DemoUser) {
  const result = handler(user);
  if (isGenerator(result)) yield* result;
}

interface DemoUser {
  readonly id: number;
  readonly name: string;
}

// The label belongs to the card, not to the list: a list that builds new row
// objects renders every existing card again each time one user is added.
const { UserCardView, provideUserCardView } = craftService(
  { name: 'userCardView', providedIn: 'toProvide' },
  function* (inputs: {
    readonly $provided: { readonly user: CraftServiceInput<DemoUser> };
  }) {
    const { user } = inputs.$provided;
    yield* craftComputed('removeLabel', function* () {
      return `Remove ${(yield* user()).name}`;
    });
  },
);

const userCard = craftComponent(
  'userCard',
  (inputs: {
    readonly user: Input<DemoUser>;
    readonly onRemove: Output<(user: DemoUser) => void>;
  }) =>
    div(
      {
        class: componentUi.user,
        'data-user-id': deepYieldable(inputs.user).id,
      },
      [
        span(deepYieldable(inputs.user).name),
        button(
          'removeUser',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            *click() {
              yield* emitRemove(inputs.onRemove, yield* inputs.user());
            },
            'aria-label': UserCardView.removeLabel,
          },
          'Remove',
        ),
      ],
    ),
).pipe(withProviders(({ user }) => [provideUserCardView({ user })]));

export const { ComponentDemoView, provideComponentDemoView } = craftService(
  { name: 'componentDemoView', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'users',
      [
        { id: 1, name: 'Ada Lovelace' },
        { id: 2, name: 'Grace Hopper' },
      ] satisfies DemoUser[],
      function* ({ update }) {
        yield* craftMethod('addUser', () =>
          update((current) => {
            const id = Math.max(0, ...current.map((user) => user.id)) + 1;
            return [...current, { id, name: `User ${id}` }];
          }),
        );
        yield* craftMethod('remove', (removed: DemoUser) =>
          update((current) => current.filter((user) => user.id !== removed.id)),
        );
      },
    );
  },
);

export const componentDemo = craftComponent('componentDemo', () =>
  section({ class: componentUi.page }, [
    heading('Functional SFC components'),
    p(
      'Runtime rendering, inline signals, keyed list, and a selectorless child.',
    ),
    button(
      'addUser',
      {
        type: 'button',
        class: buttonUi.root,
        'data-variant': 'primary',
        click: ComponentDemoView.users.addUser,
        'data-testid': 'add-user',
      },
      'Add a user',
    ),
    div(
      { class: componentUi.list },
      forNode(
        ComponentDemoView.users,
        {
          track: (user) => user.id,
          empty: () => p({ class: componentUi.error }, 'No users'),
        },
        (user) =>
          userCard({
            user,
            onRemove: ComponentDemoView.users.remove,
          }),
      ),
    ),
    deferNode(({ withRetry }) => withRetry(import('./lazy-message'))).pick(
      'lazyMessage',
      {
        trigger: 'interaction',
        placeholder: () =>
          button(
            'loadDeferred',
            {
              type: 'button',
              class: buttonUi.root,
              'data-variant': 'primary',
              'data-testid': 'load-deferred',
            },
            'Load the deferred component',
          ),
        loading: () => p('Loading…'),
        error: () => p({ class: componentUi.error }, 'The load failed.'),
      },
    ),
  ]),
).pipe(withProviders(() => [provideComponentDemoView()]));
