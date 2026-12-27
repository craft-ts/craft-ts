import {
  craftComputed,
  craftService,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
} from '@craft-ts/core';
import { z } from 'zod';
import type { Task } from './task';
import { createTask, fetchTasks, saveTask } from './task-api';

export const { TaskList, provideTaskList } = craftService(
  { name: 'TaskList', providedIn: 'toProvide' },
  function* () {
    const addTask = yield* mutation('addTask', {
      methodSchema: z.string().trim().min(1).max(80),
      method: (title) => title,
      loader: function* ({ params }) {
        return yield* createTask(params);
      },
    });

    const toggleTask = yield* mutation('toggleTask', {
      method: (task: Task) => ({ ...task, done: !task.done }),
      loader: function* ({ params }) {
        return yield* saveTask(params);
      },
    });

    // oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- nothing else reads these tasks
    yield* query(
      'tasks',
      {
        params: () => true,
        loader: function* () {
          return yield* fetchTasks();
        },
      },
      insertQueryPipe(
        insertReactOnMutation(addTask, {
          reload: { onMutationResolved: true },
        }),
        insertReactOnMutation(toggleTask, {
          optimisticUpdate: ({ queryResource, mutationParams }) =>
            (queryResource.value() ?? []).map((task) =>
              task.id === mutationParams.id ? mutationParams : task,
            ),
          reload: { onMutationException: true },
        }),
        function* ({ settledState }) {
          const remaining = yield* craftComputed('remaining', function* () {
            return (yield* settledState()).filter((task) => !task.done).length;
          });
          yield* craftComputed('remainingLabel', function* () {
            return `${yield* remaining()} left`;
          });
        },
      ),
    );
  },
);
