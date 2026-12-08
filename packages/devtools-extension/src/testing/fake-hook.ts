import type {
  CraftDevToolsHook,
  CraftDevToolsPrimitive,
} from '@craft-ts/core/devtools';
import { HOOK_KEY } from '../shared/protocol';

/** A `__CRAFT_DEVTOOLS__` whose primitives the test sets by hand. */
export function createFakeHook(
  initial: readonly CraftDevToolsPrimitive[] = [],
) {
  let primitives = initial;
  const listeners = new Set<(id: string) => void>();
  const hook: CraftDevToolsHook = {
    version: 1,
    inspect: () => ({ primitives }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    hook,
    listeners,
    /** Replaces the primitives and notifies, as a settled value would. */
    set(next: readonly CraftDevToolsPrimitive[], notify = true) {
      primitives = next;
      if (notify) for (const listener of listeners) listener(next[0]?.id ?? '');
    },
    installOn(own: object) {
      (own as Record<string, unknown>)[HOOK_KEY] = hook;
    },
  };
}

export const cartPrimitives = (
  count: number,
  status = 'resolved',
): CraftDevToolsPrimitive[] => [
  {
    id: 'service:Cart#1 / state:count#1',
    kind: 'state',
    name: 'count',
    hostTags: ['service:Cart#1'],
    value: count,
  },
  {
    id: 'service:Cart#1 / state:count / computed:isOdd',
    kind: 'computed',
    name: 'isOdd',
    hostTags: ['service:Cart#1', 'state:count'],
    value: count % 2 === 1,
  },
  {
    id: 'service:Cart#1 / state:count / method:add',
    kind: 'method',
    name: 'add',
    hostTags: ['service:Cart#1', 'state:count'],
  },
  {
    id: 'component:Checkout#2 / query:products#1',
    kind: 'query',
    name: 'products',
    hostTags: ['component:Checkout#2'],
    value: [{ id: 'p1', price: 3 }],
    status,
  },
  {
    id: 'component:Checkout#2 / mutation:pay#1',
    kind: 'mutation',
    name: 'pay',
    hostTags: ['component:Checkout#2'],
    value: undefined,
    status: 'idle',
    // The application's own object, not cloneable as is.
    error: undefined,
  },
];
