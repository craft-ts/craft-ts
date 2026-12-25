import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  input,
  li,
  p,
  pendingNode,
  ul,
} from '@craft-ts/component';
import { withProviders } from '@craft-ts/core';
import { shell } from '../app.style';
import { surface } from '../ui/ui.style';
import { provideTaskList, TaskList } from './task-list.service';
import { provideTaskStats, TaskStats } from './task-stats.service';
import { taskList } from './tasks.style';

export const TasksPage = craftComponent('TasksPage', () =>
  div({ class: surface.card }, [
    heading({ 'aria-label': 'Tasks' }, 'Tasks'),
    div({ class: shell.status }, [
      asyncStateNode(TaskList.tasks, {
        busy: () => p({ class: surface.note }, 'Loading tasks…'),
      }),
    ]),
    input('newTask', {
      type: 'text',
      placeholder: 'New task, then Enter',
      'aria-label': 'New task',
      *keydown(event) {
        if (event.key !== 'Enter') return;
        yield* TaskList.addTask.mutate(event.currentTarget.value);
        event.currentTarget.value = '';
      },
    }),
    div({ class: shell.status }, [
      asyncStateNode(TaskList.addTask, {
        busy: () => p({ class: surface.note }, 'Saving…'),
        exception: {
          TITLE_REQUIRED: () => p('A title is required.'),
          DUPLICATE_TITLE: () => p('This task already exists.'),
        },
      }),
      asyncStateNode(TaskList.toggleTask, {
        busy: () => p({ class: surface.note }, 'Saving…'),
      }),
    ]),
    div([
      button(
        'showAll',
        {
          type: 'button',
          click: TaskStats.filters.showAll,
        },
        'All',
      ),
      button(
        'showOpen',
        {
          type: 'button',
          click: TaskStats.filters.showOpen,
        },
        'Open',
      ),
      button(
        'showDone',
        {
          type: 'button',
          click: TaskStats.filters.showDone,
        },
        'Done',
      ),
      p(function* () {
        return `${yield* TaskList.tasks.remaining()} left`;
      }),
      p(function* () {
        return `${yield* TaskStats.progress()}% done`;
      }),
      ul(
        forNode(
          TaskStats.visible,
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
                    yield* TaskList.toggleTask.mutate(yield* task());
                  },
                }),
                p(function* () {
                  const { title } = yield* task();
                  return title;
                }),
              ],
            ),
        ),
      ),
    ]).pipe(pendingNode()),
  ]),
).pipe(withProviders(() => [provideTaskList(), provideTaskStats()]));

export default TasksPage;
