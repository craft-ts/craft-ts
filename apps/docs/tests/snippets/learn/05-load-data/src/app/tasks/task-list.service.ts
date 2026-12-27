import { craftComputed, craftService, query } from '@craft-ts/core';
import { fetchTasks } from './task-api';

export const { TaskList, provideTaskList } = craftService(
  { name: 'TaskList', providedIn: 'toProvide' },
  function* () {
    // oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- nothing else reads these tasks
    yield* query(
      'tasks',
      {
        params: () => true,
        loader: function* () {
          return yield* fetchTasks();
        },
      },
      function* ({ settledState }) {
        const remaining = yield* craftComputed('remaining', function* () {
          return (yield* settledState()).filter((task) => !task.done).length;
        });
        yield* craftComputed('remainingLabel', function* () {
          return `${yield* remaining()} left`;
        });
      },
    );
  },
);
