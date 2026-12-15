/**
 * Les composants TodoMVC : ils lisent le service `TodoStore` par `yield*`
 * et ne gardent aucun état local (hors saisie en cours).
 * Équivalent de `js/views/*` du dépôt tastejs/todomvc.
 */
import {
  a,
  button,
  craftComponent,
  div,
  footer,
  forNode,
  h1,
  header,
  ifNode,
  input,
  label,
  li,
  section,
  span,
  strong,
  ul,
  type Input,
} from '@craft-ts/component';
import { CraftRouterLink, craftNodeDirective } from '@craft-ts/core';
import { FILTERS, TodoStore, matches, type Filter, type Todo } from './todo-store';

/** Donne le focus à l'élément dès son montage (équivalent de `autofocus`). */
const focusOnMount = craftNodeDirective('focusOnMount', [], ({ element }) => {
  setTimeout(() => (element as HTMLElement).focus(), 0);
});

const TodoItem = craftComponent('TodoMvcItem', function* (props: { todo: Input<Todo> }) {
  const { todos, editing } = yield* TodoStore();
  const { todo } = props;
  return li(
    {
      'data-id': function* () {
        return (yield* todo()).id;
      },
      class: function* () {
        const current = yield* todo();
        return [
          current.completed ? 'completed' : '',
          (yield* editing()) === current.id ? 'editing' : '',
        ];
      },
    },
    [
      div({ class: 'view' }, [
        input({
          class: 'toggle',
          type: 'checkbox',
          checked: function* () {
            return (yield* todo()).completed;
          },
          change: function* () {
            yield* todos.toggle((yield* todo()).id);
          },
        }),
        label(
          {
            dblclick: function* () {
              yield* editing.start((yield* todo()).id);
            },
          },
          function* () {
            return (yield* todo()).title;
          },
        ),
        button({
          class: 'destroy',
          click: function* () {
            yield* todos.remove((yield* todo()).id);
          },
        }),
      ]),
      input({
        class: 'edit',
        value: function* () {
          return (yield* todo()).title;
        },
        blur: function* (event) {
          // Échap annule : le champ est déjà revenu à l'état, la perte de focus qui suit ne doit rien enregistrer.
          if ((yield* editing()) !== (yield* todo()).id) return;
          yield* todos.rename((yield* todo()).id, event.currentTarget.value);
          yield* editing.stop();
        },
        keydown: function* (event) {
          if (event.key === 'Enter') {
            yield* todos.rename((yield* todo()).id, event.currentTarget.value);
            yield* editing.stop();
          } else if (event.key === 'Escape') {
            yield* editing.stop();
          }
        },
      }),
    ],
  );
});

export const TodoPage = craftComponent('TodoMvcPage', function* (props: { filter: Input<Filter> }) {
  const { todos } = yield* TodoStore();
  const visible = function* () {
    const filter = yield* props.filter();
    return (yield* todos()).filter(matches(filter));
  };
  return section({ class: 'todoapp' }, [
    header({ class: 'header' }, [
      h1('todos'),
      input({
        class: 'new-todo',
        placeholder: 'What needs to be done?',
        keydown: function* (event) {
          if (event.key !== 'Enter') return;
          yield* todos.add(event.currentTarget.value);
          event.currentTarget.value = '';
        },
      }).pipe(focusOnMount),
    ]),
    ifNode('hasTodos', function* () {
      return (yield* todos()).length > 0;
    }, () => [
      section({ class: 'main' }, [
        input({
          id: 'toggle-all',
          class: 'toggle-all',
          type: 'checkbox',
          checked: todos.allCompleted,
          change: function* (event) {
            yield* todos.toggleAll(event.currentTarget.checked);
          },
        }),
        label({ for: 'toggle-all' }, 'Mark all as complete'),
        ul(
          { class: 'todo-list' },
          forNode(visible, { track: (todo: Todo) => todo.id }, (todo) =>
            TodoItem({ todo }),
          ),
        ),
      ]),
      footer({ class: 'footer' }, [
        span({ class: 'todo-count' }, [
          strong(function* () {
            return String(yield* todos.remaining());
          }),
          function* () {
            return ` item${(yield* todos.remaining()) === 1 ? '' : 's'} left`;
          },
        ]),
        ul(
          { class: 'filters' },
          FILTERS.map((name) =>
            li([
              a(
                {
                  class: function* () {
                    return (yield* props.filter()) === name ? 'selected' : '';
                  },
                },
                name[0].toUpperCase() + name.slice(1),
              ).pipe(CraftRouterLink({ to: name })),
            ]),
          ),
        ),
        ifNode('hasCompleted', function* () {
          return (yield* todos.completedCount()) > 0;
        }, () =>
          button({ class: 'clear-completed', click: todos.clearCompleted }, 'Clear completed'),
        ),
      ]),
    ]),
  ]);
});
