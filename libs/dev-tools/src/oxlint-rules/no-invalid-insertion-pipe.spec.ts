import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./no-invalid-insertion-pipe.cjs');
const tempDirectories: string[] = [];

describe('no-invalid-insertion-pipe', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('reports empty callbacks for every typed insertion pipe', async () => {
    const { messages } = await lintFixture(`
      import {
        insertAsyncProcessPipe,
        insertMutationPipe,
        insertQueryParamsPipe,
        insertQueryPipe,
        insertStateMachinePipe,
        insertStatePipe,
      } from '@craft-ts/core';

      insertAsyncProcessPipe(withValue, function* () {});
      insertMutationPipe(withValue, function* () {});
      insertQueryParamsPipe(withValue, (function* () {}) as never);
      insertQueryPipe(withValue, function* () {});
      insertStateMachinePipe(withValue, function* () {});
      insertStatePipe(withValue, function* () {});
    `);

    expect(messages).toEqual([
      "'insertAsyncProcessPipe' cannot contain an empty insertion: remove the member whose generator body yields nothing.",
      "'insertMutationPipe' cannot contain an empty insertion: remove the member whose generator body yields nothing.",
      "'insertQueryParamsPipe' cannot contain an empty insertion: remove the member whose generator body yields nothing.",
      "'insertQueryPipe' cannot contain an empty insertion: remove the member whose generator body yields nothing.",
      "'insertStateMachinePipe' cannot contain an empty insertion: remove the member whose generator body yields nothing.",
      "'insertStatePipe' cannot contain an empty insertion: remove the member whose generator body yields nothing.",
    ]);
  });

  it('names the pipe when a primitive receives two insertions', async () => {
    const { messages } = await lintFixture(`
      import * as core from '@craft-ts/core';
      import { asyncProcess, insertMutationPipe, mutation as write, query } from '@craft-ts/core';
      import { mutation } from './unrelated';

      write('save', config, first, second);
      query('read', config, first, second, third);
      core.asyncProcess('run', config, first, second);

      write('save', config, first);
      write('save', config, insertMutationPipe(first, second));
      asyncProcess('run', config);
      mutation('save', config, first, second);
    `);

    expect(messages).toEqual([
      "'mutation' takes one insertion. Compose them with 'insertMutationPipe': mutation(name, config, insertMutationPipe(first, second)).",
      "'query' takes one insertion. Compose them with 'insertQueryPipe': query(name, config, insertQueryPipe(first, second)).",
      "'asyncProcess' takes one insertion. Compose them with 'insertAsyncProcessPipe': asyncProcess(name, config, insertAsyncProcessPipe(first, second)).",
    ]);
  });

  it('reports a pipe with one insertion and removes its wrapper', async () => {
    const { messages, output } = await lintFixture(
      `
        import * as core from '@craft-ts/core';

        const insertion = core.insertQueryPipe(function* () {
          yield* craftExpose('value', 1);
        });
      `,
      { fix: true },
    );

    expect(messages).toEqual([]);
    expect(output).toContain(`const insertion = function* () {
          yield* craftExpose('value', 1);
        };`);
  });

  it('offers no fix where removing the wrapper would not parse', async () => {
    const source = `import { insertStatePipe } from '@craft-ts/core';

insertStatePipe(function* ({ set }) {
  yield* set(0);
});
insertStatePipe(function* () { yield* one(); }).toString();
const all = insertStatePipe(...insertions);
`;
    const { messages, output } = await lintFixture(source, { fix: true });

    expect(messages).toHaveLength(3);
    expect(output).toBe(source);
  });

  it('allows meaningful multiple insertions and non-callback insertions', async () => {
    const { messages } = await lintFixture(`
      import { insertQueryPipe } from '@craft-ts/core';

      insertQueryPipe(
        function* () {
          yield* craftExpose('value', 1);
        },
        function* ({ insertions }) {
          yield* craftExpose('next', insertions.value);
        },
      );
      insertQueryPipe(insertDeepYieldable(), withValue);
    `);

    expect(messages).toEqual([]);
  });
});

async function lintFixture(
  source: string,
  options: { fix?: boolean } = {},
): Promise<{ messages: string[]; output: string }> {
  const directory = await mkdtemp(
    join(tmpdir(), 'no-invalid-insertion-pipe-rule-'),
  );
  tempDirectories.push(directory);
  const filePath = join(directory, 'fixture.ts');
  await writeFile(filePath, source.trimStart(), 'utf8');

  const linter = new RuleLinter({
    cwd: directory,
    fix: options.fix,
    plugins: { local: { rules: { rule: rule } } },
    rules: { 'local/rule': 'error' },
  });

  const [result] = linter.lintFiles(['fixture.ts']);
  return {
    messages: result.messages.map((message) => message.message),
    output: result.output ?? (await readFile(filePath, 'utf8')),
  };
}
