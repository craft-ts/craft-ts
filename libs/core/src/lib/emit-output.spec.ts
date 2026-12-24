import { describe, expect, it, vi } from 'vitest';
import { emitOutput } from './emit-output';

describe('emitOutput', () => {
  it('calls a plain callback once with its arguments', () => {
    const output = vi.fn((_id: string, _count: number) => 'ignored');

    expect([...emitOutput(output, 'a', 2)]).toEqual([]);
    expect(output.mock.calls).toEqual([['a', 2]]);
  });

  it('drives the generator a parent passed', () => {
    const seen: string[] = [];
    const output = function* (value: string) {
      seen.push(value);
    };

    // What a bare call in a generator body does: the action is lost.
    output('lost');
    expect(seen).toEqual([]);

    expect([...emitOutput(output, 'kept')]).toEqual([]);
    expect(seen).toEqual(['kept']);
  });

  it('forwards what the action yields to the host', () => {
    const output = function* () {
      yield 'request';
    };

    expect([...emitOutput(output)]).toEqual(['request']);
  });

  it('accepts a missing output', () => {
    expect([...emitOutput(undefined)]).toEqual([]);
  });
});
