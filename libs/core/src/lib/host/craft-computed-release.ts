import { getActiveSub, setActiveSub } from 'alien-signals';
import { createReactiveSystem, type ReactiveNode } from 'alien-signals/system';

// alien-signals subscribes a computed to its sources on its first read, and only
// lets go when its LAST SUBSCRIBER leaves. A computed read outside any effect
// never had one: every source kept it — and everything its computation closes
// over — for as long as the source lived.
//
// So a computed nothing subscribes to is detached once the current turn is over,
// remembering what each source held. Its next read reattaches it without
// computing anything when the sources still hold the same, which keeps both the
// cache and the identity of the value; otherwise it computes again.

const MUTABLE = 1;
const RECURSED_CHECK = 4;
const DIRTY = 16;
const PENDING = 32;
const HAS_CHILD_EFFECT = 64;

export type ɵReleasableComputed = {
  /** The kernel node, known from the first evaluation. */
  node?: ReactiveNode;
  /** Brings the computed up to date, subscribing the active reader. */
  readonly derived: () => unknown;
  queued: boolean;
  /** Set while detached and still valid as long as `seen` matches. */
  sources?: ReactiveNode[];
  seen?: unknown[];
};

type TrackedNode = ReactiveNode & { ɵrecord?: ɵReleasableComputed };

let queue: ɵReleasableComputed[] = [];

const { link, unlink } = createReactiveSystem({
  update: () => false,
  notify: () => undefined,
  unwatched: detach,
});

/** What a source currently holds; `undefined` for an unknown kind of node. */
function held(source: ReactiveNode): { readonly value: unknown } | undefined {
  if ('pendingValue' in source) return { value: source.pendingValue };
  const node: TrackedNode = source;
  return 'value' in node && node.ɵrecord ? { value: node.value } : undefined;
}

function detach(node: TrackedNode): void {
  const record = node.ɵrecord;
  // A signal has no sources to leave.
  if (!record || node.subs || !node.deps) return;
  if (node.flags & (HAS_CHILD_EFFECT | RECURSED_CHECK)) return;
  const sources: ReactiveNode[] = [];
  const seen: unknown[] = [];
  for (
    let current: TrackedNode['deps'] = node.deps;
    current;
    current = current.nextDep
  ) {
    const source = held(current.dep);
    if (!source) return;
    sources.push(current.dep);
    seen.push(source.value);
  }
  // A source already changed: nothing to remember, the next read computes.
  if (!(node.flags & (DIRTY | PENDING))) {
    record.sources = sources;
    record.seen = seen;
  }
  node.flags = MUTABLE | DIRTY;
  while (node.depsTail) unlink(node.depsTail, node);
}

/** Before reading a computed that has `sources`. */
export function ɵreattachComputed(record: ɵReleasableComputed): void {
  const { node, sources, seen } = record;
  if (!node || !sources || !seen) return;
  record.sources = record.seen = undefined;
  for (let index = 0; index < sources.length; index++) {
    const source: TrackedNode | undefined = sources[index];
    if (!source) return;
    const upstream = source.ɵrecord;
    if (upstream) {
      ɵreattachComputed(upstream);
      const reader = setActiveSub();
      try {
        upstream.derived();
      } catch {
        // The throw is settled in the node: the comparison below sees it.
      } finally {
        setActiveSub(reader);
      }
      ɵreleaseIfUnwatched(upstream);
    }
    if (!Object.is(held(source)?.value, seen[index])) return;
  }
  for (const source of sources) link(source, node, 0);
  node.flags = MUTABLE;
}

/** After reading a computed outside any subscriber. */
export function ɵreleaseIfUnwatched(record: ɵReleasableComputed): void {
  if (record.queued || !record.node || record.node.subs) return;
  record.queued = true;
  if (queue.push(record) === 1) queueMicrotask(release);
}

function release(): void {
  const released = queue;
  queue = [];
  for (const record of released) {
    record.queued = false;
    if (record.node) detach(record.node);
  }
}

/** Called by the computation itself, where its node is the active one. */
export function ɵtrackComputedNode(record: ɵReleasableComputed): void {
  const node: TrackedNode | undefined = getActiveSub();
  if (!node) return;
  record.node = node;
  node.ɵrecord = record;
}
