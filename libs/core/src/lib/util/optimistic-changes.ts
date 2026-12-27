import { untracked } from '../host/craft-compat';

/**
 * The optimistic changes not yet answered, per targeted resource. It is shared
 * by every reaction on that resource, so that taking one change back does not
 * take the others with it.
 */
export type OptimisticTarget = {
  value(): unknown;
  hasValue(): boolean;
  status(): string;
  set(value: unknown): unknown;
  reload(cause: 'mutation'): boolean;
};
type Change = {
  before: unknown;
  after: unknown;
  replay: Replay;
  settled: boolean;
};
export type OptimisticChange = {
  /** The write was answered: the change stays. */
  settle(): void;
  /** The write was cancelled: the previous value comes back. */
  revert(): void;
};

const pending = new WeakMap<OptimisticTarget, Change[]>();

const read = (target: OptimisticTarget): unknown =>
  untracked(() => (target.hasValue() ? target.value() : undefined));

/** Applies the change again and returns what it wrote, if it wrote. */
type Replay = () => { value: unknown } | undefined;

/**
 * Records a change just written to `target`, from `before` to `after`. The
 * caller passes the value it wrote: read back while effects are being flushed,
 * the resource can still show the previous one.
 */
export function trackOptimisticChange(
  target: OptimisticTarget,
  before: unknown,
  after: unknown,
  replay: Replay,
): OptimisticChange | undefined {
  if (Object.is(before, after)) return undefined;
  const change: Change = { before, after, replay, settled: false };
  const changes = pending.get(target);
  if (changes) changes.push(change);
  else pending.set(target, [change]);

  const forgetWhenAllSettled = () => {
    if (pending.get(target)?.every((entry) => entry.settled))
      pending.delete(target);
  };
  return {
    settle() {
      change.settled = true;
      forgetWhenAllSettled();
    },
    revert() {
      revertChange(target, change);
      forgetWhenAllSettled();
    },
  };
}

export const readOptimisticBase = read;

function revertChange(target: OptimisticTarget, change: Change): void {
  const changes = pending.get(target);
  const index = changes?.indexOf(change) ?? -1;
  if (!changes || index < 0) return;
  const status = untracked(() => target.status());
  // A load answered since: the server value replaced every optimistic one.
  if (status === 'resolved') {
    pending.delete(target);
    return;
  }
  const later = changes.splice(index).slice(1);
  const current = read(target);
  const untouched = [change, ...later].every((entry, position) =>
    Object.is(entry.after, later[position]?.before ?? current),
  );
  let written = false;
  if (untouched) {
    target.set(change.before);
    written = true;
    let value = change.before;
    for (const entry of later) {
      entry.before = value;
      const replayed = entry.replay();
      if (replayed) value = replayed.value;
      entry.after = value;
    }
  } else {
    // Something else wrote in between: take back only what is still as the
    // cancelled change left it.
    const without = (value: unknown) =>
      withoutChange(change.before, change.after, value);
    const next = without(current);
    if (!Object.is(next, current)) {
      target.set(next);
      written = true;
    }
    for (const entry of later) {
      entry.before = without(entry.before);
      entry.after = without(entry.after);
    }
  }
  changes.push(...later);
  // Writing cancels a load in flight; a value taken back to nothing needs one.
  if (
    written &&
    (status === 'loading' ||
      status === 'reloading' ||
      read(target) === undefined)
  )
    target.reload('mutation');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** `current` minus what turned `before` into `after`, object key by key. */
function withoutChange(
  before: unknown,
  after: unknown,
  current: unknown,
): unknown {
  if (Object.is(before, after)) return current;
  if (Object.is(current, after)) return before;
  if (
    !isPlainObject(before) ||
    !isPlainObject(after) ||
    !isPlainObject(current)
  )
    return current;
  const entries = new Map(Object.entries(current));
  let changed = false;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const value = withoutChange(before[key], after[key], current[key]);
    if (Object.is(value, current[key])) continue;
    changed = true;
    if (value === undefined && !(key in before)) entries.delete(key);
    else entries.set(key, value);
  }
  return changed ? Object.fromEntries(entries) : current;
}
