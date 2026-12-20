// eslint-disable-next-line @nx/enforce-module-boundaries -- this fixture stands for a library built on Craft, so it imports the package, not its sources.
import {
  asyncStateNode,
  craftComponent,
  li,
  noFeedback,
  p,
  sealComponent,
  ul,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftService,
  mutation,
  query,
} from '@craft-ts/core';

export interface Todo {
  readonly id: number;
  readonly title: string;
}

/** A service with a query, a mutation and a computed value. */
export const { TodoList, provideTodoList } = craftService(
  { name: 'todoList', providedIn: 'toProvide' },
  function* () {
    const todos = yield* query('todos', {
      params: () => 'all' as const,
      loader: function* (): Generator<never, readonly Todo[], unknown> {
        return [];
      },
    });
    yield* mutation('addTodo', {
      method: (title: string) => title,
      loader: function* ({ params: title }): Generator<never, Todo, unknown> {
        return { id: 0, title };
      },
    });
    yield* craftComputed('count', function* () {
      return (yield* todos.value())?.length ?? 0;
    });
  },
);

/**
 * A component reading a service through its shortcuts in its template, sealed:
 * unsealed, its declaration would repeat the service's output in every
 * shortcut of its tree.
 */
export const TodoSummary = sealComponent(
  craftComponent('TodoSummary', () =>
    ul([
      asyncStateNode(TodoList.todos, {
        busy: noFeedback('The fixture only checks that the declaration emits.'),
      }),
      li([p(TodoList.count)]),
      li([p(TodoList.todos.status)]),
    ]),
  ).pipe(withProviders(() => [provideTodoList()])),
);
