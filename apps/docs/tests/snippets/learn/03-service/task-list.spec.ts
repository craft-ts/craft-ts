// @vitest-environment jsdom
import { craftMethod } from '@craft-ts/core';
import { setupCraftServiceTestingByRegister } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../snippet-harness';

useSnippetHarness();

type Task = { id: number; title: string; done: boolean };

// One past the highest id, so removing a task never hands its id out again.
const newTask = (tasks: readonly Task[], title: string): Task => ({
  id: tasks.reduce((highest, task) => Math.max(highest, task.id), 0) + 1,
  title,
  done: false,
});

// #region task-list
import { craftComputed, craftService, craftUse, state } from '@craft-ts/core';

export const { TaskList, provideTaskList } = craftService(
  { name: 'TaskList', providedIn: 'toProvide' },
  function* () {
    yield* state('tasks', [] as Task[], function* ({ state, update }) {
      yield* craftMethod('add', (title: string) =>
        update((current) => [...current, newTask(current, title)]),
      );
      yield* craftMethod('toggle', (id: number) =>
        update((current) =>
          current.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
        ),
      );
      yield* craftComputed('remaining', function* () {
        return (yield* state()).filter((t) => !t.done).length;
      });
    });
  },
);
// #endregion task-list

describe('Learn 03 TaskList service', () => {
  it('toggles a task and updates remaining', async () => {
    const { sut } = await setupCraftServiceTestingByRegister(TaskList, {
      TaskList: provideTaskList(),
    });

    sut.tasks.add('Move logic out');
    const id = craftUse(sut.tasks())[0]?.id;
    expect(id).toBeDefined();
    sut.tasks.toggle(id as number);
    expect(craftUse(sut.tasks.remaining())).toBe(0);
  });
});
