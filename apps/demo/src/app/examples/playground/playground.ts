import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  input,
  noFeedback,
  p,
  span,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftGen,
  craftMethod,
  craftService,
  craftSleep,
  insertReactOnMutation,
  insertQueryPipe,
  mutation,
  query,
  state,
  craftException,
  craftPrivate,
  craftExpose,
} from '@craft-ts/core';
import { example } from '../shared/example.style';
import { buttonUi } from '@craft-ts/ui/style';
import { todoServer } from './playground-server';

// -- Types --

/** `data-exampleText` of a todo title: struck through once it is done. */
const TODO_STATE: Readonly<Record<string, 'done' | null>> = {
  false: null,
  true: 'done',
};

const TODO_ICONS: Readonly<Record<string, string>> = {
  false: '⬜',
  true: '✅',
};

// -- ApiService: global craftService with CRUD endpoints --

const { ApiServicePlaygroundPlayground: ApiService } = craftService(
  { name: 'ApiServicePlaygroundPlayground', providedIn: 'global' },
  function* () {
    const nextId = yield* craftPrivate(
      state('nextId', 4, function* ({ state, update }) {
        yield* craftMethod('take', function* () {
          const _state = yield* state();
          const id = _state;
          yield* update((value) => value + 1);
          return id;
        });
      }),
    );

    yield* craftExpose(
      'getTodos',
      craftGen(function* () {
        yield* craftSleep(500);
        return todoServer.list();
      }),
    );
    yield* craftExpose(
      'getTodo',
      craftGen(function* (id: number) {
        const todo = todoServer.find(id);
        if (!todo)
          return craftException(
            { _tag: 'UNEXPECTED_ERROR' },
            { error: new Error(`Todo ${id} not found`) },
          );
        yield* craftSleep(500);
        return todo;
      }),
    );
    yield* craftExpose(
      'addTodo',
      craftGen(function* (title: string) {
        const todo = todoServer.insert({
          id: yield* nextId.take(),
          title,
          completed: false,
        });
        yield* craftSleep(500);
        return todo;
      }),
    );
    yield* craftExpose(
      'toggleTodo',
      craftGen(function* (id: number) {
        const todo = todoServer.toggle(id);
        if (!todo)
          return craftException(
            { _tag: 'UNEXPECTED_ERROR' },
            { error: new Error(`Todo ${id} not found`) },
          );
        yield* craftSleep(500);
        return todo;
      }),
    );
    yield* craftExpose(
      'deleteTodo',
      craftGen(function* (id: number) {
        const removed = todoServer.remove(id);
        if (!removed)
          return craftException(
            { _tag: 'UNEXPECTED_ERROR' },
            { error: new Error(`Todo ${id} not found`) },
          );
        yield* craftSleep(500);
        return removed;
      }),
    );
  },
);

// -- Playground service: composes query + mutation --

const { Playground } = craftService(
  { name: 'Playground', providedIn: 'function' },
  function* () {
    const addTodo = yield* mutation('addTodo', {
      method: (title: string) => title,
      loader: function* ({ params: title }) {
        return yield* (yield* ApiService()).addTodo(title);
      },
    });

    const toggleTodo = yield* mutation('toggleTodo', {
      method: (id: number) => id,
      loader: function* ({ params: id }) {
        return yield* (yield* ApiService()).toggleTodo(id);
      },
    });

    const deleteTodo = yield* mutation('deleteTodo', {
      method: (id: number) => id,
      loader: function* ({ params: id }) {
        return yield* (yield* ApiService()).deleteTodo(id);
      },
    });

    // eslint-disable-next-line craft-ts/prefer-insert-entity-cache -- a todo list reloaded after each mutation: no other query reads a todo
    yield* query(
      'todos',
      {
        params: () => 'all',
        loader: function* () {
          return yield* (yield* ApiService()).getTodos();
        },
      },
      insertQueryPipe(
        insertReactOnMutation(addTodo, {
          reload: { onMutationResolved: true },
        }),
        insertReactOnMutation(toggleTodo, {
          reload: { onMutationResolved: true },
        }),
        insertReactOnMutation(deleteTodo, {
          reload: { onMutationResolved: true },
        }),
      ),
    );
  },
);

// -- Component --

export const { PlaygroundView, providePlaygroundView } = craftService(
  { name: 'playgroundView', providedIn: 'toProvide' },
  function* () {
    const pg = yield* Playground();
    const titleInput = yield* state('titleInput', '', function* ({ set }) {
      yield* craftMethod('setTitle', (value: string) => set(value));
      yield* craftMethod('clearTitle', () => set(''));
    });
    yield* craftMethod('add', function* () {
      const title = (yield* titleInput()).trim();
      if (!title) return;
      yield* pg.addTodo.mutate(title);
      yield* titleInput.clearTitle();
      return {};
    });
    yield* craftComputed('isAdding', function* () {
      const _pgaddTodoisLoading = yield* pg.addTodo.isLoading();
      return _pgaddTodoisLoading;
    });
    yield* craftComputed('todos', function* () {
      const _pgtodosvalue = yield* pg.todos.value();
      return _pgtodosvalue ?? [];
    });
    yield* craftExpose('pg', pg);
  },
);

const PlaygroundComponent = craftComponent('PlaygroundComponent', () =>
  div({ class: example.card }, [
    asyncStateNode(PlaygroundView.pg.todos, {
      busy: noFeedback('The list falls back to its empty state while loading.'),
    }),
    asyncStateNode(PlaygroundView.pg.addTodo, {
      busy: noFeedback(
        'The add button label and disabled state follow isLoading.',
      ),
    }),
    heading({ class: example.title }, 'Playground'),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'Sandbox for testing @craft-ts — ready to share on StackBlitz',
    ),
    div({ class: example.row }, [
      input('title', {
        class: example.input,
        type: 'text',
        placeholder: 'New todo title…',
        value: PlaygroundView.titleInput,
        *input(event) {
          yield* PlaygroundView.titleInput.setTitle(event.currentTarget.value);
        },
        *keydown(event) {
          if (event.key === 'Enter') yield* PlaygroundView.add();
        },
      }),
      button(
        'add',
        {
          class: buttonUi.root,
          'data-variant': 'secondary',
          type: 'button',
          disabled: PlaygroundView.pg.addTodo.isLoading,
          click: PlaygroundView.add,
        },
        ifNode(
          PlaygroundView.isAdding,
          () => 'Adding…',
          () => 'Add',
        ),
      ),
    ]),
    div(
      { class: example.list },
      forNode(
        PlaygroundView.todos,
        { track: (todo) => todo.id, empty: () => p('No todos yet.') },
        (todo) =>
          div({ class: example.item }, [
            button(
              'toggle',
              {
                class: buttonUi.root,
                'data-variant': 'link',
                type: 'button',
                *click() {
                  yield* PlaygroundView.pg.toggleTodo.mutate(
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
                class: example.itemTitle,
                'data-exampleText': function* () {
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
                class: buttonUi.root,
                'data-variant': 'link',
                type: 'button',
                'aria-label': function* () {
                  return `Delete ${(yield* todo()).title}`;
                },
                *click() {
                  yield* PlaygroundView.pg.deleteTodo.mutate(
                    (yield* todo()).id,
                  );
                },
              },
              '🗑️',
            ),
          ]),
      ),
    ),
  ]),
).pipe(withProviders(() => [providePlaygroundView()]));

export default PlaygroundComponent;
