import { describe, expect, it } from 'vitest';
import {
  checkCraftMachine,
  CraftMachineCheckError,
  replayCraftMachine,
} from './craft-machine-check';
import { SeededCraftRandomRuntime } from './craft-random-runtime';

describe('checkCraftMachine', () => {
  const options = {
    seed: 12,
    runs: 5,
    steps: 8,
    initial: () => 0,
    generate: (random: SeededCraftRandomRuntime) =>
      Math.floor(random.next() * 3),
    transition: (state: number, command: number) => state + command,
    invariant: (state: number) => {
      if (state < 0) throw new Error('negative');
    },
  };
  it('generates reproducible sequences and checks every transition', () => {
    expect(() => checkCraftMachine(options)).not.toThrow();
    expect(replayCraftMachine(options, [1, 2, 0])).toBe(3);
  });
  it('reports a minimized concrete replay', () => {
    expect(() =>
      checkCraftMachine({
        ...options,
        generate: () => 1,
        transition: (s: number, c: number) => s + c,
        invariant: (s: number) => {
          if (s >= 3) throw new Error('too large');
        },
      }),
    ).toThrow(CraftMachineCheckError);
    try {
      checkCraftMachine({
        ...options,
        generate: () => 1,
        transition: (s: number, c: number) => s + c,
        invariant: (s: number) => {
          if (s >= 3) throw new Error('too large');
        },
      });
    } catch (error) {
      expect((error as CraftMachineCheckError<number>).failure.replay).toEqual([
        1, 1, 1,
      ]);
    }
  });
  it('rejects false and async invariants without checking the initial state', () => {
    expect(() =>
      replayCraftMachine(
        {
          initial: () => 0,
          transition: (state: number) => state,
          invariant: () => false,
        },
        [],
      ),
    ).not.toThrow();
    expect(() =>
      replayCraftMachine(
        {
          initial: () => 0,
          transition: (state: number) => state,
          invariant: () => false,
        },
        [1],
      ),
    ).toThrow('returned false');
    expect(() =>
      replayCraftMachine(
        {
          initial: () => 0,
          transition: (state: number) => state,
          invariant: (() => Promise.resolve(true)) as never,
        },
        [1],
      ),
    ).toThrow('must be synchronous');
  });
  it('preserves the failure signature while shrinking', () => {
    try {
      checkCraftMachine({
        ...options,
        generate: () => 1,
        steps: 4,
        invariant: (state: number) => {
          if (state >= 3) throw new Error('target');
        },
      });
    } catch (error) {
      expect(
        (error as CraftMachineCheckError<number>).failure.error,
      ).toMatchObject({ message: 'target' });
      expect((error as CraftMachineCheckError<number>).failure.replay).toEqual([
        1, 1, 1,
      ]);
    }
  });
  it('shrinks no-op prefixes while retaining the invariant failure', () => {
    const commands: string[] = ['noop', 'noop', 'fail'];
    try {
      checkCraftMachine({
        seed: 1,
        runs: 1,
        steps: commands.length,
        initial: () => 0,
        generate: (() => commands.shift()!) as (
          random: SeededCraftRandomRuntime,
        ) => string,
        transition: (state, command) => state + (command === 'fail' ? 1 : 0),
        invariant: (state) => {
          if (state === 1) throw new Error('same failure');
        },
      });
    } catch (error) {
      expect((error as CraftMachineCheckError<string>).failure.replay).toEqual([
        'fail',
      ]);
    }
  });
  it('draws the exact stream of a seeded runtime, run after run', () => {
    // Frozen values: a seed must keep producing these commands across versions.
    const draws: number[][] = [];
    let calls = 0;
    checkCraftMachine({
      seed: 12,
      runs: 2,
      steps: 4,
      initial: () => 0,
      generate: (random) => {
        expect(random).toBeInstanceOf(SeededCraftRandomRuntime);
        const value = random.next();
        (draws[Math.floor(calls++ / 4)] ??= []).push(value);
        return value;
      },
      transition: (state) => state,
      invariant: () => undefined,
    });
    expect(draws).toEqual([
      [
        0.0007554022595286369, 0.18754816334694624, 0.9582950577605516,
        0.28838649159297347,
      ],
      [
        0.00081835244782269, 0.20329559152014554, 0.4086682740598917,
        0.35751600400544703,
      ],
    ]);
  });
  it('generates the same commands for the same seed', () => {
    const commands: number[] = [];
    checkCraftMachine({
      ...options,
      runs: 1,
      steps: 10,
      generate: (random) => {
        const command = Math.floor(random.next() * 3);
        commands.push(command);
        return command;
      },
    });
    expect(commands).toEqual([0, 0, 2, 0, 2, 0, 0, 2, 1, 1]);
  });
});
