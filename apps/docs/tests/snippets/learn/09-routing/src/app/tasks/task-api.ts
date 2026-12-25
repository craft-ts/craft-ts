import { craftException, craftSleep } from '@craft-ts/core';
import { initialTasks, type Task } from './task';

// A pretend server: the data lives in memory and every call takes a moment.
let rows: Task[] = initialTasks;

export function* fetchTasks() {
  yield* craftSleep(400);
  return rows;
}

export function* createTask(title: string) {
  yield* craftSleep(400);
  if (rows.some((row) => row.title === title)) {
    return craftException({ _tag: 'DUPLICATE_TITLE' }, { title });
  }
  const created = { id: rows.length + 1, title, done: false };
  rows = [...rows, created];
  return created;
}

export function* saveTask(task: Task) {
  yield* craftSleep(400);
  rows = rows.map((row) => (row.id === task.id ? task : row));
  return task;
}

export function* fetchTask(id: string) {
  yield* craftSleep(400);
  const found = rows.find((row) => String(row.id) === id);
  return found ?? craftException({ _tag: 'TASK_NOT_FOUND' }, { id });
}
