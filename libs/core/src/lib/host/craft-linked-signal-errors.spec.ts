import { afterEach, describe, expect, it } from 'vitest';
import { craftUse } from '../craft-use';
import { state } from '../state';
import {
  craftComputed,
  craftLinkedSignal,
  craftSignal,
  craftWatch,
} from './craft-signal';
import { CraftTestBed } from './craft-test-bed';

afterEach(() => CraftTestBed.resetTestingModule());

describe('a derivation that throws', () => {
  const failingOn = (source: () => number, bad: number) => (): number => {
    const value = source();
    if (value === bad) throw new Error('boom');
    return value * 10;
  };

  it('stays in error for every read of a linked signal, then recovers', () => {
    const source = craftSignal(0);
    const linked = craftLinkedSignal({
      source: () => source(),
      computation: failingOn(source, 1),
    });
    expect(linked()).toBe(0);

    source.set(1);
    expect(() => linked()).toThrow('boom');
    expect(() => linked()).toThrow('boom');

    source.set(2);
    expect(linked()).toBe(20);
  });

  it('is not forgotten by a state derived from it', () => {
    const source = craftSignal(0);
    const counter = CraftTestBed.runInCraftContext(() =>
      craftUse(state('counter', craftComputed(failingOn(source, 1)))),
    );
    const read = () => craftUse(counter());
    expect(read()).toBe(0);

    source.set(1);
    expect(read).toThrow('boom');
    expect(read).toThrow('boom');

    source.set(2);
    expect(read()).toBe(20);
  });

  it('is raised by the write that wakes an effect, at each failing value', () => {
    const source = craftSignal(0);
    const linked = craftLinkedSignal({
      source: () => source(),
      computation: failingOn(source, 1),
    });
    const seen: number[] = [];
    const watch = craftWatch(() => void seen.push(linked()));

    expect(() => source.set(1)).toThrow('boom');
    source.set(2);

    expect(seen).toEqual([0, 20]);
    watch.destroy();
  });
});
