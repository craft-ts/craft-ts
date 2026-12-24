import { describe, expect, it } from 'vitest';
import { sameContent } from './same-content';

describe('sameContent', () => {
  class Money {
    constructor(readonly amount: number) {}
  }
  const shared = () => 1;
  const symbol = Symbol('key');

  it.each<[string, unknown, unknown]>([
    ['primitives', 1, 1],
    ['NaN', { n: NaN }, { n: NaN }],
    ['nested objects', { a: { b: [1, 2] } }, { a: { b: [1, 2] } }],
    ['key order', { a: 1, b: 2 }, { b: 2, a: 1 }],
    ['dates', { at: new Date(5) }, { at: new Date(5) }],
    ['invalid dates', new Date(NaN), new Date(NaN)],
    ['the same function', { f: shared }, { f: shared }],
    [
      'objects without prototype',
      Object.assign(Object.create(null), { a: 1 }),
      Object.assign(Object.create(null), { a: 1 }),
    ],
  ])('same: %s', (_name, a, b) => {
    expect(sameContent(a, b)).toBe(true);
  });

  it.each<[string, unknown, unknown]>([
    ['a value', { a: 1 }, { a: 2 }],
    ['an absent key is not undefined', { a: undefined }, { b: undefined }],
    ['one more key', { a: 1 }, { a: 1, b: undefined }],
    ['length', [1], [1, 2]],
    ['order of a list', [1, 2], [2, 1]],
    ['array and object', [], {}],
    ['null and object', null, {}],
    ['zero and minus zero', 0, -0],
    ['dates', new Date(5), new Date(6)],
    ['two functions', { f: () => 1 }, { f: () => 1 }],
    ['maps', new Map([[1, 1]]), new Map([[1, 1]])],
    ['sets', new Set([1]), new Set([1])],
    ['class instances', new Money(1), new Money(1)],
    ['symbol keys', { [symbol]: 1 }, { [symbol]: 1 }],
  ])('different: %s', (_name, a, b) => {
    expect(sameContent(a, b)).toBe(false);
  });

  it('answers on a cycle and on shared graphs instead of running forever', () => {
    const cycle = () => {
      const node: { self?: unknown } = {};
      node.self = node;
      return node;
    };
    expect(sameContent(cycle(), cycle())).toBe(false);

    const graph = () => {
      let node: unknown = {};
      for (let level = 0; level < 60; level += 1) node = [node, node];
      return node;
    };
    expect(sameContent(graph(), graph())).toBe(false);
  });
});
