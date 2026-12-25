import { craftComputed, craftService, query } from '@craft-ts/core';
import { fetchTask } from './task-api';
import { taskIdParam } from './task-id';

export const { TaskDetails, provideTaskDetails } = craftService(
  { name: 'TaskDetails', providedIn: 'toProvide' },
  function* () {
    const taskId = yield* taskIdParam();

    // oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- only this page reads one task
    yield* query(
      'task',
      {
        params: taskId,
        loader: function* ({ params }) {
          return yield* fetchTask(params);
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('title', function* () {
          return (yield* settledState()).title;
        });
      },
    );
  },
);
