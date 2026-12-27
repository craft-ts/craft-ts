import {
  craftComputed,
  craftExpose,
  craftService,
  settled,
} from '@craft-ts/core';
import { taskFilters } from './task-filters';
import { TaskList } from './task-list.service';

export const { TaskStats, provideTaskStats } = craftService(
  { name: 'TaskStats', providedIn: 'toProvide' },
  function* () {
    const { tasks } = yield* TaskList();
    const filters = yield* taskFilters();
    yield* craftExpose('filters', filters);

    yield* craftComputed('visible', function* () {
      const all = yield* settled(tasks);
      const { show } = yield* filters();
      return show === 'all'
        ? all
        : all.filter((task) => task.done === (show === 'done'));
    });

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
