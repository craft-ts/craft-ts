import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  fieldErrorNode,
  form,
  forNode,
  heading,
  input,
  li,
  noFeedback,
  p,
  span,
  ul,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  cRequired,
  CraftFieldDirective,
  insertForm,
  insertFormAttributes,
  insertFormSubmit,
  mutation,
  query,
  state,
  type ValidatedFormValue,
  craftPrivate,
  craftMethod,
} from '@craft-ts/core';
import { StatusComponent } from '../../../ui/status.component';
import { example } from '../../shared/example.style';
import { buttonUi } from '@craft-ts/ui/style';

type Todo = { readonly id: number; readonly title: string };

export const { FullDemoView, provideFullDemoView } = craftService(
  { name: 'fullDemoView', providedIn: 'toProvide' },
  function* () {
    const nextId = yield* craftPrivate(
      state('nextId', 3, function* ({ state, update }) {
        yield* craftMethod('take', function* () {
          const _state = yield* state();
          const id = _state;
          yield* update((value) => value + 1);
          return id;
        });
      }),
    );
    const records = yield* craftPrivate(
      state(
        'records',
        [
          { id: 1, title: 'Learn Craft primitives' },
          { id: 2, title: 'Build functional components' },
        ] satisfies Todo[],
        function* ({ update }) {
          yield* craftMethod('add', (todo: Todo) =>
            update((current) => [...current, todo]),
          );
          yield* craftMethod('remove', (id: number) =>
            update((current) => current.filter((todo) => todo.id !== id)),
          );
        },
      ),
    );
    // eslint-disable-next-line craft-ts/prefer-insert-entity-cache -- a todo list reloaded after each mutation: no other query reads a todo
    const todos = yield* query('todos', {
      method: (_: undefined) => undefined,
      loader: function* () {
        const _records = yield* records();
        return [..._records];
      },
    });
    yield* todos.call(undefined); // trigger first call
    const addTodo = yield* mutation('addTodo', {
      method: (title: NonNullable<ValidatedFormValue<string>>) => title.trim(),
      loader: function* ({ params: title }) {
        const todo = { id: yield* nextId.take(), title };
        yield* records.add(todo);
        yield* todos.call(undefined);
        return todo;
      },
    });
    yield* mutation('removeTodo', {
      method: (id: number) => id,
      loader: function* ({ params: id }) {
        yield* records.remove(id);
        yield* todos.call(undefined);
        return id;
      },
    });
    yield* state(
      'titleForm',
      '',
      insertForm(
        insertFormAttributes(() => ({ validators: [cRequired()] })),
        insertFormSubmit(addTodo),
      ),
    );
  },
);

const FullDemo = craftComponent('FullDemo', () =>
  div({ class: example.card }, [
    asyncStateNode(FullDemoView.todos, {
      busy: noFeedback(
        'The status badge in the title shows the loading state.',
      ),
    }),
    asyncStateNode(FullDemoView.removeTodo, {
      busy: noFeedback('Each remove button is disabled while isLoading.'),
    }),
    asyncStateNode(FullDemoView.addTodo, {
      busy: noFeedback('The add button is disabled while isLoading.'),
    }),
    heading({ class: example.title }, [
      'Full primitives demo ',
      StatusComponent({ status: FullDemoView.todos.status }),
    ]),
    p(
      { class: example.text, 'data-exampleText': 'muted' },
      'Query, mutations, optimistic interaction and functional rendering.',
    ),
    form(
      'AddTodoForm',
      {
        class: example.row,
        *submit(event) {
          event.preventDefault();
          yield* FullDemoView.titleForm.form.submit();
        },
      },
      [
        input('TodoNameToAddInput', {
          class: example.input,
          type: 'text',
          placeholder: 'New todo',
        }).pipe(CraftFieldDirective(FullDemoView.titleForm.form)),
        button(
          'AddTodoButton',
          {
            class: buttonUi.root,
            'data-variant': 'primary',
            type: 'submit',
            disabled: FullDemoView.addTodo.isLoading,
          },
          'Add',
        ),
      ],
    ).pipe(
      fieldErrorNode.exhaustive({
        required: () =>
          p(
            { class: example.text, 'data-exampleText': 'error' },
            'A todo title is required.',
          ),
      }),
    ),
    ul(
      { class: example.list },
      forNode(
        FullDemoView.todos.value,
        { track: (todo) => todo.id, empty: () => p('No todos.') },
        (todo) =>
          li({ class: example.item }, [
            span('TodoTitle', {}, function* () {
              return (yield* todo()).title;
            }),
            button(
              'RemoveTodoButton',
              {
                class: buttonUi.root,
                'data-variant': 'secondary',
                type: 'button',
                disabled: FullDemoView.removeTodo.isLoading,
                *click() {
                  yield* FullDemoView.removeTodo.mutate((yield* todo()).id);
                },
              },
              'Remove',
            ),
          ]),
      ),
    ),
  ]),
).pipe(withProviders(() => [provideFullDemoView()]));

export default FullDemo;
