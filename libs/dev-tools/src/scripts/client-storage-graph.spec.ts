import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { architectureReport } from './architecture-graph';
import { clientStorageWriteOwnershipFindings } from './architecture-client-storage';
import { analyzeDependencyGraph } from './dependency-graph';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});
async function analyse(files: Record<string, string>) {
  const rootDir = await mkdtemp(join(tmpdir(), 'craft-storage-ownership-'));
  roots.push(rootDir);
  await Promise.all(
    Object.entries({
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          lib: ['ES2022', 'DOM'],
        },
        include: ['./*.ts'],
      }),
      ...files,
    }).map(([name, text]) => writeFile(join(rootDir, name), text)),
  );
  return analyzeDependencyGraph({ rootDir });
}

const rule = 'client-storage-write-ownership';
const chat = {
  'history.ts': `
    export const HISTORY = 'history';
    function parse(raw: string | null) {
      const json = JSON.parse(raw ?? '[]');
      return Array.isArray(json) ? json.filter((entry) => typeof entry === 'string') : [];
    }
    export async function load(key: string) {
      const raw = window.localStorage.getItem(key);
      await Promise.resolve();
      return parse(raw);
    }
    export function save(key: string, value: string[]) {
      localStorage.setItem(key, JSON.stringify(value));
    }
  `,
  'send.ts': `
    import { HISTORY, load as readHistory, save } from './history';
    function appendMessage(history: readonly string[], text: string) { return [...history, text]; }
    export async function sendMessage(text: string) {
      const history = await readHistory(HISTORY);
      save(HISTORY, appendMessage(history, text));
    }
  `,
  'remove.ts': `
    import { HISTORY, load, save as writeHistory } from './history';
    export async function deleteMessage(text: string) {
      const history = await load(HISTORY);
      const next = history.filter((entry: string) => entry !== text);
      await Promise.resolve();
      writeHistory(HISTORY, next);
    }
  `,
};

describe(rule, () => {
  it('finds independent chat operations even with the same shared read and write helpers', async () => {
    const graph = await analyse(chat);
    const [finding, ...remaining] = clientStorageWriteOwnershipFindings(graph);
    expect(remaining).toEqual([]);
    expect(finding?.message).toContain('localStorage key "history"');
    expect(finding?.message).toContain('sendMessage (send.ts:');
    expect(finding?.message).toContain('deleteMessage (remove.ts:');
    expect(finding?.message).toContain('Give the entry one write owner');
    const report = architectureReport(graph);
    expect(report.warnings).toContainEqual({
      rule,
      messages: [finding?.message],
    });
    expect(report.violations.some((entry) => entry.rule === rule)).toBe(false);
    expect(
      architectureReport(graph, { severity: { [rule]: 'off' } }).warnings.some(
        (entry) => entry.rule === rule,
      ),
    ).toBe(false);
    expect(
      architectureReport(graph, {
        severity: { [rule]: 'error' },
      }).violations.some((entry) => entry.rule === rule),
    ).toBe(true);
    expect(
      architectureReport(graph, {
        waivers: [
          {
            rule,
            target: 'client-storage-entry:["localStorage","history"]',
            reason: 'A separate cross-tab lock owns these operations.',
          },
        ],
      }).waived,
    ).toHaveLength(1);
  });

  it('accepts a single owner even if multiple actions call it and other code reads the entry', async () => {
    const graph = await analyse({
      'history.ts': `
      function updateHistory(delta: number) {
        const count = Number(sessionStorage.getItem('counter'));
        sessionStorage.setItem('counter', String(count + delta));
      }
      export const up = () => updateHistory(1);
      export const down = () => updateHistory(-1);
      export const read = () => sessionStorage.getItem('counter');
      export function unrelated() {
        const previous = sessionStorage.getItem('counter');
        console.log(previous);
        sessionStorage.setItem('counter', '0');
      }
    `,
    });
    expect(
      graph.nodes
        .filter((node) => node.kind === 'client-storage-writer')
        .map((node) => node.label),
    ).toEqual(['updateHistory']);
    expect(clientStorageWriteOwnershipFindings(graph)).toEqual([]);
  });

  it('reports the same session key but keeps other keys and local storage separate', async () => {
    const graph = await analyse({
      'stores.ts': `
      export const a = () => sessionStorage.setItem('shared', String(Number(sessionStorage.getItem('shared')) + 1));
      export const b = () => globalThis.sessionStorage.setItem('shared', String(Number(window.sessionStorage.getItem('shared')) - 1));
      export const c = () => localStorage.setItem('shared', String(Number(localStorage.getItem('shared')) + 1));
      export const d = () => sessionStorage.setItem('different', String(Number(sessionStorage.getItem('different')) + 1));
    `,
    });
    const messages = clientStorageWriteOwnershipFindings(graph).map(
      ({ message }) => message,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('sessionStorage key "shared"');
    expect(messages[0]).not.toContain('c (');
    expect(messages[0]).not.toContain('d (');
  });

  it('recognizes imported Craft aliases and cookies, not shadowed adapters or unknown keys', async () => {
    const graph = await analyse({
      'stores.ts': `
      import { Cookies as CookiesClient, LocalStorage } from '@craft-ts/core';
      export function* first() {
        const list = yield* CookiesClient.get('preferences');
        yield* CookiesClient.set('preferences', String(Number(list) + 1));
      }
      export function* second() {
        const list = yield* CookiesClient.get('preferences');
        yield* CookiesClient.set('preferences', String(Number(list) - 1));
      }
      export function* differentPath() {
        const list = yield* CookiesClient.get('preferences');
        yield* CookiesClient.set('preferences', String(list), { path: '/other' });
      }
      export function unknown(key: string) { localStorage.setItem(key, localStorage.getItem(key) ?? ''); }
      export function shadow(localStorage: Storage) { localStorage.setItem('preferences', localStorage.getItem('preferences') ?? ''); }
      export function* nativeAlias() {
        const value = yield* LocalStorage.getItem('prefs');
        yield* LocalStorage.setItem('prefs', String(value));
      }
      export function native() { window.localStorage.setItem('prefs', String(localStorage.getItem('prefs'))); }
    `,
    });
    const messages = clientStorageWriteOwnershipFindings(graph).map(
      ({ message }) => message,
    );
    expect(messages).toHaveLength(2);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('cookies key "preferences"'),
        expect.stringContaining('localStorage key "prefs"'),
      ]),
    );
    expect(messages.join('\n')).not.toMatch(
      /differentPath \(|unknown \(|shadow \(/,
    );
  });

  it('preserves the Craft boundary when TypeScript resolves the import to source', async () => {
    const graph = await analyse({
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          paths: { '@craft-ts/core': ['./core-source.ts'] },
        },
        include: ['./*.ts'],
      }),
      'core-source.ts': `
        function makeAdapter() {
          return { *getItem(key: string) { return ''; }, *setItem(key: string, value: string) {} };
        }
        export const LocalStorage = makeAdapter();
      `,
      'chat.ts': `
        import { LocalStorage as Storage } from '@craft-ts/core';
        const history = Storage;
        export function* first() {
          const count = yield* history.getItem('counter');
          yield* history.setItem('counter', String(Number(count) + 1));
        }
        export function* second() {
          const count = yield* Storage.getItem('counter');
          yield* Storage.setItem('counter', String(Number(count) - 1));
        }
      `,
    });
    const findings = clientStorageWriteOwnershipFindings(graph);
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain('localStorage key "counter"');
  });

  it('distinguishes CacheStorage namespaces and IndexedDB object stores and excludes explicit transactions', async () => {
    const graph = await analyse({
      'stores.ts': `
      import { openDB as open } from 'idb';
      async function firstCache() {
        const cache = await caches.open('pages');
        const response = await cache.match('/items');
        if (response) await cache.put('/items', response.clone());
      }
      async function secondCache() {
        const cache = await window.caches.open('pages');
        const response = await cache.match('/items');
        if (response) await cache.put('/items', response.clone());
      }
      async function anotherCache() {
        const cache = await caches.open('preview');
        const response = await cache.match('/items');
        if (response) await cache.put('/items', response.clone());
      }
      async function firstDb() {
        const db = await open('shopping');
        const cart = await db.get('carts', 'current');
        await db.put('carts', [...cart, 'apple'], 'current');
      }
      async function secondDb() {
        const db = await open('shopping', 2);
        const cart = await db.get('carts', 'current');
        await db.put('carts', cart.filter((value: string) => value !== 'apple'), 'current');
      }
      async function transaction() {
        const db = await open('shopping');
        const tx = db.transaction('carts', 'readwrite');
        const cart = await tx.store.get('current');
        await tx.store.put([...cart, 'orange'], 'current');
      }
    `,
    });
    const messages = clientStorageWriteOwnershipFindings(graph).map(
      ({ message }) => message,
    );
    expect(messages).toHaveLength(2);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('CacheStorage ("pages") key "/items"'),
        expect.stringContaining(
          'IndexedDB ("shopping" / "carts") key "current"',
        ),
      ]),
    );
    expect(messages.join('\n')).not.toMatch(/anotherCache \(|transaction \(/);
  });
});
