import { describe, expect, it } from 'vitest';
import {
  applyCanvasPatches,
  arrowViews,
  boxViews,
  boxWidth,
  createBox,
  EMPTY_JOURNAL,
  generateStuff,
  INITIAL_CANVAS,
  isCanvas,
  JOURNAL_SIZE,
  journalSummary,
  placeBox,
  record,
  renameBox,
  selectBox,
  type Canvas,
} from './canvas';
import { diffJson } from '../json-patch';

const ROTTERDAM = 'ce9131ee-f528-4952-a012-543780c5e66d';
const BRATISLAVA = '14194d76-aa31-45c5-a00c-104cc550430f';

describe('Box (upstream domain-state.spec.js)', () => {
  it('moves, and patches only the coordinates that changed', () => {
    const moved = placeBox(INITIAL_CANVAS, ROTTERDAM, 123, 100);
    expect(moved.boxes[ROTTERDAM]).toEqual({
      id: ROTTERDAM,
      name: 'Rotterdam',
      x: 123,
      y: 100,
    });
    expect(diffJson(INITIAL_CANVAS, moved)).toEqual([
      { op: 'replace', path: `/boxes/${ROTTERDAM}/x`, value: 123 },
    ]);
  });

  it('keeps the same canvas when nothing changes', () => {
    expect(placeBox(INITIAL_CANVAS, ROTTERDAM, 100, 100)).toBe(INITIAL_CANVAS);
    expect(placeBox(INITIAL_CANVAS, 'nope', 1, 1)).toBe(INITIAL_CANVAS);
    expect(renameBox(INITIAL_CANVAS, ROTTERDAM, 'Rotterdam')).toBe(
      INITIAL_CANVAS,
    );
    expect(selectBox(INITIAL_CANVAS, null)).toBe(INITIAL_CANVAS);
  });

  it('is as wide as its caption (view `width`)', () => {
    expect(boxWidth({ id: 'b', name: 'hal', x: 0, y: 0 })).toBe(45);
    const renamed = renameBox(INITIAL_CANVAS, BRATISLAVA, 'Wien');
    expect(boxViews(renamed).find((box) => box.id === BRATISLAVA)?.width).toBe(
      60,
    );
  });
});

describe('Store actions', () => {
  it('selects only an existing box (types.reference)', () => {
    expect(selectBox(INITIAL_CANVAS, BRATISLAVA).selection).toBe(BRATISLAVA);
    expect(selectBox(INITIAL_CANVAS, 'unknown').selection).toBeNull();
  });

  it('createBox selects the new box and links it from the previous selection', () => {
    const selected = selectBox(INITIAL_CANVAS, ROTTERDAM);
    const created = createBox(selected, {
      id: 'n1',
      arrowId: 'a1',
      name: 'Hi.',
      x: 10,
      y: 20,
    });
    expect(created.selection).toBe('n1');
    expect(created.arrows.at(-1)).toEqual({
      id: 'a1',
      from: ROTTERDAM,
      to: 'n1',
    });
    expect(diffJson(selected, created)).toEqual([
      {
        op: 'add',
        path: '/boxes/n1',
        value: { id: 'n1', name: 'Hi.', x: 10, y: 20 },
      },
      {
        op: 'add',
        path: '/arrows/1',
        value: { id: 'a1', from: ROTTERDAM, to: 'n1' },
      },
      { op: 'replace', path: '/selection', value: 'n1' },
    ]);
  });

  it('createBox without a selection draws no arrow', () => {
    const created = createBox(INITIAL_CANVAS, {
      id: 'n1',
      arrowId: 'a1',
      name: 'Hi.',
      x: 0,
      y: 0,
    });
    expect(created.arrows).toHaveLength(1);
  });

  it('generateStuff adds `count` boxes named #i and `count` arrows', () => {
    let seed = 0;
    const random = {
      next: () => (seed = (seed * 9301 + 49297) % 233280) / 233280,
      uuid: () => `id-${seed++}`,
    };
    const generated = generateStuff(INITIAL_CANVAS, 20, random);
    expect(Object.keys(generated.boxes)).toHaveLength(22);
    expect(generated.arrows).toHaveLength(21);
    expect(
      Object.values(generated.boxes)
        .map((box) => box.name)
        .filter((name) => name.startsWith('#')),
    ).toHaveLength(20);
    expect(diffJson(INITIAL_CANVAS, generated)).toHaveLength(40);
    expect(
      generated.arrows.every(
        ({ from, to }) => from in generated.boxes && to in generated.boxes,
      ),
    ).toBe(true);
  });
});

describe('views', () => {
  it('draws an arrow between box centres, and none to a missing box', () => {
    expect(arrowViews(INITIAL_CANVAS)).toEqual([
      {
        id: '7b5d33c1-5e12-4278-b1c5-e4ae05c036bd',
        d: 'M167.5 130 L725 330',
      },
    ]);
    const dangling: Canvas = {
      ...INITIAL_CANVAS,
      arrows: [{ id: 'x', from: ROTTERDAM, to: 'gone' }],
    };
    expect(arrowViews(dangling)).toEqual([]);
  });
});

describe('applyCanvasPatches (applyPatch with type checks)', () => {
  it('applies a valid batch', () => {
    const next = applyCanvasPatches(INITIAL_CANVAS, [
      { op: 'replace', path: `/boxes/${ROTTERDAM}/name`, value: 'Delft' },
      { op: 'replace', path: '/selection', value: ROTTERDAM },
    ]);
    expect(next.boxes[ROTTERDAM]?.name).toBe('Delft');
    expect(next.selection).toBe(ROTTERDAM);
  });

  it('refuses a batch that breaks the model', () => {
    expect(
      applyCanvasPatches(INITIAL_CANVAS, [
        { op: 'replace', path: `/boxes/${ROTTERDAM}/x`, value: 'left' },
      ]),
    ).toBe(INITIAL_CANVAS);
    expect(
      applyCanvasPatches(INITIAL_CANVAS, [
        { op: 'add', path: '/boxes/other', value: { id: 'mismatch' } },
      ]),
    ).toBe(INITIAL_CANVAS);
    expect(
      applyCanvasPatches(INITIAL_CANVAS, [{ op: 'remove', path: '/arrows' }]),
    ).toBe(INITIAL_CANVAS);
  });

  it('recognises the canvas shape', () => {
    expect(isCanvas(INITIAL_CANVAS)).toBe(true);
    expect(isCanvas({ boxes: {}, arrows: [], selection: 3 })).toBe(false);
  });
});

describe('journal', () => {
  it('counts both directions and keeps the latest messages first', () => {
    const journal = Array.from({ length: 10 }).reduce(
      (current: typeof EMPTY_JOURNAL, _, index) =>
        record(current, index % 2 ? 'received' : 'sent', [
          { op: 'replace', path: '/selection', value: `b${index}` },
        ]),
      EMPTY_JOURNAL,
    );
    expect(journalSummary(journal)).toBe('5 envoyé(s) · 5 reçu(s)');
    expect(journal.entries).toHaveLength(JOURNAL_SIZE);
    expect(journal.entries[0]).toEqual({
      seq: 10,
      direction: 'received',
      lines: ['replace /selection "b9"'],
    });
  });

  it('abbreviates a large message', () => {
    const patches = Array.from({ length: 40 }, (_, index) => ({
      op: 'remove' as const,
      path: `/arrows/${index}`,
    }));
    expect(record(EMPTY_JOURNAL, 'sent', patches).entries[0]?.lines).toEqual([
      'remove /arrows/0',
      'remove /arrows/1',
      'remove /arrows/2',
      '… 37 autres patchs',
    ]);
  });
});
