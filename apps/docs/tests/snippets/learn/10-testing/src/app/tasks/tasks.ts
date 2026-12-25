import {
  a,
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
  p,
  pendingNode,
  ul,
} from '@craft-ts/component';
import {
  CraftFieldDirective,
  CraftRouterLink,
  withProviders,
} from '@craft-ts/core';
import { shell } from '../app.style';
import { surface } from '../ui/ui.style';
import { provideTaskList, TaskList } from './task-list.service';
import { provideTaskStats, TaskStats } from './task-stats.service';
import { taskList } from './tasks.style';

export const TasksPage = craftComponent('TasksPage', function* () {
  return div({ class: surface.card }, [
    heading({ 'aria-label': 'Tasks' }, 'Tasks'),
    div({ class: shell.status }, [
      asyncStateNode(TaskList.tasks, {
        busy: () => p({ class: surface.note }, 'Loading tasks…'),
      }),
    ]),
    form(
      'newTaskForm',
      {
        noValidate: true,
        *submit(event) {
          event.preventDefault();
          yield* TaskList.newTask.form.submit();
        },
      },
      [
        input('newTaskTitle', {
          type: 'text',
          placeholder: 'New task',
          'aria-label': 'New task',
        })
          .pipe(CraftFieldDirective(yield* TaskList.newTask.form.selectTitle()))
          .pipe(
            fieldErrorNode.exhaustive({
              required: () => p('A title is required.'),
              maxLength: () => p('A title has 80 characters at most.'),
            }),
          ),
        button(
          'addTask',
          { type: 'submit', disabled: TaskList.newTask.form.submitting },
          'Add',
        ),
      ],
    ),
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
                a('openTask', { href: '/tasks' }, function* () {
                  const { title } = yield* task();
                  return title;
                }).pipe(
                  CraftRouterLink(function* () {
                    const { id } = yield* task();
                    return { to: 'tasks/:taskId', params: { taskId: `${id}` } };
                  }),
                ),
              ],
            ),
        ),
      ),
    ]).pipe(pendingNode()),
  ]);
}).pipe(withProviders(() => [provideTaskList(), provideTaskStats()]));

export default TasksPage;
