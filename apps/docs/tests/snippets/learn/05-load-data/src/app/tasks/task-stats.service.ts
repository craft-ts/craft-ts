import { craftComputed, craftService, settled } from '@craft-ts/core';
import { TaskList } from './task-list.service';

export const { TaskStats, provideTaskStats } = craftService(
  { name: 'TaskStats', providedIn: 'toProvide' },
  function* () {
    const { tasks } = yield* TaskList();

    const progress = yield* craftComputed('progress', function* () {
      const all = yield* settled(tasks);
      const done = all.filter((task) => task.done).length;
      return all.length === 0 ? 0 : Math.round((done / all.length) * 100);
    });
    yield* craftComputed('progressLabel', function* () {
      return `${yield* progress()}% done`;
    });
  },
);
