import { craftService } from '@craft-ts/core';
import { craftComponent, withProviders, p } from '@craft-ts/component';

export const { TasksView, provideTasksView } = craftService(
  { name: 'tasksView', providedIn: 'toProvide' },
  function* () {
    // Nothing to expose.
  },
);

export default craftComponent('Tasks', function* () {
  yield* TasksView();
  return p('Tasks');
}).pipe(withProviders(() => [provideTasksView()]));
