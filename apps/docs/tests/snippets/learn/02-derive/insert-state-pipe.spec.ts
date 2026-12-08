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

// #region insert-state-pipe
import {
  insertStatePipe,
  craftComputed,
  craftService,
  state,
  craftUse,
} from '@craft-ts/core';

export const { TaskList } = craftService(
  { name: 'TaskList', providedIn: 'function' },
  function* () {
    yield* state(
      'tasks',
      [] as Task[],
      insertStatePipe(
        function* ({ update }) {
          yield* craftMethod('add', (title: string) =>
            update((c) => [...c, newTask(c, title)]),
          );
        },
        function* ({ state }) {
          yield* craftComputed('remaining', function* () {
            return (yield* state()).filter((t) => !t.done).length;
          });
          yield* craftComputed('isEmpty', function* () {
            return (yield* state()).length === 0;
          });
        },
      ),
    );
  },
);
// #endregion insert-state-pipe

describe('Learn 02 insertStatePipe', () => {
  it('composes add and remaining insertions', async () => {
    const { sut } = await setupCraftServiceTestingByRegister(TaskList, {
      TaskList: 'real',
    });

    expect(craftUse(sut.tasks.isEmpty())).toBe(true);
    sut.tasks.add('Split insertions');
    expect(craftUse(sut.tasks.remaining())).toBe(1);
    expect(craftUse(sut.tasks.isEmpty())).toBe(false);
  });
});
