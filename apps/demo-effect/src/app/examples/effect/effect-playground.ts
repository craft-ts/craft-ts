import {
  button,
  craftComponent,
  withProviders,
  div,
  forNode,
  heading,
  ifNode,
  input,
  p,
  span,
} from '@craft-ts/component';
import {
  craftService,
  craftPipe,
  craftMethod,
  insertReactOnMutation,
  state,
} from '@craft-ts/core';
import { mutationEffect, queryEffect } from '@craft-ts/effect';
import { Effect } from 'effect';
import {
  type TodoNotFound,
  TodoStore,
  type EffectTodo,
} from './effect-playground-domain';
import { example } from '../../effect-demo.style';

const TODO_ICONS: Readonly<Record<string, string>> = {
  false: '⬜',
  true: '✅',
};

/** `data-exampleTodo` for a todo: the `done` state, or no attribute. */
const TODO_STATE: Readonly<Record<string, 'done' | null>> = {
  false: null,
  true: 'done',
};

export const { EffectPlaygroundView, provideEffectPlaygroundView } =
  craftService(
    { name: 'effectPlaygroundView', providedIn: 'toProvide' },
    function* () {
      const addTodo = yield* mutationEffect<
        'addTodo',
        string,
        string,
        EffectTodo,
        never,
        TodoStore
      >('addTodo', {
        method: (title: string) => title.trim(),
        loader: ({ params }) =>
          Effect.gen(function* () {
            const { add } = yield* TodoStore;
            return yield* add(params);
          }),
      });
      const toggleTodoMutation = yield* mutationEffect<
        'toggleTodoMutation',
        number,
        number,
        EffectTodo,
        TodoNotFound,
        TodoStore
      >('toggleTodoMutation', {
        method: (id: number) => id,
        loader: ({ params }) =>
          Effect.gen(function* () {
            const { toggle } = yield* TodoStore;
            return yield* toggle(params);
          }),
      });
      const removeTodoMutation = yield* mutationEffect<
        'removeTodoMutation',
        number,
        number,
        EffectTodo,
        TodoNotFound,
        TodoStore
      >('removeTodoMutation', {
        method: (id: number) => id,
        loader: ({ params }) =>
          Effect.gen(function* () {
            const { remove } = yield* TodoStore;
            return yield* remove(params);
          }),
      });
      yield* queryEffect(
        'todosQuery',
        {
          params: () => 'all',
          loader: () =>
            Effect.gen(function* () {
              const { list } = yield* TodoStore;
              return yield* list;
            }),
        },
        function* (context) {
          yield* craftPipe(
            context,
            function* (nextContext) {
              yield* craftPipe(
                nextContext,
                insertReactOnMutation(addTodo, {
                  reload: { onMutationResolved: true },
                }),
                insertReactOnMutation(toggleTodoMutation, {
                  reload: { onMutationResolved: true },
                }),
              );
            },
            insertReactOnMutation(removeTodoMutation, {
              reload: { onMutationResolved: true },
            }),
          );
        },
      );
      const titleInput = yield* state('titleInput', '', function* ({ set }) {
        yield* craftMethod('setTitle', (value: string) => set(value));
        yield* craftMethod('clearTitle', () => set(''));
      });
      yield* craftMethod('add', function* () {
        const title = (yield* titleInput()).trim();
        if (!title) return;
        yield* addTodo.mutate(title);
        yield* titleInput.clearTitle();
      });
    },
  );

const EffectPlaygroundComponent = craftComponent(
  'EffectPlaygroundComponent',
  function* () {
    return div({ class: example.card, 'data-exampleTint': 'sky' }, [
      heading({ class: example.title }, 'Effect Playground'),
      p(
        { class: example.intro },
        'A small todo sandbox where the domain operations are Effects and Craft manages the query and mutation lifecycles.',
      ),
      div({ class: example.addForm }, [
        input('title', {
          class: example.input,
          type: 'text',
          placeholder: 'New todo title…',
          value: function* () {
            return yield* (yield* EffectPlaygroundView()).titleInput();
          },
          *input(event) {
            yield* (yield* EffectPlaygroundView()).titleInput.setTitle(
              event.target.value,
            );
          },
          *keydown(event) {
            if (event.key === 'Enter') {
              (yield* EffectPlaygroundView()).add();
            }
          },
        }),
        button(
          'add',
          {
            class: example.button,
            type: 'button',
            disabled: function* () {
              return yield* (yield* EffectPlaygroundView()).addTodo.isLoading();
            },
            *click() {
              (yield* EffectPlaygroundView()).add();
            },
          },
          ifNode(
            'todo-adding',
            function* () {
              return yield* (yield* EffectPlaygroundView()).addTodo.isLoading();
            },
            () => 'Adding…',
            () => 'Add',
          ),
        ),
      ]),
      ifNode(
        'todos-loading',
        function* () {
          return yield* (yield* EffectPlaygroundView()).todosQuery.isLoading();
        },
        () => p({ class: example.status }, 'Loading todos…'),
        () =>
          p({ class: example.status }, 'The list is loaded by queryEffect.'),
      ),
      div(
        { class: example.list },
        forNode(
          function* () {
            return yield* (yield* EffectPlaygroundView()).todosQuery.value();
          },
          { track: (todo) => todo.id, empty: () => p('No todos yet.') },
          (todo) =>
            div(
              {
                class: example.todo,
              },
              [
                button(
                  'toggle',
                  {
                    class: example.button,
                    'data-exampleButton': 'ghost',
                    type: 'button',
                    disabled: function* () {
                      return yield* (yield* EffectPlaygroundView()).toggleTodoMutation.isLoading();
                    },
                    'aria-label': function* () {
                      return `Toggle ${(yield* todo()).title}`;
                    },
                    *click() {
                      yield* (yield* EffectPlaygroundView()).toggleTodoMutation.mutate(
                        (yield* todo()).id,
                      );
                    },
                  },
                  function* () {
                    return TODO_ICONS[String((yield* todo()).completed)];
                  },
                ),
                span(
                  {
                    class: example.todoTitle,
                    'data-exampleTodo': function* () {
                      return TODO_STATE[String((yield* todo()).completed)];
                    },
                  },
                  function* () {
                    return (yield* todo()).title;
                  },
                ),
                button(
                  'delete',
                  {
                    class: example.button,
                    'data-exampleButton': 'ghost',
                    type: 'button',
                    disabled: function* () {
                      return yield* (yield* EffectPlaygroundView()).removeTodoMutation.isLoading();
                    },
                    'aria-label': function* () {
                      return `Delete ${(yield* todo()).title}`;
                    },
                    *click() {
                      yield* (yield* EffectPlaygroundView()).removeTodoMutation.mutate(
                        (yield* todo()).id,
                      );
                    },
                  },
                  '🗑️',
                ),
              ],
            ),
        ),
      ),
      p({ class: example.note }, [
        'The page combines ',
        span({ class: example.mono }, 'queryEffect'),
        ', ',
        span({ class: example.mono }, 'mutationEffect'),
        ', and a route-provided ',
        span({ class: example.mono }, 'TodoStore'),
        ' Layer. Craft invalidates the list after each successful Effect mutation.',
      ]),
    ]);
  },
).pipe(withProviders(() => [provideEffectPlaygroundView()]));

export default EffectPlaygroundComponent;
