import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const plugin = createRequire(import.meta.url)('./index.cjs');
const rule = 'craft-ts/require-settled-template-read';
const lint = (body: string, cwd?: string) =>
  new Linter({ cwd }).verify(
    body,
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tsParser,
        parserOptions: cwd
          ? { project: './tsconfig.json', tsconfigRootDir: cwd }
          : {},
      },
      plugins: { 'craft-ts': plugin },
      rules: { [rule]: 'error' },
    },
    { filename: 'feature.ts' },
  );

const fixture = (view: string) => `
  import { craftComponent as component, p, button, ifNode, forNode, pendingNode, asyncStateNode } from '@craft-ts/component';
  import { query as load, mutation, asyncProcess } from '@craft-ts/core';
  import * as effect from '@craft-ts/effect';
  component('Example', function* () {
    const users = yield* load('users', {});
    const save = yield* mutation('save', {});
    const sync = yield* asyncProcess('sync', {});
    const todos = yield* effect.queryEffect('todos', {});
    const internal = yield* users.value();
    return ${view};
  });
`;

describe('require-settled-template-read', () => {
  it.each(['recommended', 'plainFrontend', 'effect'])(
    'is an error in %s',
    (preset) => {
      expect(plugin.configs[preset].rules[rule]).toBe('error');
    },
  );

  it.each([
    ['p(users.value)', 'users'],
    ['p(function*(){return String(yield* users.value())})', 'users'],
    ['p(() => Boolean(Number(users.value())))', 'users'],
    ['ifNode(showStatus,()=>p(users.status),()=>p(users.value))', 'users'],
    [
      'ifNode("show", showStatus, () => p(users.value), () => p(users.status))',
      'users',
    ],
    ['showStatus ? p(users.status) : p(users.value)', 'users'],
    ['p(function* () { return (yield* save.value())?.id; })', 'save'],
    ['p({title: () => sync.value() ?? "-"})', 'sync'],
    ['forNode(todos.value, { track: row => row.id }, row => p(row))', 'todos'],
    [
      'p(users.value).pipe(pendingNode({fallback: () => p("loading")}))',
      'users',
    ],
    ['[p(save.status), p(users.value)]', 'users'],
    ['[button({ click: () => users.status() }), p(users.value)]', 'users'],
    // An asyncStateNode answers the states of a settled read; it does not make
    // a raw read safe.
    [
      '[asyncStateNode(users, { loading: () => p("loading") }), p(users.value)]',
      'users',
    ],
  ])('reports %s and gives the actual reader to bind', (view, resource) => {
    const messages = lint(fixture(view));
    expect(messages).toEqual([
      expect.objectContaining({
        ruleId: rule,
        messageId: 'rawResult',
        message: expect.stringContaining(`${resource}.settledValue`),
      }),
    ]);
    expect(messages[0].message).toContain('pendingNode');
    expect(messages[0].message).toContain('catchNode');
    expect(messages[0].fix).toBeUndefined();
  });

  it('requires an empty decision for settled lists but not arbitrary loops', () => {
    const loop = (reader: string, extra = '') =>
      fixture(
        `forNode(${reader}, {track: row => row.id${extra}}, row => p(row))`,
      );
    expect(lint(loop('users.settledValue'))).toEqual([
      expect.objectContaining({
        messageId: 'missingEmpty',
        message: expect.stringContaining('empty: () => []'),
      }),
    ]);
    expect(lint(loop('users.settledValue', ', empty: () => []'))).toEqual([]);
    expect(
      lint(loop('users.settledValue', ', empty: () => p("No results")')),
    ).toEqual([]);
    expect(lint(loop('decorations'))).toEqual([]);
    expect(lint(loop('other.settledValue'))).toEqual([]);
  });

  it('rejects a plain callback hiding a settled read', () => {
    expect(lint(fixture('p(() => users.settledValue().name)'))).toEqual([
      expect.objectContaining({
        messageId: 'hiddenSettledRead',
        message: expect.stringContaining('users.settledValue'),
      }),
    ]);
  });

  it.each([
    'p(users.settledValue)',
    'p(function*(){return String(yield* users.settledValue())})',
    'p((String) => String(users.value()))',
    'ifNode(showStatus, () => [p(users.status), p(users.value)], () => p("off"))',
    '[p(users.status), ifNode(showStatus, () => p(users.value))]',
    'p(function* () { return yield* users.settledValue(); })',
    'button({ click: function* () { return yield* users.value(); }, onSave: () => save.value() })',
    'ifNode(users.isLoading, () => p("loading"), () => p(users.value))',
    '[p(users.status), p(users.value)]',
    'p(() => users.hasValue() ? users.value() : "-")',
    'p(users => users.value())',
    'p({ title: () => other.value() })',
    'p(internal)',
    'runAction(users.value)',
  ])('does not report %s', (view) => expect(lint(fixture(view))).toEqual([]));

  it('does not mistake unrelated constructors or components for Craft', () => {
    expect(
      lint(`
      import { craftComponent, p } from '@craft-ts/component';
      import { query } from '@craft-ts/core';
      import { craftComponent as other } from 'other';
      craftComponent('A', function* (query) { const result = yield* query(); return p(result.value); });
      other('B', function* () { const q = yield* query(); return p(q.value); });
    `),
    ).toEqual([]);
  });

  it('recognises typed service results, not lookalikes or status on another path', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'craft-settled-template-'));
    try {
      const code = `
        import * as ui from '@craft-ts/component';
        import { craftService, query } from '@craft-ts/core';
        const { View } = craftService({name: 'view', providedIn: 'toProvide'}, function* () {
          yield* query('name', {params: () => true, loader: async () => ({text: 'ok'})});
          yield* query('other', {params: () => true, loader: async () => ({text: 'ok'})});
        });
        declare const form: { value(): string; settledValue(): string };
        ui.craftComponent('Demo', function* () {
          const view = yield* View();
          const { name: result } = view;
          return [ui.span(form.value), ui.span(view.other.status), ui.span(view.name.value), ui.span(result.value)];
        });
      `;
      await writeFile(join(cwd, 'feature.ts'), code);
      await writeFile(
        join(cwd, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            module: 'preserve',
            target: 'ES2022',
            paths: {
              '@craft-ts/core': [
                fileURLToPath(
                  new URL('../../../core/src/index.ts', import.meta.url),
                ),
              ],
            },
          },
        }),
      );
      expect(lint(code, cwd).map(({ message }) => message)).toEqual([
        expect.stringContaining('view.name.settledValue'),
        expect.stringContaining('result.settledValue'),
      ]);
    } finally {
      await rm(cwd, { force: true, recursive: true });
    }
  });
});
