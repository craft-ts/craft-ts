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
import { withProviders } from '@craft-ts/core';
import { surface } from '../ui/ui.style';
import { provideTaskList, TaskList } from './task-list.service';
import { provideTaskStats, TaskStats } from './task-stats.service';
import { taskList } from './tasks.style';

export const TasksPage = craftComponent('TasksPage', () =>
  div({ class: surface.card }, [
    heading({ 'aria-label': 'Tasks' }, 'Tasks'),
    p(function* () {
      return `${yield* TaskList.tasks.remaining()} left`;
    }),
    p(function* () {
      return `${yield* TaskStats.progress()}% done`;
    }),
    input('newTask', {
      type: 'text',
      placeholder: 'New task, then Enter',
      'aria-label': 'New task',
      *keydown(event) {
        if (event.key !== 'Enter') return;
        yield* TaskList.tasks.add(event.currentTarget.value);
        event.currentTarget.value = '';
      },
    }),
    ul(
      forNode(
        TaskList.tasks,
        { track: (task) => task.id, empty: () => li('Nothing to do') },
        (task) =>
          li(
            {
              class: taskList.item,
              'data-done': function* () {
                const { done } = yield* task();
                return `${done}`;
              },
            },
            [
              input('toggleTask', {
                type: 'checkbox',
                'aria-label': 'Done',
                checked: function* () {
                  const { done } = yield* task();
                  return done;
                },
                *change() {
                  yield* TaskList.tasks.toggle(yield* task());
                },
              }),
              p(function* () {
                const { title } = yield* task();
                return title;
              }),
              button(
                'removeTask',
                {
                  type: 'button',
                  *click() {
                    yield* TaskList.tasks.remove(yield* task());
                  },
                },
                'Remove',
              ),
            ],
          ),
      ),
    ),
  ]),
).pipe(withProviders(() => [provideTaskList(), provideTaskStats()]));

export default TasksPage;
