import {
  button,
  craftComponent,
  div,
  forNode,
  heading,
  input,
  li,
  p,
  ul,
} from '@craft-ts/component';
import {
  craftMethod,
  insertDeepYieldable,
  insertStatePipe,
  state,
} from '@craft-ts/core';
import { surface } from '../ui/ui.style';
import { initialTasks } from './task';
import { taskList } from './tasks.style';

export const TasksPage = craftComponent('TasksPage', function* () {
  const tasks = yield* state(
    'tasks',
    initialTasks,
    insertStatePipe(insertDeepYieldable(), function* ({ update }) {
      yield* craftMethod('add', (title: string) =>
        update((current) => [
          ...current,
          {
            id: Math.max(0, ...current.map((task) => task.id)) + 1,
            title,
            done: false,
          },
        ]),
      );
      yield* craftMethod('toggle', (id: number) =>
        update((current) =>
          current.map((task) =>
            task.id === id ? { ...task, done: !task.done } : task,
          ),
        ),
      );
      yield* craftMethod('remove', (id: number) =>
        update((current) => current.filter((task) => task.id !== id)),
      );
    }),
  );

  return div({ class: surface.card }, [
    heading({ 'aria-label': 'Tasks' }, 'Tasks'),
    input('newTask', {
      type: 'text',
      placeholder: 'New task, then Enter',
      'aria-label': 'New task',
      *keydown(event) {
        if (event.key !== 'Enter') return;
        yield* tasks.add(event.currentTarget.value);
        event.currentTarget.value = '';
      },
    }),
    ul(
      forNode(
        tasks,
        { track: (task) => task.id, empty: () => li('Nothing to do') },
        (task) =>
          li(
            {
              class: taskList.item,
              'data-done': function* () {
                return `${yield* task.done()}`;
              },
            },
            [
              input('toggleTask', {
                type: 'checkbox',
                'aria-label': 'Done',
                checked: task.done,
                *change() {
                  yield* tasks.toggle(yield* task.id());
                },
              }),
              p(task.title),
              button(
                'removeTask',
                {
                  type: 'button',
                  *click() {
                    yield* tasks.remove(yield* task.id());
                  },
                },
                'Remove',
              ),
            ],
          ),
      ),
    ),
  ]);
});

export default TasksPage;
