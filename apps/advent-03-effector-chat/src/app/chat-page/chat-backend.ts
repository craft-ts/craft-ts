/**
 * The effects of upstream `shared/api`, as Craft generator loaders.
 *
 * Effector runs `createEffect(async () => …)` handlers; Craft runs the same
 * steps as generators, so the clock, the random source and the storage are
 * the injected Craft boundaries (`CraftTemporalRuntime`, `CraftRandomRuntime`,
 * `LocalStorage`) and a recorded session can replay them. A failed write is a
 * typed `craftException` instead of a thrown error.
 */
import {
  craftException,
  craftGen,
  CraftRandomRuntime,
  craftSleep,
  CraftTemporalRuntime,
  LocalStorage,
} from '@craft-ts/core';
import {
  appendMessage,
  createOid,
  HISTORY_KEY,
  latency,
  parseHistory,
  parseSession,
  pickName,
  removeMessage,
  SESSION_KEY,
  type Author,
  type Message,
  type Session,
} from './chat';

/** `wait()`: a random latency in [0, 1500) ms. */
function* wait() {
  const random = yield* CraftRandomRuntime();
  yield* craftSleep(latency(random.next()), { owner: 'chat-latency' }); // ! si peut faire yield* CraftRandomRuntime.next(); directement ça serait plus concis
}

function* newOid() {
  const random = yield* CraftRandomRuntime();
  const clock = yield* CraftTemporalRuntime();
  return createOid(clock.dateNow(), () => random.next()); // ! pareil ici yield* CraftRandomRuntime.next(); et yield * CraftTemporalRuntime.now() dans createOid directement, favoriser une règle eslint pour que ce soit en place je pense
}

/** Upstream: "`saveHistory` and `loadHistory` can throw exceptions". */
const ensureWritable = craftGen(function* (storageFull: boolean) {
  return storageFull ? craftException({ _tag: 'STORAGE_FULL' }) : true;
});

/** Upstream `sample({ filter: form.author !== null })` drops the send. */
const requireAuthor = craftGen(function* (author: Author | undefined) {
  return author ?? craftException({ _tag: 'NOT_LOGGED_IN' });
});

function* saveHistory(messages: readonly Message[]) {
  yield* LocalStorage.setItem(HISTORY_KEY, JSON.stringify(messages));
}

/** `messagesLoadFx`: read the storage, then wait. */
// ! le history ne devrait-il aps être un state à par entière ?
export function* loadHistory() {
  const source = yield* LocalStorage.getItem(HISTORY_KEY);
  yield* wait();
  return parseHistory(source);
}

export interface SendMessage {
  readonly text: string;
  readonly author: Author | undefined;
  /** Simulates the `saveHistory` failure upstream mentions (full storage). */
  readonly storageFull: boolean;
}

/**
 * `messageSendFx`: build the message, wait for `messagesLoadFx`, save, wait.
 * It resolves with the history it saved, so the read side takes the storage
 * as it is now, like upstream's `$messages.on(messagesLoadFx.doneData)`.
 */
export function* sendMessage({ text, author, storageFull }: SendMessage) {
  const clock = yield* CraftTemporalRuntime();
  const message: Message = {
    id: yield* newOid(),
    author: yield* requireAuthor(author),
    timestamp: clock.dateNow(),
    text,
  };
  const history = yield* loadHistory();
  yield* ensureWritable(storageFull);
  const saved = appendMessage(history, message);
  yield* saveHistory(saved);
  yield* wait();
  return saved;
}

export interface DeleteMessage {
  readonly id: string;
  readonly storageFull: boolean;
}

/** `messageDeleteFx`: wait for `messagesLoadFx`, filter, wait, save. */
export function* deleteMessage({ id, storageFull }: DeleteMessage) {
  const history = yield* loadHistory();
  const updated = removeMessage(history, id);
  yield* wait();
  yield* ensureWritable(storageFull);
  yield* saveHistory(updated);
  return updated;
}

/** `sessionLoadFx`: read the storage, then wait. */
export function* loadSession() {
  const source = yield* LocalStorage.getItem(SESSION_KEY);
  yield* wait();
  return parseSession(source);
}

/** `sessionCreateFx`: no latency upstream. */
export function* createSession() {
  const random = yield* CraftRandomRuntime();
  const session: Session = {
    id: yield* newOid(),
    name: pickName(random.next()),
  };
  yield* LocalStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

/** `sessionDeleteFx`: forget the session, then wait. */
export function* deleteSession() {
  yield* LocalStorage.removeItem(SESSION_KEY);
  yield* wait();
  return true;
}
