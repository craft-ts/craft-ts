import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-imperative-storage-in-craft-method.cjs');
const tempDirectories: string[] = [];
const storageMessage =
  'Direct storage access is forbidden inside a craftMethod. Use insertQueryCache(craftUnique({ storeName, key }), ...) to persist reactive state, or inject a storage adapter in a craftService for explicit storage operations.';
const locationMessage = (method: string) =>
  `Imperative BrowserLocation.${method}(...) is forbidden inside a craftMethod. Use CraftRouter for app navigation, a route guard for access conditions, or inject a location adapter in a craftService for an intentional browser operation.`;

describe('no-imperative-storage-in-craft-method', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('reports storage access and imperative location changes', async () => {
    const messages = await lintFixture(`
      import {
        BrowserLocation,
        LocalStorage,
        LocalStorageService,
        craftMethod,
      } from '@craft-ts/core';

      const signOut = craftMethod('signOut', function* () {
        const storage = yield* LocalStorageService();
        yield* LocalStorage.getItem('session');
        storage.removeItem('session');
        yield* BrowserLocation.reload();
      });
    `);

    expect(messages).toEqual([
      storageMessage,
      storageMessage,
      locationMessage('reload'),
    ]);
  });

  it('reports direct browser globals in the craftMethod context', async () => {
    const messages = await lintFixture(`
      import { craftMethod } from '@craft-ts/core';

      const signOut = craftMethod('signOut', function* () {
        localStorage.removeItem('session');
        location.reload();
      });
    `);

    expect(messages).toEqual([storageMessage, locationMessage('reload')]);
  });

  it('reports calls through local aliases of the storage and location boundaries', async () => {
    const messages = await lintFixture(`
      import { BrowserLocation, LocalStorage as Storage, craftMethod } from '@craft-ts/core';
      const persistent = Storage;
      const store = persistent;
      let go = BrowserLocation;
      craftMethod('clear', function* () {
        yield* store['removeItem']('session');
        yield* go.replace('/login');
      });
    `);

    expect(messages).toEqual([storageMessage, locationMessage('replace')]);
  });

  it('checks named callback declarations and constant aliases only once', async () => {
    const messages = await lintFixture(`
      import { LocalStorage, craftMethod } from '@craft-ts/core';
      function* clear() {
        yield* LocalStorage.removeItem('session');
      }
      const reset = clear;
      const reload = () => location.reload();
      craftMethod('clear', clear);
      craftMethod('reset', {}, reset);
      craftMethod('reload', reload);
    `);

    expect(messages).toEqual([storageMessage, locationMessage('reload')]);
  });

  it('reports Craft namespace calls and respects shadowed namespace bindings', async () => {
    const messages = await lintFixture(`
      import * as craft from '@craft-ts/core';
      import * as other from '@other/core';
      craft.craftMethod('clear', function* () {
        yield* craft.LocalStorage.clear();
        yield* craft['SessionStorage'].removeItem('session');
      });
      craft['craftMethod']('reload', () => location.reload());
      other.craftMethod('external', () => localStorage.clear());
      function unrelated(craft: typeof other) {
        craft.craftMethod('shadowed', () => localStorage.clear());
      }
    `);

    expect(messages).toEqual([
      storageMessage,
      storageMessage,
      locationMessage('reload'),
    ]);
  });

  it('does not treat a local homonymous method or shadowed bindings as Craft', async () => {
    const messages = await lintFixture(`
      import { LocalStorage, craftMethod as method } from '@craft-ts/core';
      function craftMethod(_name: string, callback: () => void) {
        return callback;
      }
      craftMethod('unrelated', () => LocalStorage.clear());
      function shadowed(method: typeof craftMethod) {
        method('unrelated', () => localStorage.clear());
      }
      method('valid', (LocalStorage: { clear(): void }) => {
        const store = LocalStorage;
        store.clear();
      });
    `);

    expect(messages).toEqual([]);
  });

  it('does not confuse local objects or unrelated imports with browser adapters', async () => {
    const messages = await lintFixture(`
      import { craftMethod } from '@craft-ts/core';
      import { LocalStorage as UnrelatedStorage, LocalStorageService } from '@other/core';

      const signOut = craftMethod('signOut', function* () {
        const storage = { removeItem() {} };
        const LocalStorage = { setItem() {} };
        const BrowserLocation = { reload() {} };
        storage.removeItem('session');
        LocalStorage.setItem('session', 'expired');
        BrowserLocation.reload();
        UnrelatedStorage.clear();
        const adapter = yield* LocalStorageService();
        adapter.clear();
      });
    `);

    expect(messages).toEqual([]);
  });

  it('does not assume the initial value of a reassigned binding', async () => {
    const messages = await lintFixture(`
      import { LocalStorage, craftMethod } from '@craft-ts/core';
      let store = LocalStorage;
      store = { clear() {} };
      craftMethod('clear', () => store.clear());
      function run() {
        let clear = () => localStorage.clear();
        clear = () => store.clear();
        return craftMethod('alsoClear', clear);
      }
    `);

    expect(messages).toEqual([]);
  });

  it('allows storage adapters inside craftService', async () => {
    const messages = await lintFixture(`
      import {
        BrowserLocationService,
        LocalStorageService,
        craftMethod,
        craftService,
      } from '@craft-ts/core';

      const Service = craftService(
        { name: 'Service', providedIn: 'global' },
        function* () {
          const storage = yield* LocalStorageService();
          const location = yield* BrowserLocationService();
          const signOut = craftMethod('signOut', function* () {
            storage.removeItem('session');
            location.reload();
          });
          return { signOut };
        },
      );
    `);

    expect(messages).toEqual([]);
  });

  it('allows aliased adapters with a named callback in a real Craft service', async () => {
    const messages = await lintFixture(`
      import * as craft from '@craft-ts/core';
      const Service = craft.craftService(
        { name: 'Service', providedIn: 'global' },
        function* () {
          const storage = yield* craft.SessionStorageService();
          const store = storage;
          const location = yield* craft.BrowserLocationService();
          const navigation = location;
          const clear = () => store.removeItem('session');
          function reload() {
            navigation.reload();
          }
          yield* craft.craftMethod('clear', clear);
          yield* craft.craftMethod('reload', reload);
        },
      );
    `);

    expect(messages).toEqual([]);
  });

  it('does not let a shadowed craftService authorize an adapter', async () => {
    const messages = await lintFixture(`
      import { LocalStorageService, craftMethod } from '@craft-ts/core';
      function craftService(_name: string, callback: () => unknown) {
        return callback;
      }
      craftService('unrelated', function* () {
        const storage = yield* LocalStorageService();
        const store = storage;
        yield* craftMethod('clear', () => store.removeItem('session'));
      });
    `);

    expect(messages).toEqual([storageMessage]);
  });

  it('still reports direct storage and location calls inside craftService', async () => {
    const messages = await lintFixture(`
      import {
        BrowserLocation,
        LocalStorage,
        craftMethod,
        craftService,
      } from '@craft-ts/core';

      const Service = craftService(
        { name: 'Service', providedIn: 'global' },
        function* () {
          const signOut = craftMethod('signOut', function* () {
            const store = LocalStorage;
            store.setItem('session', 'expired');
            BrowserLocation.reload();
          });
          return { signOut };
        },
      );
    `);

    expect(messages).toEqual([storageMessage, locationMessage('reload')]);
  });
});

async function lintFixture(source: string): Promise<string[]> {
  const directory = await mkdtemp(
    join(tmpdir(), 'no-imperative-storage-in-craft-method-rule-'),
  );
  tempDirectories.push(directory);
  await writeFile(join(directory, 'fixture.ts'), source);

  const eslint = new ESLint({
    cwd: directory,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        },
        plugins: { local: { rules: { rule: rule as never } } },
        rules: { 'local/rule': 'error' },
      },
    ],
  });

  const results = await eslint.lintFiles(['fixture.ts']);
  return results.flatMap((result) =>
    result.messages.map((message) => message.message),
  );
}
