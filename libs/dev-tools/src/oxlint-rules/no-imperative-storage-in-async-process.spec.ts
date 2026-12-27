import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const RULE = 'craft-ts/no-imperative-storage-in-async-process';

function lint(code: string) {
  const linter = new RuleLinter({
    plugins: { 'craft-ts': plugin },
    rules: { [RULE]: 'warn' },
  });
  return linter.lintText(code, 'page.ts')[0].messages.length;
}

describe('no-imperative-storage-in-async-process', () => {
  it('is a warning of the recommended preset', () => {
    expect(plugin.configs.recommended.rules[RULE]).toBe('warn');
  });

  it('reports a loader that writes storage', () => {
    expect(
      lint(`
        import { asyncProcess, LocalStorage } from '@craft-ts/core';
        const save = async ({ params }) => localStorage.setItem('panel', params);
        asyncProcess('a', { params: open, loader: save });
        asyncProcess('b', {
          params: open,
          loader: function* () { yield* LocalStorage.removeItem('panel'); },
        });
      `),
    ).toBe(2);
  });

  it('accepts a read, another primitive and an adapter injected in a service', () => {
    expect(
      lint(`
        import { asyncProcess, craftService, query, LocalStorageService } from '@craft-ts/core';
        asyncProcess('a', { params: open, loader: () => localStorage.getItem('panel') });
        query('b', { params: open, loader: () => localStorage.setItem('k', 'v') });
        craftService({ name: 'Panel', providedIn: 'global' }, function* () {
          const store = yield* LocalStorageService();
          yield* asyncProcess('c', {
            params: open,
            loader: () => store.setItem('k', 'v'),
          });
        });
      `),
    ).toBe(0);
  });
});
