import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-imperative-craft-method-actions.cjs');
const tempDirectories: string[] = [];

describe('no-imperative-craft-method-actions', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('reports multiple imperative actions and points to declarative reactions', async () => {
    const messages = await lintFixture(`
      import { craftMethod } from '@craft-ts/core';

      declare const logout: { mutate(value: undefined): Generator };
      declare const storage: { removeItem(key: string): void };
      declare const location: { reload(): void };

      const signOut = craftMethod('signOut', function* () {
        yield* logout.mutate(undefined);
        storage.removeItem('session');
        location.reload();
      });
    `);

    expect(messages).toEqual([
      'craftMethod composes multiple imperative actions (mutation.mutate, storage.removeItem, resource.reload). Emit one source$ event and let each affected primitive react declaratively.',
    ]);
  });

  it('allows event normalization, pure transformations, and one mutation', async () => {
    const messages = await lintFixture(`
      import { craftMethod } from '@craft-ts/core';

      declare const saveAnimal: { mutate(value: unknown): Generator };
      declare const name: () => string;

      const save = craftMethod('save', function* (event: Event) {
        event.preventDefault();
        yield* saveAnimal.mutate({ name: name().trim() });
      });
    `);

    expect(messages).toEqual([]);
  });

  it('does not constrain actions outside craftMethod', async () => {
    const messages = await lintFixture(`
      import { craftMethod } from '@craft-ts/core';

      declare const logout: { mutate(value: undefined): Generator };
      declare const storage: { removeItem(key: string): void };

      logout.mutate(undefined);

      const signOut = () => {
        logout.mutate(undefined);
        storage.removeItem('session');
      };
    `);

    expect(messages).toEqual([]);
  });

  it('reports multiple imperative actions inside a craftService method', async () => {
    const messages = await lintFixture(`
      import { craftMethod, craftService } from '@craft-ts/core';

      declare const count: { reset(): Generator };
      declare const resetting: { set(value: boolean): Generator };

      const Service = craftService(
        { name: 'Service', providedIn: 'global' },
        function* () {
          const reset = craftMethod('reset', function* () {
            yield* resetting.set(true);
            yield* count.reset();
            yield* resetting.set(false);
          });
          return { reset };
        },
      );
    `);

    expect(messages).toEqual([
      'craftMethod composes multiple imperative actions (state.set, state.reset, state.set). Emit one source$ event and let each affected primitive react declaratively.',
    ]);
  });

  it('reports temporal waits and streams inside craftMethod', async () => {
    const messages = await lintFixture(`
      import { craftMethod, craftSleep as wait } from '@craft-ts/core';
      import * as Clock from '@craft-ts/stream';

      const refresh = craftMethod('refresh', function* () {
        yield* wait(500);
        return Clock.timer(1_000);
      });
    `);

    expect(messages).toEqual([
      'Time-based work (craftSleep) is not allowed inside craftMethod. Use asyncProcess for a one-shot async operation, or a time-based @craft-ts/stream source/operator for timed or recurring work.',
      'Time-based work (timer) is not allowed inside craftMethod. Use asyncProcess for a one-shot async operation, or a time-based @craft-ts/stream source/operator for timed or recurring work.',
    ]);
  });

  it('allows temporal APIs outside craftMethod', async () => {
    const messages = await lintFixture(`
      import { craftSleep } from '@craft-ts/core';
      import { timer } from '@craft-ts/stream';

      const delayedLoader = function* () {
        yield* craftSleep(500);
        return timer(1_000);
      };
    `);

    expect(messages).toEqual([]);
  });
});

async function lintFixture(source: string): Promise<string[]> {
  const directory = await mkdtemp(
    join(tmpdir(), 'no-imperative-craft-method-actions-rule-'),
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
