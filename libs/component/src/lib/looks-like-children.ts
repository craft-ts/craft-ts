/**
 * Tells a tag helper whether its first argument is children rather than props.
 * A reader written as a generator object (`Texts.translate('k')`) is children:
 * its `next` method gives it away.
 */
export function looksLikeChildren(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    Array.isArray(value) ||
    typeof value !== 'object' ||
    ('next' in value &&
      typeof (value as { next?: unknown }).next === 'function') ||
    ('kind' in value && typeof (value as { kind?: unknown }).kind === 'string')
  );
}
