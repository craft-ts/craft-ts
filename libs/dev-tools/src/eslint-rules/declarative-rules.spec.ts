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
        const first = yield* state('first', 0, ({ update }) => ({ bump: () => update((n) => n + 1) }));
        const second = yield* state('second', 0, ({ update }) => ({ bump: () => update((n) => n + 1) }));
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
        const id = yield* state('id', 0, ({ update }) => ({ advance: () => update((n) => n + 1) }));
        yield* state('ids', [0], ({ update }) => ({
          add: function* () {
            yield* id.advance();
            yield* update((ids) => [...ids, 1]);
          },
        }));
      });`,
    );
    expect(messages).toHaveLength(1);
  });

  it('leaves a single action, reads, boundary services and exclusive branches alone', async () => {
    const messages = await lint(
      rule,
      `${header}
      import { Console } from '@craft-ts/core';
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const first = yield* state('first', 0, ({ update }) => ({ bump: () => update((n) => n + 1) }));
        const second = yield* state('second', 0, ({ update }) => ({ bump: () => update((n) => n + 1) }));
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

describe('prefer-inject-at-point-of-use', () => {
  const rule = 'prefer-inject-at-point-of-use';

  it('flags a dependency used only inside nested functions', async () => {
    const messages = await lint(
      rule,
      `${header}
      declare function Api(): Generator<never, { list(): number }, unknown>;
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const api = yield* Api();
        yield* craftMethod('go', function* () {
          return api.list();
        });
      });`,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain("'api'");
  });

  it('leaves a dependency captured by a plain callback, which cannot yield', async () => {
    const messages = await lint(
      rule,
      `${header}
      declare function Random(): Generator<never, { next(): number }, unknown>;
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const random = yield* Random();
        yield* state('n', 0, ({ update }) => ({ roll: () => update(() => random.next()) }));
      });`,
    );
    expect(messages).toEqual([]);
  });

  it('leaves a dependency read by a computed, which must not resolve services itself', async () => {
    const messages = await lint(
      rule,
      `${header}
      import { craftComputed } from '@craft-ts/core';
      declare function Api(): Generator<never, { list(): number }, unknown>;
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const api = yield* Api();
        yield* craftComputed('n', function* () {
          return api.list();
        });
      });`,
    );
    expect(messages).toEqual([]);
  });

  it('allows a dependency also used directly, and the primitives the factory owns', async () => {
    const messages = await lint(
      rule,
      `${header}
      declare function Api(): Generator<never, { list(): number }, unknown>;
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const api = yield* Api();
        const count = yield* state('count', api.list());
        yield* craftMethod('go', function* () {
          return api.list() + (yield* count());
        });
      });`,
    );
    expect(messages).toEqual([]);
  });
});

describe('no-reexposed-craft-service-dependency', () => {
  const rule = 'no-reexposed-craft-service-dependency';

  it('flags a re-exposed service dependency', async () => {
    const messages = await lint(
      rule,
      `${header}
      declare const Other: () => Generator<never, { x: number }, unknown>;
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const other = yield* Other();
        yield* craftExpose('other', other);
      });`,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('service dependency');
  });

  it('flags a re-exposed service input', async () => {
    const messages = await lint(
      rule,
      `${header}
      const { A } = craftService({ name: 'a', providedIn: 'toProvide' }, function* (inputs: { $provided: { label: () => Generator<never, string, unknown> } }) {
        const label = yield* inputs.$provided.label();
        yield* craftExpose('label', label);
      });`,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('service input');
  });

  it('leaves values the factory computes alone', async () => {
    const messages = await lint(
      rule,
      `${header}
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const count = yield* state('count', 0);
        yield* craftExpose('again', count);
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
        yield* state('copy', id);
      });`,
    );
    expect(messages).toHaveLength(1);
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

  it('flags a state written from afterRecomputation on a mutation', async () => {
    const messages = await lint(
      rule,
      `${header}
      import { afterRecomputation, mutation } from '@craft-ts/core';
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const signIn = yield* mutation('signIn', { method: (x: number) => x, loader: function* ({ params }) { return params; } });
        yield* state('last', 0, ({ set }) => ({
          follow: afterRecomputation(signIn.value, (value) => set(value ?? 0)),
        }));
      });`,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('insertStateReactOnMutation(signIn');
  });

  it('leaves a reaction that does not write a state, and non-mutation sources', async () => {
    const messages = await lint(
      rule,
      `${header}
      import { afterRecomputation, mutation, asyncProcess } from '@craft-ts/core';
      const { A } = craftService({ name: 'a', providedIn: 'global' }, function* () {
        const signIn = yield* mutation('signIn', { method: (x: number) => x, loader: function* ({ params }) { return params; } });
        const other = yield* state('other', 0);
        yield* state('last', 0, ({ set }) => ({
          follow: afterRecomputation(other, (value) => set(value)),
        }));
        yield* asyncProcess('go', {
          method: afterRecomputation(signIn.value, (value) => value),
          loader: function* ({ params }) { return params; },
        });
      });`,
    );
    expect(messages).toEqual([]);
  });
});
