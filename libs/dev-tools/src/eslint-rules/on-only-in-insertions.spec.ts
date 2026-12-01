import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./on-only-in-insertions.cjs');
const plugin = require('./index.cjs');
const tempDirectories: string[] = [];

describe('on-only-in-insertions', () => {
  it('is exported and enabled by recommended configs used by generated apps', () => {
    expect(plugin.rules['on-only-in-insertions']).toBe(rule);
    expect(
      plugin.configs.recommended.rules['craft-ts/on-only-in-insertions'],
    ).toBe('error');
  });

  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('allows on$ inside a primitive insertion', async () => {
    expect(
      await lint(`
        import { on$, state } from '@craft-ts/core';
        declare const reset$: { subscribe(callback: (value: void) => void): unknown };
        state('count', 0, function* ({ set }) {
          yield* on$(reset$, () => set(0));
        });
      `),
    ).toEqual([]);
  });

  it('allows on$ in insertion pipes and machine transition steps', async () => {
    expect(
      await lint(`
        import { insertStatePipe, on$, transitionStep } from '@craft-ts/core';
        declare const source$: { subscribe(callback: (value: void) => void): unknown };
        const insertions = insertStatePipe(function* ({ set }) {
          yield* on$(source$, () => set(0));
        });
        const step = transitionStep(function* () { yield* on$(source$, () => undefined); });
        void insertions;
        void step;
      `),
    ).toEqual([]);
  });

  it('allows on$ inside a craftPipe member of an insertion', async () => {
    expect(
      await lint(`
        import { craftPipe, on$, state } from '@craft-ts/core';
        declare const reset$: { subscribe(callback: (value: void) => void): unknown };
        state('count', 0, function* (context) {
          yield* craftPipe(context, function* ({ set }) {
            yield* on$(reset$, () => set(0));
          });
        });
      `),
    ).toEqual([]);
  });

  it('reports a service-level on$ registration', async () => {
    expect(
      await lint(`
        import { craftService, on$, source$ } from '@craft-ts/core';
        const Service = craftService({ name: 'Service' }, function* () {
          const reset$ = yield* source$<void>('reset$');
          yield* on$(reset$, () => undefined);
        });
        void Service;
      `),
    ).toEqual([
      'Do not register on$ at the service level. Put the reaction in the owning primitive insertion so the source and state transition stay together.',
    ]);
  });

  it('recommends streamSignal and insertion reactions instead of service subscribe', async () => {
    expect(
      await lint(`
        import { craftService } from '@craft-ts/core';
        import { subscribe as consume } from '@craft-ts/stream';
        const Service = craftService({ name: 'Service' }, function* () {
          consume(timer(1000), {});
        });
        void Service;
      `),
    ).toEqual([
      'Do not subscribe to a stream manually inside craftService. Expose it with streamSignal(...), emit semantic events from the stream pipeline to source$, and react with on$ inside the owning primitive insertion.',
    ]);
  });

  it('reports fluent subscribe calls inside a service', async () => {
    expect(
      await lint(`
        import { craftService } from '@craft-ts/core';
        const Service = craftService({ name: 'Service' }, function* () {
          timer(1000).subscribe({ next: () => undefined });
        });
        void Service;
      `),
    ).toEqual([
      'Do not subscribe to a stream manually inside craftService. Expose it with streamSignal(...), emit semantic events from the stream pipeline to source$, and react with on$ inside the owning primitive insertion.',
    ]);
  });

  it('does not constrain subscriptions outside craftService', async () => {
    expect(
      await lint(`
        import { subscribe } from '@craft-ts/stream';
        subscribe(timer(1000), {});
      `),
    ).toEqual([]);
  });
});

async function lint(source: string): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), 'on-only-in-insertions-'));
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
  const [result] = await eslint.lintFiles(['fixture.ts']);
  return result.messages.map((message) => message.message);
}
