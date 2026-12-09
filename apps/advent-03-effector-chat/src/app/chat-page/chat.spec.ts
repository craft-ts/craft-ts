import { describe, expect, it } from 'vitest';
import {
  appendMessage,
  createOid,
  latency,
  messageView,
  parseHistory,
  parseSession,
  pickName,
  removeMessage,
  STAR_WARS_NAMES,
  type Message,
} from './chat';

const luke = { id: 'a1', name: 'Luke Skywalker' };
const leia = { id: 'b2', name: 'Leia Organa' };
const hello: Message = { id: 'm1', author: luke, text: 'Hello', timestamp: 1 };
const there: Message = { id: 'm2', author: leia, text: 'There', timestamp: 2 };

describe('stored data', () => {
  it('reads a stored history and drops what is not a message', () => {
    const source = JSON.stringify([hello, { id: 3 }, there, null]);
    expect(parseHistory(source)).toEqual([hello, there]);
  });

  it('starts with an empty history when nothing or garbage is stored', () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory('')).toEqual([]);
    expect(parseHistory('{not json')).toEqual([]);
    expect(parseHistory('{"id":"x"}')).toEqual([]);
  });

  it('reads a stored session, or none', () => {
    expect(parseSession(JSON.stringify({ ...luke, extra: true }))).toEqual(
      luke,
    );
    expect(parseSession(null)).toBeUndefined();
    expect(parseSession('"Luke"')).toBeUndefined();
  });
});

describe('history writes', () => {
  it('appends at the end and removes by id', () => {
    const history = appendMessage([hello], there);
    expect(history).toEqual([hello, there]);
    expect(removeMessage(history, 'm1')).toEqual([there]);
    expect(removeMessage(history, 'unknown')).toEqual(history);
  });
});

describe('ids, names and latency from a random source', () => {
  it('builds a Mongo-like id: seconds in hex then sixteen hex digits', () => {
    const id = createOid(1_700_000_000_000, () => 0.999);
    expect(id).toBe(`${(1_700_000_000).toString(16)}${'f'.repeat(16)}`);
    expect(createOid(0, () => 0)).toBe(`0${'0'.repeat(16)}`);
  });

  it('picks a Star Wars name for every random value', () => {
    expect(pickName(0)).toBe(STAR_WARS_NAMES[0]);
    expect(pickName(0.9999)).toBe(STAR_WARS_NAMES.at(-1));
    expect(pickName(1)).toBe(STAR_WARS_NAMES.at(-1));
  });

  it('waits between 0 and 1.5 s, like upstream wait()', () => {
    expect(latency(0)).toBe(0);
    expect(latency(0.5)).toBe(750);
    expect(latency(0.9999)).toBeLessThan(1500);
  });
});

describe('message view', () => {
  it('marks the messages of the current session and the deleting state', () => {
    expect(messageView(hello, false, luke)).toMatchObject({
      from: 'De : Luke Skywalker',
      mineAxis: 'mine',
      deleteLabel: 'Supprimer',
      deleteAriaLabel: 'Supprimer le message « Hello »',
    });
    expect(messageView(hello, true, leia)).toMatchObject({
      mineAxis: null,
      deleteLabel: 'Suppression…',
    });
    expect(messageView(hello, false, undefined).mineAxis).toBeNull();
  });
});
