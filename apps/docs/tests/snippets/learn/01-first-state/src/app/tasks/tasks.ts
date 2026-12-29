import {
  craftComponent,
  div,
  forNode,
  heading,
  li,
  ul,
} from '@craft-ts/component';
import { insertDeepYieldable, state } from '@craft-ts/core';
import { surface } from '../ui/ui.style';
import { initialTasks } from './task';

export const TasksPage = craftComponent('TasksPage', function* () {
  const tasks = yield* state('tasks', initialTasks, insertDeepYieldable());

  return div({ class: surface.card }, [
    heading({ 'aria-label': 'Tasks' }, 'Tasks'),
    ul(forNode(tasks, { track: (task) => task.id }, (task) => li(task.title))),
  ]);
});

export default TasksPage;
