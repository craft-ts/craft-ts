import {
  a,
  asyncStateNode,
  craftComponent,
  div,
  heading,
  p,
  pendingNode,
} from '@craft-ts/component';
import { CraftRouterLink, withProviders } from '@craft-ts/core';
import { shell } from '../app.style';
import { surface } from '../ui/ui.style';
import { provideTaskDetails, TaskDetails } from './task-details.service';

export const TaskDetailsPage = craftComponent('TaskDetailsPage', () =>
  div({ class: surface.card }, [
    heading({ 'aria-label': 'Task' }, 'Task'),
    a('back', { href: '/tasks' }, 'Back to the list').pipe(
      CraftRouterLink({ to: 'tasks' }),
    ),
    div({ class: shell.status }, [
      asyncStateNode(TaskDetails.task, {
        busy: () => p({ class: surface.note }, 'Loading task…'),
        exception: {
          TASK_NOT_FOUND: () => p('This task does not exist.'),
        },
      }),
    ]),
    div([p(TaskDetails.task.title)]).pipe(pendingNode()),
  ]),
).pipe(withProviders(() => [provideTaskDetails()]));

export default TaskDetailsPage;
