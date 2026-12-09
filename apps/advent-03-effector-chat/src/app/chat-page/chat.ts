/**
 * The data of the Effector "react-and-ts" chat, as pure functions.
 *
 * Upstream keeps them in `shared/api` next to the effects that use them; here
 * the effects become Craft loaders (`chat-backend.ts`) and everything that can
 * be computed without a clock, a random source or a storage lives in this file.
 */

export interface Author {
  readonly id: string;
  readonly name: string;
}

export interface Message {
  readonly id: string;
  readonly author: Author;
  readonly text: string;
  readonly timestamp: number;
}

/** "It is called session because it describes current user session." */
export type Session = Author;

export const HISTORY_KEY = 'effector-example-history';
export const SESSION_KEY = 'effector-example-session';

/** Upstream `wait()` draws a latency in [0, 1500) ms for every call. */
export const MAX_LATENCY_MS = 1500;

/**
 * A sample of the `starWars` dictionary of `unique-names-generator`, the
 * package upstream uses to name a new session.
 */
export const STAR_WARS_NAMES: readonly string[] = [
  'Luke Skywalker',
  'Leia Organa',
  'Han Solo',
  'Chewbacca',
  'Obi-Wan Kenobi',
  'Yoda',
  'Padmé Amidala',
  'Mace Windu',
  'Lando Calrissian',
  'Rey',
  'Finn',
  'Poe Dameron',
  'Ahsoka Tano',
  'Qui-Gon Jinn',
  'Wedge Antilles',
  'Jyn Erso',
];

/** `uniqueNamesGenerator({ dictionaries: [starWars] })`, fed by `random()`. */
export function pickName(random: number): string {
  const index = Math.min(
    STAR_WARS_NAMES.length - 1,
    Math.floor(random * STAR_WARS_NAMES.length),
  );
  return STAR_WARS_NAMES[index] ?? 'Luke Skywalker';
}

/**
 * `createOid()`: a Mongo-like id, eight hex digits of seconds followed by
 * sixteen random hex digits.
 */
export function createOid(nowMs: number, random: () => number): string {
  const seconds = Math.floor(nowMs / 1000).toString(16);
  const tail = Array.from({ length: 16 }, () =>
    Math.floor(random() * 16).toString(16),
  ).join('');
  return `${seconds}${tail}`;
}

export function latency(random: number): number {
  return Math.floor(random * MAX_LATENCY_MS);
}

function isAuthor(value: unknown): value is Author {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'name' in value &&
    typeof value.name === 'string'
  );
}

function isMessage(value: unknown): value is Message {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'text' in value &&
    typeof value.text === 'string' &&
    'timestamp' in value &&
    typeof value.timestamp === 'number' &&
    'author' in value &&
    isAuthor(value.author)
  );
}

function parseJson(source: string | null): unknown {
  if (source === null || source === '') return undefined;
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
}

/** `loadHistory()`: what was stored, or an empty history. */
export function parseHistory(source: string | null): readonly Message[] {
  const value = parseJson(source);
  return Array.isArray(value) ? value.filter(isMessage) : [];
}

/** `sessionLoadFx`: the stored session, or none. */
export function parseSession(source: string | null): Session | undefined {
  const value = parseJson(source);
  return isAuthor(value) ? { id: value.id, name: value.name } : undefined;
}

export function appendMessage(
  history: readonly Message[],
  message: Message,
): readonly Message[] {
  return [...history, message];
}

export function removeMessage(
  history: readonly Message[],
  id: string,
): readonly Message[] {
  return history.filter((message) => message.id !== id);
}

/** Upstream renders `From: {message.author.name}` above the text. */
export function messageView(
  message: Message,
  deleting: boolean,
  session: Session | undefined,
) {
  const mineAxis: 'mine' | null =
    session?.id === message.author.id ? 'mine' : null;
  return {
    id: message.id,
    from: `De : ${message.author.name}`,
    text: message.text,
    mineAxis,
    deleteLabel: deleting ? 'Suppression…' : 'Supprimer',
    deleteAriaLabel: `Supprimer le message « ${message.text} »`,
  };
}

export type MessageView = ReturnType<typeof messageView>;
