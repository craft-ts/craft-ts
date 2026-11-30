import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');

const RULES = [
  'no-reactive-navigation',
  'prefer-resource-reload',
  'no-delay-relay-primitive',
  'prefer-resource-default-value',
  'prefer-resource-status-flags',
  'no-mirrored-resource-value',
] as const;
type RuleName = (typeof RULES)[number];

async function lint(rule: RuleName, source: string): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), `${rule}-`));
  try {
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
          plugins: { 'craft-ts': plugin },
          rules: { [`craft-ts/${rule}`]: 'error' },
        },
      ],
    });
    return (await eslint.lintFiles(['fixture.ts'])).flatMap((result) =>
      result.messages.map((message) => message.message),
    );
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}

describe('declarative preset', () => {
  it('turns the declarative-pattern rules on, the gesture rule at warn', () => {
    expect(plugin.configs.declarative.rules).toEqual({
      ...Object.fromEntries(RULES.map((rule) => [`craft-ts/${rule}`, 'error'])),
      'craft-ts/actions-only-from-gestures': 'warn',
    });
  });
});

describe('no-reactive-navigation', () => {
  it('reports a navigation from the loader of a process that reacts to state', async () => {
    const messages = await lint(
      'no-reactive-navigation',
      `
      import { afterRecomputation, asyncProcess } from '@craft-ts/core';
      function* body() {
        yield* asyncProcess('leaveWhenSignedIn', {
          method: afterRecomputation(session, (current) => current),
          loader: function* () {
            void router.navigate({ to: 'dashboard' });
            return {};
          },
        });
      }
    `,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("'session' changed");
    expect(messages[0]).toContain('canActivate guard');
  });

  it('reports a navigation from an effect and from an on$ reaction', async () => {
    const messages = await lint(
      'no-reactive-navigation',
      `
      import { craftEffect, on$, state } from '@craft-ts/core';
      function* body() {
        yield* craftEffect('closeRemoved', () => {
          if (deleted()) void router.navigate({ to: '' });
        });
        yield* state('x', 0, () => ({
          leave: on$(expired$, () => navigate({ to: 'login' })),
        }));
      }
    `,
    );
    expect(messages).toHaveLength(2);
  });

  it('allows a navigation answering a gesture', async () => {
    const messages = await lint(
      'no-reactive-navigation',
      `
      import { craftMethod, mutation } from '@craft-ts/core';
      function* body() {
        yield* craftMethod('openSettings', function* () {
          void router.navigate({ to: 'settings' });
        });
        yield* mutation('save', {
          method: (draft: string) => draft,
          loader: function* ({ params }) {
            void router.navigate({ to: 'saved' });
            return params;
          },
        });
      }
    `,
    );
    expect(messages).toEqual([]);
  });
});

describe('prefer-resource-reload', () => {
  it('reports a counter that only re-triggers a query', async () => {
    const messages = await lint(
      'prefer-resource-reload',
      `
      import { query, state } from '@craft-ts/core';
      function* body() {
        const attempt = yield* state('attempt', 0, ({ update }) => ({
          again: () => update((count) => count + 1),
        }));
        yield* query('transfer', {
          params: function* () {
            return yield* attempt();
          },
          loader: function* () {
            return 'done';
          },
        });
      }
    `,
    );
    expect(messages).toEqual([
      "'attempt' is only incremented, and 'transfer' reads it in its params to run again. Drop the counter and publish the resource's reload() from its insertion (it also restarts a load that was cancelled).",
    ]);
  });

  it('allows an id counter that no resource reads, and a counter with other transitions', async () => {
    const messages = await lint(
      'prefer-resource-reload',
      `
      import { query, state } from '@craft-ts/core';
      function* body() {
        const nextId = yield* state('nextId', 1, ({ update }) => ({
          advance: () => update((id) => id + 1),
        }));
        const page = yield* state('page', 1, ({ update, set }) => ({
          next: () => update((current) => current + 1),
          first: () => set(1),
        }));
        yield* query('rows', { params: page, loader: function* ({ params }) { return params; } });
      }
    `,
    );
    expect(messages).toEqual([]);
  });
});

describe('no-delay-relay-primitive', () => {
  it('reports a process that only delays the params of a query', async () => {
    const messages = await lint(
      'no-delay-relay-primitive',
      `
      import { afterRecomputation, asyncProcess, craftSleep, query } from '@craft-ts/core';
      function* body() {
        const debounced = yield* asyncProcess('debounced', {
          method: afterRecomputation(search, (term) => term.trim()),
          loader: function* ({ params }) {
            yield* craftSleep(300);
            return { term: params };
          },
        });
        yield* query('posts', {
          params: function* () {
            return (yield* debounced.value())?.term;
          },
          loader: function* ({ params }) {
            return params;
          },
        });
      }
    `,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("'debounced' only waits and returns its params");
  });

  it('allows a loader that stands in for slow work no primitive consumes', async () => {
    const messages = await lint(
      'no-delay-relay-primitive',
      `
      import { craftSleep, query } from '@craft-ts/core';
      function* body() {
        const transfer = yield* query('transfer', {
          params: upload,
          loader: function* ({ params }) {
            yield* craftSleep(params.size);
            return params.fileName;
          },
        });
      }
    `,
    );
    expect(messages).toEqual([]);
  });
});

describe('prefer-resource-default-value', () => {
  it('reports a computed that only defaults a resource value', async () => {
    const messages = await lint(
      'prefer-resource-default-value',
      `
      import { craftComputed } from '@craft-ts/core';
      const insertion = function* ({ resource }) {
        return {
          visible: yield* craftComputed('visible', function* () {
            return (yield* resource.value()) ?? NO_POSTS;
          }),
        };
      };
    `,
    );
    expect(messages).toEqual([
      "'visible' only returns 'resource.value()' with a fallback. Give the resource `defaultValue: NO_POSTS` and read its `value` directly.",
    ]);
  });

  it('allows a computed that does more than default the value', async () => {
    const messages = await lint(
      'prefer-resource-default-value',
      `
      import { craftComputed } from '@craft-ts/core';
      const insertion = function* ({ resource }) {
        return {
          count: yield* craftComputed('count', function* () {
            return ((yield* resource.value()) ?? []).length;
          }),
          label: yield* craftComputed('label', function* () {
            return (yield* resource.value()) ?? (yield* fallback());
          }),
        };
      };
    `,
    );
    expect(messages).toEqual([]);
  });
});

describe('prefer-resource-status-flags', () => {
  it('reports computeds that re-derive isLoading, hasException and hasValue', async () => {
    const messages = await lint(
      'prefer-resource-status-flags',
      `
      import { craftComputed } from '@craft-ts/core';
      const insertion = function* ({ resource }) {
        return {
          isUploading: yield* craftComputed('isUploading', function* () {
            const status = yield* resource.status();
            return status === 'loading';
          }),
          failed: yield* craftComputed('failed', function* () {
            return (yield* resource.status()) === 'exception';
          }),
          loaded: yield* craftComputed('loaded', function* () {
            return (yield* resource.value()) !== undefined;
          }),
        };
      };
    `,
    );
    expect(messages).toHaveLength(3);
    expect(messages[0]).toContain("'resource.isLoading'");
    expect(messages[0]).toContain('reloads');
    expect(messages[1]).toContain("'resource.hasException'");
    expect(messages[2]).toContain("'resource.hasValue'");
  });

  it('allows a status the resource has no flag for', async () => {
    const messages = await lint(
      'prefer-resource-status-flags',
      `
      import { craftComputed } from '@craft-ts/core';
      const insertion = function* ({ resource }) {
        return {
          isCancelled: yield* craftComputed('isCancelled', function* () {
            return (yield* resource.status()) === 'idle';
          }),
        };
      };
    `,
    );
    expect(messages).toEqual([]);
  });
});

describe('no-mirrored-resource-value', () => {
  it('reports a state that copies a mutation value', async () => {
    const messages = await lint(
      'no-mirrored-resource-value',
      `
      import { afterRecomputation, mutation, state } from '@craft-ts/core';
      function* body() {
        const signIn = yield* mutation('signIn', {
          method: (credentials: Credentials) => credentials,
          loader: function* ({ params }) {
            return authenticate(params);
          },
        });
        yield* state('session', noSession(), ({ set, update }) => ({
          signOut: () => set(noSession()),
          startOnSignIn: afterRecomputation(signIn.value, (result) =>
            update((current) => (result?.ok ? result.session : current)),
          ),
        }));
      }
    `,
    );
    expect(messages).toEqual([
      "'session' copies 'signIn.value' each time it changes: two sources of truth for one value. Read 'signIn.value' where it is needed, and publish the resource's own set() from its insertion to clear or correct it.",
    ]);
  });

  it('allows a state that accumulates from a non-resource value or ignores the value', async () => {
    const messages = await lint(
      'no-mirrored-resource-value',
      `
      import { afterRecomputation, query, state } from '@craft-ts/core';
      function* body() {
        const people = yield* query('people', { params: searchParams, loader: function* () { return []; } });
        yield* state('history', [], ({ update }) => ({
          remember: afterRecomputation(searchParams, ({ searchText }) =>
            update((current) => [searchText, ...current]),
          ),
        }));
        yield* state('loads', 0, ({ update }) => ({
          count: afterRecomputation(people.value, () => update((n) => n + 1)),
        }));
      }
    `,
    );
    expect(messages).toEqual([]);
  });
});
