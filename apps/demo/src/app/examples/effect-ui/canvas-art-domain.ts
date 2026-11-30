/**
 * The physics of the Canvas Art balls, as plain functions over plain values.
 * Randomness is passed in (`random()` is in [0, 1)).
 */
export const CANVAS_WIDTH = 600;
export const CANVAS_HEIGHT = 400;
/** Number of colours the sheet defines (`canvas-art.style.ts`). */
export const BALL_COLORS = 6;
/** One animation step: 60 frames a second. */
export const FRAME_MS = 16;

const RADIUS_MIN = 8;
const RADIUS_MAX = 24;
const SPEED_MIN = 80;
const SPEED_MAX = 240;

export type Ball = {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly colorIndex: number;
};

const between = (random: () => number, min: number, max: number) =>
  min + random() * (max - min);

/** A ball dropped at `(x, y)`, thrown in a random direction at a random speed. */
export function spawnBall(
  id: string,
  x: number,
  y: number,
  random: () => number,
): Ball {
  const angle = between(random, 0, Math.PI * 2);
  const speed = between(random, SPEED_MIN, SPEED_MAX);
  return {
    id,
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: between(random, RADIUS_MIN, RADIUS_MAX),
    colorIndex: Math.floor(random() * BALL_COLORS),
  };
}

/** The ball one frame later: it bounces off the four walls. */
export function advance(ball: Ball, frameMs: number): Ball {
  const seconds = frameMs / 1000;
  const x = ball.x + ball.vx * seconds;
  const y = ball.y + ball.vy * seconds;
  const maxX = CANVAS_WIDTH - ball.radius;
  const maxY = CANVAS_HEIGHT - ball.radius;
  return {
    ...ball,
    x: Math.max(ball.radius, Math.min(maxX, x)),
    y: Math.max(ball.radius, Math.min(maxY, y)),
    vx: x < ball.radius || x > maxX ? -ball.vx : ball.vx,
    vy: y < ball.radius || y > maxY ? -ball.vy : ball.vy,
  };
}

export type BallShape = {
  readonly left: number;
  readonly top: number;
  readonly size: number;
  readonly colorIndex: number;
};

/** A ball as percentages of the board, which is what the sheet positions with. */
export const shapeOf = (ball: Ball): BallShape => ({
  left: ((ball.x - ball.radius) / CANVAS_WIDTH) * 100,
  top: ((ball.y - ball.radius) / CANVAS_HEIGHT) * 100,
  size: ((ball.radius * 2) / CANVAS_WIDTH) * 100,
  colorIndex: ball.colorIndex,
});
