/**
 * The web storage keys of the session recorder itself. The persistence builds
 * them here and the recording recognises them here: they hold ids of its own,
 * not data of the user, so masking them is not worth a warning.
 */
export const SHARED_SESSION_ID_KEY = 'craft-debug-session-id';
export const PARTICIPANT_ID_KEY = 'craft-debug-session-participant-id';
export const RESUME_SESSION_METADATA_KEY = 'craft-debug-session-resume';

/** What follows the origin in a key of the recorder. */
const RESUME_SCOPE =
  ':resume:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const SHARED_SESSION_ID_TAIL = new RegExp(
  `^(?:${RESUME_SCOPE})?(?::activity)?$`,
  'i',
);
const PARTICIPANT_ID_TAIL = new RegExp(`^(?:${RESUME_SCOPE})?$`, 'i');

/**
 * Whether `key` is exactly one the recorder writes, in that storage and for this
 * origin. A key of the user that only looks like one is not.
 */
export function isRecorderStorageKey(
  storeName: 'localStorage' | 'sessionStorage',
  key: string,
): boolean {
  const [name, tail] =
    storeName === 'localStorage'
      ? [SHARED_SESSION_ID_KEY, SHARED_SESSION_ID_TAIL]
      : [PARTICIPANT_ID_KEY, PARTICIPANT_ID_TAIL];
  const prefix = `${name}:${location.origin}`;
  return (
    (storeName === 'sessionStorage' && key === RESUME_SESSION_METADATA_KEY) ||
    (key.startsWith(prefix) && tail.test(key.slice(prefix.length)))
  );
}
