import { craftSleep } from '@craft-ts/core';
import { initialTasks, type Task } from './task';

// A pretend server: the data lives in memory and every call takes a moment.
const rows: Task[] = initialTasks;

export function* fetchTasks() {
  yield* craftSleep(400);
  return rows;
}
