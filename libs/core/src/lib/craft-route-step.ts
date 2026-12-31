import { isGenerator } from './craft-generator-runtime';

/**
 * Whether a step of a route is running, its `redirectTo` or one of its guards:
 * what it asks of the router is asked by the navigation itself, not by someone.
 */
let steps = 0;

export function ɵcraftIsRouteStep(): boolean {
  return steps > 0;
}

function inStep<T>(run: () => T): T {
  steps++;
  try {
    return run();
  } finally {
    steps--;
  }
}

/** A step written as a generator, marked each time it goes on. */
export function ɵcraftRouteStepProgram(
  program: Generator<unknown, unknown, unknown>,
): Generator<unknown, unknown, unknown> {
  const marked: Generator<unknown, unknown, unknown> = {
    next: (...args) => inStep(() => program.next(...args)),
    return: (value) => inStep(() => program.return(value)),
    throw: (error) => inStep(() => program.throw(error)),
    [Symbol.iterator]: () => marked,
  };
  return marked;
}

/** A step written as a function: what it returns may be a program to run. */
export function ɵcraftRouteStep(run: () => unknown): unknown {
  const result = inStep(run);
  return isGenerator(result) ? ɵcraftRouteStepProgram(result) : result;
}
