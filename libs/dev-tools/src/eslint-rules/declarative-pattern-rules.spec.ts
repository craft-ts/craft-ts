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
  it('keeps declarative suggestions opt-in for both base presets', () => {
    expect(plugin.configs.declarative.rules).toEqual({
      ...Object.fromEntries(RULES.map((rule) => [`craft-ts/${rule}`, 'warn'])),
      'craft-ts/actions-only-from-gestures': 'warn',
      'craft-ts/no-sequential-primitive-actions': 'warn',
      'craft-ts/no-untracked-input-read': 'warn',
      'craft-ts/prefer-settled-resource-read': 'warn',
    });
    for (const name of Object.keys(plugin.configs.declarative.rules)) {
      expect(plugin.configs.recommended.rules).not.toHaveProperty(name);
    }
  });
});

describe('prefer-insert-state-react-on-mutation preset', () => {
  it('is part of recommended, as an error', () => {
    for (const preset of ['recommended']) {
      expect(plugin.configs[preset].rules).toHaveProperty(
        'craft-ts/prefer-insert-state-react-on-mutation',
        'error',
      );
    }
    expect(plugin.configs.declarative.rules).not.toHaveProperty(
      'craft-ts/prefer-insert-state-react-on-mutation',
    );
  });
});

describe('no-reactive-navigation', () => {
  it('reports a navigation from the loader of a process that reacts to state', async () => {
    const messages = await lint(
      'no-reactive-navigation',
      `
      import { asyncProcess } from '@craft-ts/core';
      import { toChanges } from '@craft-ts/stream';
      function* body() {
        yield* asyncProcess('leaveWhenSignedIn', {
          method: toChanges(session),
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
        yield* state('x', 0, function* () {
          yield* on$(expired$, () => navigate({ to: 'login' }));
        });
      }
    `,
    );
    expect(messages).toHaveLength(2);
  });

  it('names the reactive value a stream bridge watches, not the bridge', async () => {
    const messages = await lint(
      'no-reactive-navigation',
      `
      import { on$, state } from '@craft-ts/core';
      import { toChanges } from '@craft-ts/stream';
      function* body() {
        yield* state('x', 0, function* () {
          yield* on$(toChanges(session), () => navigate({ to: 'login' }));
        });
      }
    `,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("'session' changed");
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
      import { craftMethod, query, state } from '@craft-ts/core';
      function* body() {
        const attempt = yield* state('attempt', 0, function* ({ update }) {
          yield* craftMethod('again', () => update((count) => count + 1));
        });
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

  it('ignores a counter in another scope and a value read outside the resource', async () => {
    const messages = await lint(
      'prefer-resource-reload',
      `
      import { craftMethod, query, state } from '@craft-ts/core';
      function* visibleCounter() {
        const refresh = yield* state('visibleCount', 0, function* ({ update }) {
          yield* craftMethod('again', () => update((n) => n + 1));
        });
        return refresh;
      }
      function* anotherScope(refresh) {
        yield* query('list', { params: refresh, loader: () => [] });
      }
      function* sharedCounter() {
        const counter = yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('again', function* () {
            yield* update((n) => n + 1);
          });
        });
        yield* query('list', { params: counter, loader: () => [] });
        return yield* counter();
      }
    `,
    );
    expect(messages).toEqual([]);
  });

  it('allows an id counter that no resource reads, and a counter with other transitions', async () => {
    const messages = await lint(
      'prefer-resource-reload',
      `
      import { craftMethod, query, state } from '@craft-ts/core';
      function* body() {
        const nextId = yield* state('nextId', 1, function* ({ update }) {
          yield* craftMethod('advance', () => update((id) => id + 1));
        });
        const page = yield* state('page', 1, function* ({ update, set }) {
          yield* craftMethod('next', () => update((current) => current + 1));
          yield* craftMethod('first', () => set(1));
        });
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
      import { asyncProcess, craftSleep, query } from '@craft-ts/core';
      import { toStream } from '@craft-ts/stream';
      function* body() {
        const debounced = yield* asyncProcess('debounced', {
          method: toStream(search),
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
    expect(messages[0]).toContain(
      "'debounced' only waits and returns its params",
    );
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
      "'visible' only returns 'resource.value()' with a fallback. Consider `defaultValue: NO_POSTS` if the fallback should apply to the whole resource.",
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
          zeroLabel: yield* craftComputed('zeroLabel', function* () {
            return (yield* resource.value()) || 'unset';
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
  const MIRROR_IMPORTS = `import { insertReactOnQuery, insertStateReactOnMutation, mutation, query, state } from '@craft-ts/core';`;
  const MUTATION = `const add = yield* mutation('add', { method: (id) => id, loader: async ({ params }) => ({ stock: params }) });`;

  it('reports an insertStateReactOnMutation that copies the mutation value as it is', async () => {
    const messages = await lint(
      'no-mirrored-resource-value',
      `
      ${MIRROR_IMPORTS}
      function* body() {
        ${MUTATION}
        yield* state('stock', { stock: 0 }, insertStateReactOnMutation(add, {
          update: ({ mutationValue }) => mutationValue,
        }));
        yield* state('whole', { stock: 0 }, insertStateReactOnMutation(add, {
          update: (reaction) => reaction.mutationValue,
        }));
        yield* state('renamed', { stock: 0 }, insertStateReactOnMutation(add, {
          update: ({ mutationValue: result }) => { return result; },
        }));
      }
    `,
    );
    expect(messages).toHaveLength(3);
    expect(messages[0]).toContain("'stock' copies the value of 'add'");
    expect(messages[0]).toContain('Derive it');
    expect(messages[0]).toContain('insertReactOnMutation');
  });

  it('reports an insertReactOnQuery that copies the query value into a state', async () => {
    const messages = await lint(
      'no-mirrored-resource-value',
      `
      ${MIRROR_IMPORTS}
      function* body() {
        const people = yield* query('people', { params: search, loader: function* () { return []; } });
        yield* state('copy', [], insertReactOnQuery(people, {
          update: ({ queryValue, insertions }) => insertions.copy.set(queryValue),
        }));
        yield* state('viaUpdate', [], insertReactOnQuery(people, {
          update: ({ queryValue, insertions }) => insertions.viaUpdate.update(() => queryValue),
        }));
      }
    `,
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("'copy' copies the value of 'people'");
    expect(messages[0]).toContain('Derive it');
  });

  it('keeps local data, transformed copies and non-state reactions valid', async () => {
    const messages = await lint(
      'no-mirrored-resource-value',
      `
      ${MIRROR_IMPORTS}
      function* body() {
        ${MUTATION}
        const people = yield* query('people', { params: search, loader: function* () { return []; } });
        yield* state('history', [], insertStateReactOnMutation(add, {
          update: ({ mutationValue, stateValue }) => [...stateValue, mutationValue],
        }));
        yield* state('local', 0, insertStateReactOnMutation(add, {
          update: ({ stateValue }) => stateValue + 1,
        }));
        yield* state('stay', 0, insertStateReactOnMutation(add, {
          update: ({ stateValue }) => stateValue,
        }));
        yield* state('transformed', [], insertStateReactOnMutation(add, {
          update: ({ mutationValue }) => mutationValue.items.map((item) => item.id),
        }));
        yield* state('picked', 0, insertStateReactOnMutation(add, {
          update: ({ mutationValue }) => mutationValue.stock,
        }));
        yield* state('derived', 0, insertStateReactOnMutation(add, {
          update: ({ mutationValue }) => mutationValue.stock + 1,
        }));
        yield* state('names', [], insertReactOnQuery(people, {
          update: ({ queryValue, insertions }) => insertions.names.set(queryValue.map((p) => p.name)),
        }));
        yield* state('form', undefined, insertReactOnQuery(people, {
          update: ({ queryValue, insertions }) => insertions.form.reset(queryValue),
        }));
        yield* state('local-write', 0, insertReactOnQuery(people, {
          update: ({ insertions }) => insertions.local.set(0),
        }));
      }
    `,
    );
    expect(messages).toEqual([]);
  });

  it('reports a state that directly copies a query value, from either bridge', async () => {
    for (const bridge of ['toChanges', 'toStream']) {
      const messages = await lint(
        'no-mirrored-resource-value',
        `
      import { on$, query, state } from '@craft-ts/core';
      import { ${bridge} } from '@craft-ts/stream';
      function* body() {
        const people = yield* query('people', {
          params: search,
          loader: function* ({ params }) { return findPeople(params); },
        });
        yield* state('copy', [], function* ({ set: replace }) {
          yield* on$(${bridge}(people.value), (people) => replace(people));
        });
      }
    `,
      );
      expect(messages[0]).toContain("'copy' copies 'people.value'");
    }
  });

  it('allows a state that accumulates from a non-resource value or ignores the value', async () => {
    const messages = await lint(
      'no-mirrored-resource-value',
      `
      import { mutation, on$, query, state } from '@craft-ts/core';
      import { toChanges, toStream } from '@craft-ts/stream';
      function* body() {
        const people = yield* query('people', { params: searchParams, loader: function* () { return []; } });
        yield* state('history', [], function* ({ update }) {
          yield* on$(toStream(searchParams), ({ searchText }) =>
            update((current) => [searchText, ...current]),
          );
        });
        const save = yield* mutation('save', { method: (count) => count, loader: async ({ params }) => params });
        yield* state('total', 0, function* ({ update }) {
          yield* on$(toChanges(save.value), (amount) => update((total) => total + amount));
        });
        yield* state('names', [], function* ({ set }) {
          yield* on$(toChanges(people.value), (result) => set(result.map((person) => person.name)));
        });
        yield* state('loads', 0, function* ({ update }) {
          yield* on$(toChanges(people.value), () => update((n) => n + 1));
        });
      }
    `,
    );
    expect(messages).toEqual([]);
  });
});
