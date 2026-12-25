import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  heading,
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
    div([
      p(function* () {
        return `${yield* TaskList.tasks.remaining()} left`;
      }),
      p(function* () {
        return `${yield* TaskStats.progress()}% done`;
      }),
      ul(
        forNode(
          TaskList.tasks.settledValue,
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
              function* () {
                const { title } = yield* task();
                return title;
              },
            ),
        ),
      ),
    ]).pipe(pendingNode()),
  ]),
).pipe(withProviders(() => [provideTaskList(), provideTaskStats()]));

export default TasksPage;
