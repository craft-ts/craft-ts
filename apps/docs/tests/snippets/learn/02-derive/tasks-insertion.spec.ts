// @vitest-environment jsdom
import { craftMethod } from '@craft-ts/core';
import { setupCraftServiceTestingByRegister } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../snippet-harness';

useSnippetHarness();

// #region tasks-insertion
import { craftComputed, craftService, state, craftUse } from '@craft-ts/core';

type Task = { id: number; title: string; done: boolean };

// One past the highest id, so removing a task never hands its id out again.
const nextTaskId = (tasks: readonly Task[]) =>
  tasks.reduce((highest, task) => Math.max(highest, task.id), 0) + 1;

export const { TaskList } = craftService(
  { name: 'TaskList', providedIn: 'function' },
  function* () {
    yield* state('tasks', [] as Task[], function* ({ state, set, update }) {
      yield* craftMethod('add', (title: string) =>
        update((current) => [
          ...current,
          { id: nextTaskId(current), title, done: false },
        ]),
      );
      yield* craftMethod('toggle', (id: number) =>
        update((current) =>
          current.map((task) =>
            task.id === id ? { ...task, done: !task.done } : task,
          ),
        ),
      );
      yield* craftMethod('remove', function* (id: number) {
        const current = yield* state();
        return yield* set(current.filter((task) => task.id !== id));
      });
      yield* craftComputed('remaining', function* () {
        return (yield* state()).filter((task) => !task.done).length;
      });
    });
  },
);
// #endregion tasks-insertion

describe('Learn 02 tasks insertion', () => {
  it('adds a task through the insertion', async () => {
    const { sut } = await setupCraftServiceTestingByRegister(TaskList, {
      TaskList: 'real',
    });

    expect(craftUse(sut.tasks())).toEqual([]);
    sut.tasks.add('Learn insertions');
    expect(craftUse(sut.tasks())).toEqual([
      expect.objectContaining({ title: 'Learn insertions', done: false }),
    ]);
    expect(craftUse(sut.tasks.remaining())).toBe(1);
  });
});
