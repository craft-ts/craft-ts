/**
 * The rules of Snake, as plain functions over plain values.
 *
 * Same split as Effect UI's `domain/` folder: nothing here knows about Craft.
 * Randomness is passed in (`random()` returns a value in [0, 1)), so the
 * service decides where it comes from and a replay can fix it.
 */
export const GRID_SIZE = 20;
const POINTS_PER_APPLE = 10;
const BASE_INTERVAL = 150;
const MIN_INTERVAL = 80;

export type Direction = 'Up' | 'Down' | 'Left' | 'Right';
export type GameStatus = 'NotStarted' | 'Playing' | 'Paused' | 'GameOver';
export type CellKind = 'empty' | 'head' | 'body' | 'apple';

export type Position = { readonly x: number; readonly y: number };

export type Game = {
  readonly snake: readonly Position[];
  readonly apple: Position;
  readonly direction: Direction;
  readonly nextDirection: Direction;
  readonly status: GameStatus;
  readonly points: number;
  readonly highScore: number;
};

export type Cell = { readonly index: number; readonly kind: CellKind };

const OPPOSITE: Record<Direction, Direction> = {
  Up: 'Down',
  Down: 'Up',
  Left: 'Right',
  Right: 'Left',
};

const MOVE_DIRECTIONS: Record<string, Direction | undefined> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  w: 'Up',
  s: 'Down',
  a: 'Left',
  d: 'Right',
};

const NEXT_ON_SPACE: Record<GameStatus, GameStatus> = {
  NotStarted: 'Playing',
  Playing: 'Paused',
  Paused: 'Playing',
  GameOver: 'GameOver',
};

const wrap = (value: number) => (value + GRID_SIZE) % GRID_SIZE;

const samePosition = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

const step = (from: Position, direction: Direction): Position => {
  switch (direction) {
    case 'Up':
      return { x: from.x, y: wrap(from.y - 1) };
    case 'Down':
      return { x: from.x, y: wrap(from.y + 1) };
    case 'Left':
      return { x: wrap(from.x - 1), y: from.y };
    case 'Right':
      return { x: wrap(from.x + 1), y: from.y };
  }
};

/** An apple on a free cell: pick among the free cells, never retry a draw. */
function placeApple(snake: readonly Position[], random: () => number): Position {
  const free = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, index) => ({
    x: index % GRID_SIZE,
    y: Math.floor(index / GRID_SIZE),
  })).filter((cell) => !snake.some((segment) => samePosition(segment, cell)));
  return free[Math.floor(random() * free.length)] ?? { x: 0, y: 0 };
}

export function newGame(random: () => number, highScore: number): Game {
  const snake = [
    { x: 10, y: 10 },
    { x: 9, y: 10 },
    { x: 8, y: 10 },
  ];
  return {
    snake,
    apple: placeApple(snake, random),
    direction: 'Right',
    nextDirection: 'Right',
    status: 'NotStarted',
    points: 0,
    highScore,
  };
}

export function pressKey(
  game: Game,
  key: string,
  random: () => number,
): Game {
  const direction = MOVE_DIRECTIONS[key];
  if (direction !== undefined) {
    return game.status === 'Playing'
      ? { ...game, nextDirection: direction }
      : game;
  }
  if (key === ' ') return { ...game, status: NEXT_ON_SPACE[game.status] };
  if (key === 'r') return newGame(random, game.highScore);
  return game;
}

export function tick(game: Game, random: () => number): Game {
  if (game.status !== 'Playing') return game;

  const [head, ...tail] = game.snake;
  if (head === undefined) return game;

  const direction =
    OPPOSITE[game.direction] === game.nextDirection
      ? game.direction
      : game.nextDirection;
  const newHead = step(head, direction);
  const willEatApple = samePosition(newHead, game.apple);
  const body = willEatApple ? [head, ...tail] : [head, ...tail.slice(0, -1)];

  if (body.some((segment) => samePosition(segment, newHead))) {
    return {
      ...game,
      status: 'GameOver',
      highScore: Math.max(game.points, game.highScore),
    };
  }

  const snake = [newHead, ...body];
  return {
    ...game,
    snake,
    direction,
    points: willEatApple ? game.points + POINTS_PER_APPLE : game.points,
    apple: willEatApple ? placeApple(snake, random) : game.apple,
  };
}

/** The clock speeds up with the score. `0` means the clock is stopped. */
export const tickInterval = (game: Game): number =>
  game.status === 'Playing'
    ? Math.max(MIN_INTERVAL, BASE_INTERVAL - game.points)
    : 0;

export const GAME_STATE_TEXT: Record<GameStatus, string> = {
  NotStarted: 'Press SPACE to start',
  Playing: 'Playing - SPACE to pause',
  Paused: 'Paused - SPACE to continue',
  GameOver: 'Game Over - Press R to restart',
};

/** The board as a flat list of cells, row by row. */
export function boardCells(game: Game): readonly Cell[] {
  const [head, ...body] = game.snake;
  return Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, index) => {
    const cell = { x: index % GRID_SIZE, y: Math.floor(index / GRID_SIZE) };
    if (head !== undefined && samePosition(cell, head)) {
      return { index, kind: 'head' };
    }
    if (body.some((segment) => samePosition(segment, cell))) {
      return { index, kind: 'body' };
    }
    return { index, kind: samePosition(cell, game.apple) ? 'apple' : 'empty' };
  });
}
