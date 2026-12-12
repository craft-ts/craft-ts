import { describe, expect, it } from 'vitest';
import {
  applyJsonPatches,
  describePatch,
  diffJson,
  isJsonPatchList,
  type Json,
} from './json-patch';

describe('diffJson (MST onPatch, derived from two values)', () => {
  it('emits nothing for the same value', () => {
    const value = { a: [1, 2], b: { c: 'x' } };
    expect(diffJson(value, value)).toEqual([]);
    expect(diffJson(value, { a: [1, 2], b: { c: 'x' } })).toEqual([]);
  });

  it('replaces changed leaves with MST-style paths', () => {
    const before = { boxes: { b1: { x: 1, y: 2, name: 'hal' } } };
    const after = { boxes: { b1: { x: 5, y: 2, name: 'hal' } } };
    expect(diffJson(before, after)).toEqual([
      { op: 'replace', path: '/boxes/b1/x', value: 5 },
    ]);
  });

  it('adds and removes keys and array items', () => {
    expect(
      diffJson(
        { keep: 1, gone: 2, list: [1, 2, 3] },
        { keep: 1, list: [1], fresh: { n: null } },
      ),
    ).toEqual([
      { op: 'remove', path: '/gone' },
      { op: 'remove', path: '/list/2' },
      { op: 'remove', path: '/list/1' },
      { op: 'add', path: '/fresh', value: { n: null } },
    ]);
    expect(diffJson({ list: [1] }, { list: [1, 2, 3] })).toEqual([
      { op: 'add', path: '/list/1', value: 2 },
      { op: 'add', path: '/list/2', value: 3 },
    ]);
  });

  it('escapes `~` and `/` in keys (RFC 6901)', () => {
    expect(diffJson({}, { 'a/b~c': 1 })).toEqual([
      { op: 'add', path: '/a~1b~0c', value: 1 },
    ]);
    expect(applyJsonPatches({}, diffJson({}, { 'a/b~c': 1 }))).toEqual({
      'a/b~c': 1,
    });
  });

  it('replaces a value whose type changes', () => {
    expect(diffJson({ s: null }, { s: 'id' })).toEqual([
      { op: 'replace', path: '/s', value: 'id' },
    ]);
  });
});

describe('applyJsonPatches (MST applyPatch)', () => {
  const samples: readonly (readonly [Json, Json])[] = [
    [{ a: 1 }, { a: 2, b: [true] }],
    [{ list: [{ x: 1 }, { x: 2 }] }, { list: [{ x: 3 }] }],
    [{ deep: { er: { est: 'a' } } }, { deep: { er: {} } }],
    [
      [1, 2, 3],
      [3, 2, 1, 0],
    ],
  ];

  it.each(samples)('rebuilds the next value from the diff (%#)', (a, b) => {
    expect(applyJsonPatches(a, diffJson(a, b))).toEqual(b);
  });

  it('never mutates the document', () => {
    const document = { list: [1], nested: { x: 1 } };
    applyJsonPatches(document, [
      { op: 'add', path: '/list/-', value: 2 },
      { op: 'replace', path: '/nested/x', value: 9 },
    ]);
    expect(document).toEqual({ list: [1], nested: { x: 1 } });
  });

  it('refuses a batch when one patch does not fit', () => {
    const document = { a: 1, list: [1] };
    expect(
      applyJsonPatches(document, [
        { op: 'replace', path: '/a', value: 2 },
        { op: 'replace', path: '/missing', value: 1 },
      ]),
    ).toBeUndefined();
    expect(
      applyJsonPatches(document, [{ op: 'remove', path: '/list/4' }]),
    ).toBeUndefined();
    expect(
      applyJsonPatches(document, [{ op: 'add', path: 'no-slash', value: 1 }]),
    ).toBeUndefined();
    expect(
      applyJsonPatches(document, [{ op: 'replace', path: '/a/b', value: 1 }]),
    ).toBeUndefined();
  });
});

describe('isJsonPatchList (what may come off the wire)', () => {
  it('accepts a non-empty list of add / replace / remove', () => {
    expect(
      isJsonPatchList([
        { op: 'replace', path: '/x', value: 1 },
        { op: 'remove', path: '/y' },
      ]),
    ).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isJsonPatchList([])).toBe(false);
    expect(isJsonPatchList('[]')).toBe(false);
    expect(isJsonPatchList([{ op: 'move', path: '/x', from: '/y' }])).toBe(
      false,
    );
    expect(isJsonPatchList([{ op: 'add', path: '/x' }])).toBe(false);
    expect(
      isJsonPatchList([{ op: 'add', path: '/x', value: Number.NaN }]),
    ).toBe(false);
  });
});

it('describes a patch the way the relay logs it', () => {
  expect(
    describePatch({ op: 'replace', path: '/boxes/b1/x', value: 120 }),
  ).toBe('replace /boxes/b1/x 120');
  expect(describePatch({ op: 'remove', path: '/selection' })).toBe(
    'remove /selection',
  );
  expect(
    describePatch({
      op: 'replace',
      path: '/selection',
      value: '14194d76-aa31-45c5-a00c-104cc550430f',
    }),
  ).toBe('replace /selection "14194d76…"');
});
