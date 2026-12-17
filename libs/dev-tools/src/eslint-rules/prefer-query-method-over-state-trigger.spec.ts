import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./prefer-query-method-over-state-trigger.cjs');
const tempDirectories: string[] = [];

describe('prefer-query-method-over-state-trigger', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('reports a state() only used to feed params into query', async () => {
    const { messages } = await lintFixture(`
      import { query, state } from '@craft-ts/core';

      function* body() {
        const request = yield* state(
          'request',
          { scenario: 'success', attempt: 0 },
          function* ({ update }) {
            yield* craftMethod('run', (scenario) =>
              update((previous) => ({ scenario, attempt: previous.attempt + 1 })),
            );
          },
        );

        const profileQuery = yield* query(
          'profileQuery',
          {
            params: request,
            loader: ({ params }) => loadUserProfile(params.scenario),
          },
          function* ({ resource }) {
            yield* craftExpose('hasProfile', resource.hasValue);
          },
        );

        function* click() {
          yield* request.run('success');
        }
      }
    `);

    expect(messages).toEqual([
      "'request' is only used to feed 'params' into query(...); it is never read for anything else. Drop the state() and trigger query directly with its own `method` option instead.",
    ]);
  });

  it('allows the state() when it is also read elsewhere (e.g. displayed in the template)', async () => {
    const { messages } = await lintFixture(`
      import { query, state } from '@craft-ts/core';

      function* body() {
        const request = yield* state(
          'request',
          { scenario: 'success', attempt: 0 },
          function* ({ update }) {
            yield* craftMethod('run', (scenario) =>
              update((previous) => ({ scenario, attempt: previous.attempt + 1 })),
            );
          },
        );

        const profileQuery = yield* query(
          'profileQuery',
          {
            params: request,
            loader: ({ params }) => loadUserProfile(params.scenario),
          },
          function* ({ resource }) {
            yield* craftExpose('hasProfile', resource.hasValue);
          },
        );

        const attemptCount = craftComputed('attemptCount', () => request().attempt);
      }
    `);

    expect(messages).toEqual([]);
  });

  it('allows the state() when a template reads it through its service handle', async () => {
    const { messages } = await lintFixture(`
      import { craftService, query, state } from '@craft-ts/core';

      export const { SearchView } = craftService(
        { name: 'searchView', providedIn: 'global' },
        function* () {
          const search = yield* state('search', '', function* ({ set }) {
            yield* craftMethod('change', (value) => set(value));
          });
          yield* query('results', {
            params: search,
            loader: function* ({ params }) {
              return params;
            },
          });
        },
      );

      input('search', { value: SearchView.search });
    `);

    expect(messages).toEqual([]);
  });

  it('allows a query triggered directly with its own method option', async () => {
    const { messages } = await lintFixture(`
      import { query } from '@craft-ts/core';

      function* body() {
        const profileQuery = yield* query(
          'profileQuery',
          {
            method: (scenario) => scenario,
            loader: ({ params }) => loadUserProfile(params),
          },
          function* ({ resource }) {
            yield* craftExpose('hasProfile', resource.hasValue);
          },
        );
      }
    `);

    expect(messages).toEqual([]);
  });
});

async function lintFixture(
  source: string,
): Promise<{ messages: string[]; output: string }> {
  const directory = await mkdtemp(
    join(tmpdir(), 'prefer-query-method-over-state-trigger-rule-'),
  );
  tempDirectories.push(directory);
  const filePath = join(directory, 'fixture.ts');
  await writeFile(filePath, source.trimStart(), 'utf8');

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
  return {
    messages: result.messages.map((message) => message.message),
    output: result.output ?? (await readFile(filePath, 'utf8')),
  };
}
