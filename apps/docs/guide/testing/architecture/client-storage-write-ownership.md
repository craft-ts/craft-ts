# Client storage write ownership

`client-storage-write-ownership` is a warning in the standard architecture report. It names a client-storage entry and the independent operations that read it, derive a value from that read, and write the result back to the same entry. If the operations overlap, an older snapshot can overwrite the newer one. The warning identifies a risk; it is not a proof of runtime concurrency.

## Reported: two operations on the same entry

```ts
const HISTORY = 'history';

async function loadHistory(): Promise<string[]> {
  const stored = sessionStorage.getItem(HISTORY);
  await waitForSimulatedLatency();
  return JSON.parse(stored ?? '[]');
}

function saveHistory(messages: string[]) {
  sessionStorage.setItem(HISTORY, JSON.stringify(messages));
}

export async function sendMessage(text: string) {
  const history = await loadHistory();
  saveHistory([...history, text]);
}

export async function deleteMessage(text: string) {
  const history = await loadHistory();
  saveHistory(history.filter((message) => message !== text));
}
```

The report names `sessionStorage` key `"history"`, `sendMessage`, and `deleteMessage`, with source locations. Both operations even use the same `saveHistory` helper: sharing a setter does not protect the read–modify–write sequence.

The same pattern can happen outside Web Storage:

```ts
import { openDB } from 'idb';

export async function addItem(item: string) {
  const db = await openDB('shopping');
  const cart = await db.get('carts', 'current');
  await db.put('carts', [...(cart ?? []), item], 'current');
}

export async function removeItem(item: string) {
  const db = await openDB('shopping');
  const cart = await db.get('carts', 'current');
  await db.put('carts', (cart ?? []).filter((entry: string) => entry !== item), 'current');
}
```

The `idb` convenience calls above each open their own transaction: they don't make the pair atomic. This reports `IndexedDB ("shopping" / "carts") key "current"`.

## Preferred: one owner applies changes to the current value

If the app owns the data, hydrate a single [persisted state](/guide/state/persistence) and make its insertion own the writes. The view and callers send intentions, not a replacement prepared from their own copy:

```ts
const history = yield* state(
  'history',
  [] as readonly string[],
  insertStatePipe(
    insertStoragePersister(craftUnique({ storeName: 'chat', key: 'history' }), {
      cacheTime: 0,
    }),
    function* ({ update }) {
      yield* craftMethod('sendMessage', (text: string) =>
        update((messages) => [...messages, text]),
      );
      yield* craftMethod('deleteMessage', (text: string) =>
        update((messages) => messages.filter((message) => message !== text)),
      );
    },
  ),
);
```

If a failed save must leave the visible state unchanged, save successfully **before** publishing the new value. When a storage service owns the data, put the entire read–modify–write operation in one serialized operation; for IndexedDB use one `readwrite` transaction on the relevant store. A persisted state alone does not coordinate writes across tabs.

## In an architecture test

The rule runs with the standard report. To list its findings on their own, read
them from the graph:

<<< @/tests/snippets/guide/testing/architecture/client-storage-write-ownership.spec.ts#example

## What the graph can see

- Native `localStorage` and `sessionStorage` and their Craft boundaries; Craft `Cookies` with default options; CacheStorage opened with a static cache name; `idb.openDB` with explicit string keys and statically named database and object store. Storage backend and namespace are part of the identity.
- Literal strings, `const` aliases, and direct calls to project helpers (including imports and statically forwarded parameters). The graph follows the read into the write payload; counting `setItem` calls would miss the first example. Multiple readers, distinct entries, and wrappers around one write owner don't trigger the rule.
- Dynamic keys, opaque adapters whose backend cannot be resolved, native IndexedDB request chains, explicit transactions, and arbitrary callback scheduling are not analyzed. A clean report does not prove that the storage has no races.

There is no autofix. The needed storage owner and failure semantics are application decisions. Configure the severity through [`architectureReport`](/guide/testing/architecture#client-storage-write-ownership-review-overlapping-writes); a targeted waiver uses the entry identity, for example `client-storage-entry:["sessionStorage","history"]`, with a reason. This complements [`assertCraftUnique`](./unique-identities), which checks declared persistence identities rather than read–modify–write paths.
