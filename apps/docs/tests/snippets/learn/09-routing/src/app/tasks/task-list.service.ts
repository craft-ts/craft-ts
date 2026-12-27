import {
  cMaxLength,
  cRequired,
  craftComputed,
  craftException,
  craftService,
  formAttributes,
  insertForm,
  insertFormSubmit,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
  selectFormTree,
  state,
} from '@craft-ts/core';
import type { Task } from './task';
import { createTask, fetchTasks, saveTask } from './task-api';

export const { TaskList, provideTaskList } = craftService(
  { name: 'TaskList', providedIn: 'toProvide' },
  function* () {
    const addTask = yield* mutation('addTask', {
      method: ({ title }: { title: string }) =>
        title.trim() === ''
          ? craftException({ _tag: 'TITLE_REQUIRED' }, { title })
          : title.trim(),
      loader: function* ({ params }) {
        return yield* createTask(params);
      },
    });

    yield* state(
      'newTask',
      { title: '' },
      insertForm(function* (form) {
        yield* selectFormTree(form, 'title', function* (title) {
          yield* formAttributes(title, {
            validators: [cRequired(), cMaxLength({ maxLength: 80 })],
          });
        });
      }, insertFormSubmit(addTask)),
    );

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
