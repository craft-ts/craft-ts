/**
 * Le modèle TodoMVC : un service CraftTS, sans DOM.
 * Équivalent de `js/models/todos.js` du dépôt tastejs/todomvc.
 */
import {
  craftComputed,
  craftMethod,
  craftPipe,
  craftService,
  craftUnique,
  insertStoragePersister,
  state,
} from '@craft-ts/core';

export type Todo = {
  readonly id: number;
  readonly title: string;
  readonly completed: boolean;
};
export type Filter = 'all' | 'active' | 'completed';

export const FILTERS: readonly Filter[] = ['all', 'active', 'completed'];

export const matches = (filter: Filter) => (todo: Todo) =>
  filter === 'all' || (filter === 'completed') === todo.completed;

export const { TodoStore, provideTodoStore } = craftService(
  { name: 'TodoStore', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'todos',
      [] as readonly Todo[],
      function* (context) {
        yield* craftPipe(
          context,
          function* ({ update, state: read }) {
            yield* craftMethod('add', (title: string) => {
              const clean = title.trim();
              if (clean === '') return;
              update((list) => [
                ...list,
                { id: Math.max(0, ...list.map((t) => t.id)) + 1, title: clean, completed: false },
              ]);
            });
            yield* craftMethod('toggle', (id: number) =>
              update((list) =>
                list.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
              ),
            );
            yield* craftMethod('toggleAll', (completed: boolean) =>
              update((list) => list.map((t) => ({ ...t, completed }))),
            );
            yield* craftMethod('rename', (id: number, title: string) => {
              const clean = title.trim();
              update((list) =>
                clean === ''
                  ? list.filter((t) => t.id !== id)
                  : list.map((t) => (t.id === id ? { ...t, title: clean } : t)),
              );
            });
            yield* craftMethod('remove', (id: number) =>
              update((list) => list.filter((t) => t.id !== id)),
            );
            yield* craftMethod('clearCompleted', () =>
              update((list) => list.filter((t) => !t.completed)),
            );
            yield* craftComputed('remaining', function* () {
              return (yield* read()).filter((t) => !t.completed).length;
            });
            yield* craftComputed('completedCount', function* () {
              return (yield* read()).filter((t) => t.completed).length;
            });
            yield* craftComputed('allCompleted', function* () {
              const list = yield* read();
              return list.length > 0 && list.every((t) => t.completed);
            });
          },
          insertStoragePersister(craftUnique({ storeName: 'todomvc', key: 'todos' })),
        );
      },
    );
    // L'item en cours d'édition vit à côté de la liste : une seule édition à la fois.
    yield* state('editing', undefined as number | undefined, function* ({ set }) {
      yield* craftMethod('start', (id: number) => set(id));
      yield* craftMethod('stop', () => set(undefined));
    });
  },
);
