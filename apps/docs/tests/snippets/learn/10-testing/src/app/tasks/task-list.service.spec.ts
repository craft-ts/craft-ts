import { craftUse } from '@craft-ts/core';
import { setupCraftServiceTestingByRegister } from '@craft-ts/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideTaskList, TaskList } from './task-list.service';

// The register names every dependency of the service under test.
const setup = () =>
  setupCraftServiceTestingByRegister(TaskList, {
    TaskList: provideTaskList(),
  });

describe('TaskList', () => {
  it('adds a task and reloads the list', async () => {
    const { sut } = await setup();
    await vi.waitFor(() =>
      expect(craftUse(sut.tasks.status())).toBe('resolved'),
    );

    craftUse(sut.addTask.mutate({ title: 'Write a test' }));

    await vi.waitFor(() =>
      expect(craftUse(sut.tasks.value())?.map((task) => task.title)).toContain(
        'Write a test',
      ),
    );
  });

  it('refuses a title that already exists', async () => {
    const { sut } = await setup();

    craftUse(sut.addTask.mutate({ title: 'Add a task' }));

    await vi.waitFor(() =>
      expect(craftUse(sut.addTask.exceptions()).loader?._tag).toBe(
        'DUPLICATE_TITLE',
      ),
    );
  });
});
