import { createRequire } from 'node:module';
import tsParser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const plugin = createRequire(import.meta.url)('./index.cjs');
const rule = 'craft-ts/prefer-query-inline-service-read';

const lint = (code: string) =>
  new Linter().verify(
    code,
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser },
      plugins: { 'craft-ts': plugin },
      rules: { [rule]: 'error' },
    },
    { filename: 'feature.ts' },
  );

const service = (body: string) => `
  import { craftService, query, mutation, state } from '@craft-ts/core';
  export const { Users } = craftService(
    { name: 'Users', providedIn: 'toProvide' },
    function* () {
      ${body}
    },
  );
`;

describe('prefer-query-inline-service-read', () => {
  it.each(['recommended', 'plainFrontend'])('is an error in %s', (preset) => {
    expect(plugin.configs[preset].rules[rule]).toBe('error');
  });

  it('reports a service read at the top that only a loader uses, and says it is about locality', () => {
    const messages = lint(
      service(`
        const server = yield* ElfServer();
        yield* query('userRequest', {
          params: () => 1,
          loader: function* ({ params }) {
            return yield* server.user(params);
          },
        });
      `),
    );

    expect(messages).toEqual([
      expect.objectContaining({
        ruleId: rule,
        messageId: 'readWhereUsed',
        line: 7,
      }),
    ]);
    expect(messages[0].message).toContain('`server`');
    expect(messages[0].message).toContain('`ElfServer()`');
    expect(messages[0].message).toContain('`loader`');
    expect(messages[0].message).toContain('locality, not exposure');
  });

  it('suggests the read where it is used, and removes the declaration', () => {
    const source = service(`
        const server = yield* ElfServer();
        yield* query('userRequest', {
          params: () => 1,
          loader: function* ({ params }) {
            return yield* server.user(params);
          },
        });
      `);
    const [message] = lint(source);

    expect(message.fix).toBeUndefined();
    expect(message.suggestions).toHaveLength(1);
    expect(message.suggestions?.[0].desc).toContain('ElfServer()');
    const { range, text } = message.suggestions![0].fix;
    const output = source.slice(0, range[0]) + text + source.slice(range[1]);
    expect(output).toContain(
      'return yield* (yield* ElfServer()).user(params);',
    );
    expect(output).not.toContain('const server');
    // The suggested code is clean, and a second pass has nothing to add.
    expect(lint(output)).toEqual([]);
  });

  it('suggests one read at the top of the callback that uses the dependency several times', () => {
    const source = service(`
        const desk = yield* AdminDesk();
        yield* mutation('save', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            yield* desk.notice.show(params);
            const close = () => desk.draft.close();
            return close();
          },
        });
      `);
    const [message] = lint(source);

    expect(message.suggestions).toHaveLength(1);
    expect(message.suggestions?.[0].messageId).toBe('moveReadToCallback');
    const { range, text } = message.suggestions![0].fix;
    const output = source.slice(0, range[0]) + text + source.slice(range[1]);
    expect(output).toMatch(
      /loader: function\* \(\{ params \}\) \{\s+const desk = yield\* AdminDesk\(\);/,
    );
    expect(output.match(/yield\* AdminDesk\(\)/g)).toHaveLength(1);
    expect(lint(output)).toEqual([]);
  });

  it('reports a read used in both params and loader, naming both', () => {
    const [message] = lint(
      service(`
        const address = yield* UsersAddress();
        yield* query('users', {
          params: function* () {
            return (yield* address.page());
          },
          loader: function* ({ params }) {
            return yield* address.load(params);
          },
        });
      `),
    );

    expect(message.messageId).toBe('readWhereUsed');
    expect(message.message).toContain('`params` and `loader`');
  });

  it('reports a mutation or asyncProcess config the same way', () => {
    expect(
      lint(
        service(`
          const server = yield* ElfServer();
          yield* mutation('save', {
            method: (id: string) => id,
            loader: function* ({ params }) {
              return yield* server.save(params);
            },
          });
        `),
      ),
    ).toEqual([expect.objectContaining({ messageId: 'readWhereUsed' })]);
  });

  it('reports without a suggestion when the callback is not a generator', () => {
    const [message] = lint(
      service(`
        const server = yield* ElfServer();
        yield* query('userRequest', {
          params: () => 1,
          loader: async ({ params }) => server.user(params),
        });
      `),
    );

    expect(message.messageId).toBe('readWhereUsed');
    expect(message.suggestions).toBeUndefined();
  });

  it('reports without a suggestion when a nested closure uses the read', () => {
    const [message] = lint(
      service(`
        const server = yield* ElfServer();
        yield* query('userRequest', {
          params: () => 1,
          loader: function* ({ params }) {
            return [params].map((id) => server.user(id));
          },
        });
      `),
    );

    expect(message.messageId).toBe('readWhereUsed');
    expect(message.suggestions).toBeUndefined();
  });

  it.each([
    [
      'already read where it is used',
      `yield* query('userRequest', {
        params: () => 1,
        loader: function* ({ params }) {
          return yield* (yield* ElfServer()).user(params);
        },
      });`,
    ],
    [
      'also used in the service body',
      `const server = yield* ElfServer();
      yield* query('userRequest', {
        params: () => 1,
        loader: function* ({ params }) {
          return yield* server.user(params);
        },
      });
      yield* craftExpose('server', server);`,
    ],
    [
      'used by a primitive other than a params or loader',
      `const server = yield* ElfServer();
      yield* craftComputed('name', function* () {
        return server.name();
      });`,
    ],
    [
      'used by another property of the config',
      `const server = yield* ElfServer();
      yield* query('userRequest', {
        params: () => 1,
        preservePreviousValue: () => server.keep(),
        loader: function* ({ params }) {
          return yield* server.user(params);
        },
      });`,
    ],
    [
      'never used',
      `const server = yield* ElfServer();
      yield* query('userRequest', { params: () => 1, loader: async () => 1 });`,
    ],
    [
      'a read with an argument',
      `const server = yield* ElfServer('a');
      yield* query('userRequest', {
        params: () => 1,
        loader: function* () { return yield* server.user(); },
      });`,
    ],
    [
      'a destructured read',
      `const { user } = yield* ElfServer();
      yield* query('userRequest', {
        params: () => 1,
        loader: function* ({ params }) { return yield* user(params); },
      });`,
    ],
  ])('leaves %s alone', (_label, body) => {
    expect(lint(service(body))).toEqual([]);
  });

  it('leaves a params or loader of something other than a resource alone', () => {
    expect(
      lint(`
        import { craftService } from '@craft-ts/core';
        export const { Users } = craftService(
          { name: 'Users', providedIn: 'toProvide' },
          function* () {
            const server = yield* ElfServer();
            yield* register({ loader: function* () { return server.user(); } });
          },
        );
      `),
    ).toEqual([]);
  });

  it('leaves a generator that is not a craftService factory alone', () => {
    expect(
      lint(`
        function* helper() {
          const server = yield* ElfServer();
          yield* query('userRequest', {
            params: () => 1,
            loader: function* () { return server.user(); },
          });
        }
      `),
    ).toEqual([]);
  });
});
