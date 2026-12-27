/**
 * Seed and size of a random property. CI keeps the fixed seed; a nightly run
 * draws new ones with CRAFT_RANDOM_SEED, and CRAFT_RANDOM_RUNS draws more
 * cases. Outside the libraries: two of them use it and neither ships it.
 */
import { expect } from 'vitest';

/** Many more cases than by default must not hit the 5 s test timeout. */
export const RANDOM_TIMEOUT = 120_000;

const fromEnv = (name: string, fallback: number) => {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  // A typo must not silently test something else.
  if (!Number.isInteger(value)) {
    throw new Error(`${name} must be an integer, got "${raw}"`);
  }
  return value;
};

const replayCommand = (seed: number, numRuns: number) => {
  const { testPath = '', currentTestName = '' } = expect.getState();
  const [, project, file] = /\/(libs\/[^/]+)\/(.*)$/.exec(testPath) ?? [];
  const name = currentTestName.split(' > ').at(-1);
  return `CRAFT_RANDOM_SEED=${seed} CRAFT_RANDOM_RUNS=${numRuns} npx vitest run --config ${project}/vitest.config.ts ${file} -t "${name}"`;
};

/** fast-check reports the seed and counterexample; this adds how to replay. */
export const withReplay = async (
  defaultRuns: number,
  assert: (parameters: {
    seed: number;
    numRuns: number;
  }) => void | Promise<void>,
) => {
  const seed = fromEnv('CRAFT_RANDOM_SEED', 42);
  const numRuns = fromEnv('CRAFT_RANDOM_RUNS', defaultRuns);
  try {
    await assert({ seed, numRuns });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new Error(
      `${error.message}\n\nReplay: ${replayCommand(seed, numRuns)}`,
      { cause: error.cause },
    );
  }
};
