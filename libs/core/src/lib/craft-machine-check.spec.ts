import { describe, expect, it } from 'vitest';
import { checkCraftMachine, CraftMachineCheckError, CraftMachineRandom, replayCraftMachine } from './craft-machine-check';

describe('checkCraftMachine', () => {
  const options = {
    seed: 12, runs: 5, steps: 8,
    initial: () => 0,
    generate: (random: CraftMachineRandom) => random.integer(3),
    transition: (state: number, command: number) => state + command,
    invariant: (state: number) => { if (state < 0) throw new Error('negative'); },
  };
  it('generates reproducible sequences and checks every transition', () => {
    expect(() => checkCraftMachine(options)).not.toThrow();
    expect(replayCraftMachine(options, [1, 2, 0])).toBe(3);
  });
  it('reports a minimized concrete replay', () => {
    expect(() => checkCraftMachine({ ...options, generate: () => 1, transition: (s: number, c: number) => s + c,
      invariant: (s: number) => { if (s >= 3) throw new Error('too large'); } }))
      .toThrow(CraftMachineCheckError);
    try {
      checkCraftMachine({ ...options, generate: () => 1, transition: (s: number, c: number) => s + c,
        invariant: (s: number) => { if (s >= 3) throw new Error('too large'); } });
    } catch (error) {
      expect((error as CraftMachineCheckError<number>).failure.replay).toEqual([1, 1, 1]);
    }
  });
  it('provides deterministic bounded random integers', () => {
    expect(new CraftMachineRandom(4).integer(20)).toBe(new CraftMachineRandom(4).integer(20));
  });
});
