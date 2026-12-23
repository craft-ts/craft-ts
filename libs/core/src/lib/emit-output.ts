import { isGenerator } from './craft-generator-runtime';

/**
 * Calls an output from a generator body, and runs the action a parent gave it.
 *
 * An `Output<Handler>` called inside a generator returns what the handler
 * returns. When the parent passed a generator or a yieldable method, that is an
 * iterator nothing drives, and the action is silently lost. `emitOutput` drives
 * it, and accepts a plain callback or a missing output as well.
 *
 * ```ts
 * button({ *click(event: Event) { yield* emitOutput(inputs.onSelect, event); } })
 * ```
 */
export function* emitOutput<Args extends readonly unknown[]>(
  output: ((...args: Args) => unknown) | undefined,
  ...args: Args
): Generator<never, void, unknown> {
  const result = output?.(...args);
  if (isGenerator(result)) {
    yield* result as Generator<never, unknown, unknown>;
  }
}
