/**
 * The app's state: plain Craft, nothing about the platform. The same service
 * would run in a browser app unchanged.
 */
import { craftComputed, craftService, craftUse, state } from '@craft-ts/core';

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

type LineColor = 'green' | 'gray';

interface Board {
  readonly tasks: readonly Task[];
  readonly selected: number;
}

const INITIAL_BOARD: Board = { tasks: INITIAL_TASKS, selected: 0 };

/**
 * One key, one transition, computed from the board as it is when the key
 * arrives: two keys in one chunk (↓ then ⏎) come before any redraw.
 */
function pressKey(board: Board, key: string): Board {
  const { tasks, selected } = board;
  if (key === 'ArrowDown') {
    return { tasks, selected: Math.min(selected + 1, tasks.length - 1) };
  }
  if (key === 'ArrowUp') return { tasks, selected: Math.max(selected - 1, 0) };
  if (key === 'Enter') {
    return {
      tasks: tasks.map((task, at) =>
        at === selected ? { ...task, done: !task.done } : task,
      ),
      selected,
    };
  }
  return board;
}

export const { Tasks, provideTasks } = craftService(
  { name: 'tasks', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'board',
      INITIAL_BOARD,
      ({ state: board, update }) => ({
        press: (key: string) => update((current) => pressKey(current, key)),
        select: (index: number) =>
          update((current) => ({ ...current, selected: index })),
        lines: craftUse(
          craftComputed('lines', function* () {
            const { tasks, selected } = yield* board();
            return tasks.map((task, index) => {
              const color: LineColor = task.done ? 'green' : 'gray';
              return {
                label: `${task.done ? '✔' : '·'} ${task.label}`,
                color,
                selected: index === selected,
                index,
              };
            });
          }),
        ),
        progress: craftUse(
          craftComputed('progress', function* () {
            const { tasks } = yield* board();
            return `${tasks.filter((task) => task.done).length}/${tasks.length} done`;
          }),
        ),
      }),
    );
  },
);
