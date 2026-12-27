import {
  craftComputed,
  craftMethod,
  craftService,
  insertDeepYieldable,
  insertStatePipe,
  state,
} from '@craft-ts/core';
import { initialTasks, type Task } from './task';

export const { TaskList, provideTaskList } = craftService(
  { name: 'TaskList', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'tasks',
      initialTasks,
      insertStatePipe(insertDeepYieldable(), function* ({ state, update }) {
        yield* craftMethod('add', (title: string) =>
          update((current) => [
            ...current,
            {
              id: Math.max(0, ...current.map((task) => task.id)) + 1,
              title,
              done: false,
            },
          ]),
        );
        yield* craftMethod('toggle', ({ id }: Task) =>
          update((current) =>
            current.map((task) =>
              task.id === id ? { ...task, done: !task.done } : task,
            ),
          ),
        );
        yield* craftMethod('remove', ({ id }: Task) =>
          update((current) => current.filter((task) => task.id !== id)),
        );
        const remaining = yield* craftComputed('remaining', function* () {
          return (yield* state()).filter((task) => !task.done).length;
        });
        yield* craftComputed('remainingLabel', function* () {
          return `${yield* remaining()} left`;
        });
      }),
    );
  },
);
