/**
 * The app's state: plain Craft, nothing about the platform. The same service
 * would run in a browser app unchanged.
 */
import { craftComputed, craftService, state } from '@craft-ts/core';

export interface Task {
  readonly label: string;
  readonly done: boolean;
}

export const INITIAL_TASKS: readonly Task[] = [
  { label: 'Wire the host', done: true },
  { label: 'Draw with ANSI', done: true },
  { label: 'Read the keys', done: false },
  { label: 'Click with the mouse', done: false },
  { label: 'Scroll inside a box', done: false },
  { label: 'Count wide cells: 日本', done: false },
  { label: 'Write the docs', done: false },
  { label: 'Ship it', done: false },
];

export const { Tasks, provideTasks } = craftService(
  { name: 'tasks', providedIn: 'toProvide' },
  function* () {
    const tasks = yield* state('tasks', INITIAL_TASKS, ({ update }) => ({
      toggle: (index: number) =>
        update((list) =>
          list.map((task, at) =>
            at === index ? { ...task, done: !task.done } : task,
          ),
        ),
    }));
    const selected = yield* state('selected', 0, ({ set, update }) => ({
      // Bounded by the caller, who knows how many tasks there are.
      down: (last: number) => update((index) => Math.min(index + 1, last)),
      up: () => update((index) => Math.max(index - 1, 0)),
      select: (index: number) => set(index),
    }));
    yield* craftComputed('lines', function* () {
      const list = yield* tasks();
      const current = yield* selected();
      return list.map((task, index) => ({
        label: `${task.done ? '✔' : '·'} ${task.label}`,
        color: task.done ? ('green' as const) : ('gray' as const),
        selected: index === current,
        index,
      }));
    });
    yield* craftComputed('progress', function* () {
      const list = yield* tasks();
      return `${list.filter((task) => task.done).length}/${list.length} done`;
    });
  },
);
