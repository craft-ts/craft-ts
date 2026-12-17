import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');

async function lint(rule: string, source: string) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tsParser as unknown as Linter.Parser },
        plugins: { 'craft-ts': plugin },
        rules: { [`craft-ts/${rule}`]: 'warn' },
      },
    ],
  });
  return (await eslint.lintText(source, { filePath: 'fixture.ts' }))[0]
    .messages;
}

const header = `import { craftService, craftMethod, craftExpose, state, query } from '@craft-ts/core';`;

describe('no-sequential-primitive-actions', () => {
  const rule = 'no-sequential-primitive-actions';

  it('flags two yielded actions on primitive handles, whatever their names', async () => {
    const messages = await lint(
      rule,
      `${header}
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const first = yield* state('first', 0, function* ({ update }) { yield* craftMethod('bump', () => update((n) => n + 1)); });
        const second = yield* state('second', 0, function* ({ update }) { yield* craftMethod('bump', () => update((n) => n + 1)); });
        yield* craftMethod('both', function* () {
          yield* first.bump();
          yield* second.bump();
        });
      });`,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('first.bump, second.bump');
  });

  it('counts an insertion callback action next to a handle action', async () => {
    const messages = await lint(
      rule,
      `${header}
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const id = yield* state('id', 0, function* ({ update }) { yield* craftMethod('advance', () => update((n) => n + 1)); });
        yield* state('ids', [0], function* ({ update }) {
          yield* craftMethod('add', function* () {
            yield* id.advance();
            yield* update((ids) => [...ids, 1]);
          });
        });
      });`,
    );
    expect(messages).toHaveLength(1);
  });

  it('advises on a named template handler that mutates then clears another state', async () => {
    const example = `${header}
      import { craftComponent, button } from '@craft-ts/component';
      import { mutation as makeMutation } from '@craft-ts/core';
      const { TodoView } = craftService({ name: 'todoView', providedIn: 'global' }, function* () {
        yield* makeMutation('save', { method: (title: string) => title, loader: saveTitle });
        yield* state('draft', '', function* ({ set }) {
          yield* craftMethod('clear', () => set(''));
        });
      });
      function* submitTitle() {
        const view = yield* TodoView();
        yield* view.save.mutate('todo');
        yield* view.draft.clear();
      }
      craftComponent('Todo', () => button({ click: submitTitle }, 'Save'));`;
    const messages = await lint(rule, example);
    expect(messages).toEqual([
      expect.objectContaining({
        messageId: 'writeAfterMutation',
        message: expect.stringContaining(
          'view.draft.clear immediately after starting view.save.mutate',
        ),
      }),
    ]);
    expect(
      await lint(
        rule,
        example.replace('click: submitTitle', 'click: unrelated'),
      ),
    ).toEqual([]);
    expect(
      await lint(rule, example.replace("() => set('')", '() => debugDraft()')),
    ).toEqual([]);
    expect(
      await lint(
        rule,
        example.replace('view.save.mutate(', 'view.fake.mutate('),
      ),
    ).toEqual([]);
  });

  it('leaves a single action, reads, boundary services and exclusive branches alone', async () => {
    const messages = await lint(
      rule,
      `${header}
      import { Console } from '@craft-ts/core';
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const first = yield* state('first', 0, function* ({ update }) { yield* craftMethod('bump', () => update((n) => n + 1)); });
        const second = yield* state('second', 0, function* ({ update }) { yield* craftMethod('bump', () => update((n) => n + 1)); });
        yield* craftMethod('one', function* () {
          const current = yield* first();
          yield* Console.log(current);
          yield* first.bump();
        });
        yield* craftMethod('either', function* () {
          if ((yield* first()) > 0) {
            yield* first.bump();
          } else {
            yield* second.bump();
          }
        });
      });`,
    );
    expect(messages).toEqual([]);
  });
});

describe('no-untracked-input-read', () => {
  const rule = 'no-untracked-input-read';

  it('flags a service input read once in the factory body', async () => {
    const messages = await lint(
      rule,
      `${header}
      const { A } = craftService({ name: 'a', providedIn: 'toProvide' }, function* (inputs: { $provided: { id: () => Generator<never, string, unknown> } }) {
        const id = yield* inputs.$provided.id();
        yield* craftMethod('readId', function* () { return id; });
      });`,
    );
    expect(messages).toHaveLength(1);
  });

  it('allows capturing the initial value of an editable draft', async () => {
    const messages = await lint(
      rule,
      `${header}
      const { A } = craftService({ name: 'a', providedIn: 'toProvide' }, function* (inputs) {
        const initial = yield* inputs.$provided.label();
        yield* state('draft', { label: initial }, function* ({ set }) {
          yield* craftMethod('edit', set);
        });
      });`,
    );
    expect(messages).toEqual([]);
  });

  it('allows reading the input inside a tracked function and passing the reader', async () => {
    const messages = await lint(
      rule,
      `${header}
      const { A } = craftService({ name: 'a', providedIn: 'toProvide' }, function* (inputs: { $provided: { id: () => Generator<never, string, unknown> } }) {
        yield* query('q', {
          params: inputs.$provided.id,
          loader: function* ({ params }) {
            return (yield* inputs.$provided.id()) + params;
          },
        });
      });`,
    );
    expect(messages).toEqual([]);
  });
});

describe('prefer-insert-state-react-on-mutation', () => {
  const rule = 'prefer-insert-state-react-on-mutation';

  it('flags a state written from the changes of a mutation value, with either bridge', async () => {
    for (const bridge of ['toChanges', 'toStream']) {
      const messages = await lint(
        rule,
        `${header}
      import { mutation, on$ } from '@craft-ts/core';
      import { ${bridge} } from '@craft-ts/stream';
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const signIn = yield* mutation('signIn', { method: (x: number) => x, loader: function* ({ params }) { return params; } });
        yield* state('last', 0, function* ({ set }) {
          yield* on$(${bridge}(signIn.value), (value) => set(value ?? 0));
        });
      });`,
      );
      expect(messages).toHaveLength(1);
      expect(messages[0].message).toContain(
        'insertStateReactOnMutation(signIn',
      );
    }
  });

  it('allows status observers and reactions to grouped mutations', async () => {
    const messages = await lint(
      rule,
      `${header}
      import { mutation, on$ } from '@craft-ts/core';
      import { toChanges } from '@craft-ts/stream';
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const save = yield* mutation('save', { method: (id) => id, loader: async ({ params }) => params });
        const grouped = yield* mutation('grouped', { method: (id) => id, identifier: (id) => id, loader: async ({ params }) => params });
        yield* state('last', 0, function* ({ set }) {
          yield* on$(toChanges(save.status), (status) => set(status === 'loading' ? 1 : 0));
          yield* on$(toChanges(grouped.value), (value) => set(value));
        });
      });`,
    );
    expect(messages).toEqual([]);
  });

  it('leaves a reaction that does not write a state, and non-mutation sources', async () => {
    const messages = await lint(
      rule,
      `${header}
      import { mutation, asyncProcess, on$ } from '@craft-ts/core';
      import { toChanges } from '@craft-ts/stream';
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const signIn = yield* mutation('signIn', { method: (x: number) => x, loader: function* ({ params }) { return params; } });
        const other = yield* state('other', 0);
        yield* state('last', 0, function* ({ set }) {
          yield* on$(toChanges(other), (value) => set(value));
        });
        yield* asyncProcess('go', {
          method: toChanges(signIn.value),
          loader: function* ({ params }) { return params; },
        });
      });`,
    );
    expect(messages).toEqual([]);
  });
});
