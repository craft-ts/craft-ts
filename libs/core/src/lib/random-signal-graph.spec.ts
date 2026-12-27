/**
 * Random graphs of computeds, with conditional dependencies, against a model
 * that recomputes everything from the sources.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  craftBatch,
  craftComputed,
  craftSignal,
  craftWatch,
} from './host/craft-signal';
import {
  RANDOM_TIMEOUT,
  withReplay,
} from '../../../../test-support/random-run';

const SOURCES = 4;

type Node = { deps: number[]; cond: boolean; mod: number };
type Write = readonly [source: number, value: number];
type Operation =
  | { type: 'set'; write: Write }
  | { type: 'read'; index: number }
  | { type: 'batch'; writes: Write[]; read: number | null };

const node: fc.Arbitrary<Node> = fc.record({
  deps: fc.array(fc.nat(1000), { minLength: 1, maxLength: 4 }),
  cond: fc.boolean(),
  mod: fc.integer({ min: 2, max: 5 }),
});

const write: fc.Arbitrary<Write> = fc.tuple(fc.nat(SOURCES - 1), fc.nat(6));

const set: fc.Arbitrary<Operation> = fc.record({
  type: fc.constant('set' as const),
  write,
});
const read: fc.Arbitrary<Operation> = fc.record({
  type: fc.constant('read' as const),
  index: fc.nat(1000),
});
const maybeRead: fc.Arbitrary<number | null> = fc.option(fc.nat(1000));
const batch: fc.Arbitrary<Operation> = fc.record({
  type: fc.constant('batch' as const),
  writes: fc.array(write, { minLength: 1, maxLength: 4 }),
  read: maybeRead,
});

/** A node reads only the sources and the nodes before it: no cycle. */
const evaluate = (
  { deps, cond, mod }: Node,
  position: number,
  get: (index: number) => number,
): number => {
  const [head, ...rest] = deps.map((dep) => dep % (SOURCES + position));
  const first = get(head!);
  if (cond && first % 2 === 1) return first % mod;
  return rest.reduce((sum, index) => sum + get(index), first) % mod;
};

const graph = (
  operations: fc.Arbitrary<Operation>,
  check: (seen: number[], wanted: number[]) => void,
) =>
  fc.property(
    fc.array(node, { minLength: 1, maxLength: 12 }),
    fc.array(operations, { maxLength: 25 }),
    fc.array(fc.nat(1000), { minLength: 1, maxLength: 3 }),
    (nodes, run, watched) => {
      const model = [0, 1, 2, 3];
      const sources = model.map((value) => craftSignal(value));
      const cells: (() => number)[] = [...sources];
      nodes.forEach((definition, position) =>
        cells.push(
          craftComputed(() =>
            evaluate(definition, position, (index) => cells[index]!()),
          ),
        ),
      );
      const oracle = (index: number): number =>
        index < SOURCES
          ? model[index]!
          : evaluate(nodes[index - SOURCES]!, index - SOURCES, oracle);
      const apply = ([source, value]: Write) => {
        model[source] = value;
        sources[source]!.set(value);
      };
      const expectRead = (index: number) =>
        expect(cells[index % cells.length]!()).toBe(
          oracle(index % cells.length),
        );

      const effects = watched.map((pick) => {
        const index = pick % cells.length;
        const seen: number[] = [];
        const wanted = [oracle(index)];
        const watch = craftWatch(() => void seen.push(cells[index]!()));
        return { index, seen, wanted, watch };
      });

      try {
        for (const operation of run) {
          if (operation.type === 'set') apply(operation.write);
          else if (operation.type === 'read') expectRead(operation.index);
          else {
            craftBatch(() =>
              operation.writes.forEach((next, position) => {
                apply(next);
                // A read in the middle of a batch must already be right.
                if (position === 0 && operation.read !== null) {
                  expectRead(operation.read);
                }
              }),
            );
          }
          for (const { index, seen, wanted } of effects) {
            const value = oracle(index);
            if (wanted.at(-1) !== value) wanted.push(value);
            check(seen, wanted);
          }
        }
        cells.forEach((_, index) => expectRead(index));
      } finally {
        effects.forEach(({ watch }) => watch.destroy());
      }
    },
  );

describe('random signal graphs', () => {
  // Only the value: a batch ending where it started may still run the effect.
  it(
    'gives the right values, batches included',
    {
      timeout: RANDOM_TIMEOUT,
    },
    async () => {
      await withReplay(1000, (run) =>
        fc.assert(
          graph(fc.oneof(set, read, batch), (seen, wanted) =>
            expect(seen.at(-1)).toBe(wanted.at(-1)),
          ),
          run,
        ),
      );
    },
  );

  it(
    'runs an effect only when its value changes, without batches',
    {
      timeout: RANDOM_TIMEOUT,
    },
    async () => {
      await withReplay(1000, (run) =>
        fc.assert(
          graph(fc.oneof(set, read), (seen, wanted) =>
            expect(seen).toEqual(wanted),
          ),
          run,
        ),
      );
    },
  );
});
