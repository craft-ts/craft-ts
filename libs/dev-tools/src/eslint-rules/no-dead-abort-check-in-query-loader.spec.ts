import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-dead-abort-check-in-query-loader.cjs');

const IMPORTS = `import { asyncProcess, craftAwait, craftGen, mutation, query } from '@craft-ts/core';
import * as craft from '@craft-ts/core';
`;

/** A query whose loader has this parameter and runs `body` after its await. */
const loader = (parameter: string, body: string) => `
query('camera', {
  params: () => true,
  loader: function* (${parameter}) {
    const stream = yield* craftAwait(request);
    ${body}
    return stream;
  },
});`;

describe('no-dead-abort-check-in-query-loader', () => {
  it.each([
    [
      'destructured signal',
      '{ abortSignal }',
      'if (abortSignal.aborted) stop(stream);',
      'aborted',
    ],
    [
      'renamed signal',
      '{ abortSignal: signal }',
      'if (signal.aborted) stop(stream);',
      'aborted',
    ],
    [
      'whole context',
      'context',
      'if (context.abortSignal.aborted) stop(stream);',
      'aborted',
    ],
    [
      'optional chain',
      'context',
      'if (context?.abortSignal?.aborted) stop(stream);',
      'aborted',
    ],
    [
      'non-null assertion',
      '{ abortSignal }',
      'if (abortSignal!.aborted) stop(stream);',
      'aborted',
    ],
    [
      'rest context',
      '{ params, ...rest }',
      'if (rest.abortSignal.aborted) stop(stream);',
      'aborted',
    ],
    [
      'context destructured in the body',
      'context',
      'const { abortSignal } = context; if (abortSignal.aborted) stop(stream);',
      'aborted',
    ],
    [
      'aliased signal',
      '{ abortSignal }',
      'const signal = abortSignal; if (signal.aborted) stop(stream);',
      'aborted',
    ],
    [
      'aliased from the context',
      'context',
      'const signal = context.abortSignal; if (signal.aborted) stop(stream);',
      'aborted',
    ],
    [
      'destructured flag',
      '{ abortSignal }',
      'const { aborted } = abortSignal; if (aborted) stop(stream);',
      'aborted',
    ],
    [
      'flag destructured in the parameter',
      '{ abortSignal: { aborted } }',
      'if (aborted) stop(stream);',
      'aborted',
    ],
    [
      'computed member',
      '{ abortSignal }',
      "if (abortSignal['aborted']) stop(stream);",
      'aborted',
    ],
    ['reason', '{ abortSignal }', 'report(abortSignal.reason);', 'reason'],
    [
      'throwIfAborted',
      '{ abortSignal }',
      'abortSignal.throwIfAborted();',
      'throwIfAborted',
    ],
    [
      'finally',
      '{ abortSignal }',
      'try { use(stream); } finally { if (abortSignal.aborted) stop(stream); }',
      'aborted',
    ],
  ])('reports a read through a %s', async (_, parameter, body, property) => {
    const messages = await lint(IMPORTS + loader(parameter, body));

    expect(messages).toEqual([['deadRead', property]]);
  });

  it.each([
    [
      'a method shorthand',
      `query('a', { params, *loader({ abortSignal }) { abortSignal.aborted; } });`,
    ],
    [
      'craftGen',
      `query('a', { params, loader: craftGen(function* ({ abortSignal }) { abortSignal.aborted; }) });`,
    ],
    [
      'craftGen().pipe()',
      `query('a', { params, loader: craftGen(function* ({ abortSignal }) { abortSignal.aborted; }).pipe(x) });`,
    ],
    [
      'a local function declaration',
      `function* load({ abortSignal }) { abortSignal.aborted; } query('a', { params, loader: load });`,
    ],
    [
      'a local const',
      `const loader = function* ({ abortSignal }) { abortSignal.aborted; }; query('a', { params, loader });`,
    ],
    [
      'a local config object',
      `const config = { params, loader: function* ({ abortSignal }) { abortSignal.aborted; } }; query('a', config);`,
    ],
    [
      'a namespace import',
      `craft.query('a', { params, loader: function* ({ abortSignal }) { abortSignal.aborted; } });`,
    ],
    [
      'a read before the first await',
      `query('a', { params, loader: function* ({ abortSignal }) { if (abortSignal.aborted) return; } });`,
    ],
  ])('reports a read in a loader written as %s', async (_, code) => {
    const messages = await lint(IMPORTS + code);

    expect(messages).toEqual([['deadRead', 'aborted']]);
  });

  it.each([
    [
      'the documented recipe',
      loader(
        '{ abortSignal }',
        `abortSignal.addEventListener('abort', () => void request.then(stop, () => undefined), { once: true });`,
      ),
    ],
    [
      'a signal handed to the SDK',
      loader(
        '{ abortSignal }',
        'yield* craftAwait(fetch(url, { signal: abortSignal }));',
      ),
    ],
    [
      'a read inside a listener',
      loader(
        '{ abortSignal }',
        `abortSignal.addEventListener('abort', () => report(abortSignal.reason));`,
      ),
    ],
    [
      'a read inside a promise callback',
      loader(
        '{ abortSignal }',
        'void request.then((value) => { if (abortSignal.aborted) stop(value); });',
      ),
    ],
    [
      'a read inside an SDK adapter',
      loader(
        'context',
        'yield* craftAwait(async () => { await next(); context.abortSignal.throwIfAborted(); });',
      ),
    ],
    [
      'an unrelated aborted property',
      loader('{ params }', 'if (params.aborted || stream.aborted) return;'),
    ],
    [
      'a shadowing local',
      loader(
        '{ abortSignal }',
        'for (const controller of controllers) { const abortSignal = controller.signal; abortSignal.aborted; }',
      ),
    ],
    [
      'a mutation loader, which is resumed',
      `mutation('a', { method, loader: function* ({ abortSignal }) { yield* craftAwait(r); abortSignal.aborted; } });`,
    ],
    [
      'an asyncProcess loader, which is resumed',
      `asyncProcess('a', { method, loader: function* ({ abortSignal }) { yield* craftAwait(r); abortSignal.aborted; } });`,
    ],
    [
      'an async loader, which is resumed',
      `query('a', { params, loader: async ({ abortSignal }) => { await r; abortSignal.aborted; } });`,
    ],
  ])('allows %s', async (_, code) => {
    expect(await lint(IMPORTS + code)).toEqual([]);
  });

  it('ignores a query that is not the Craft one', async () => {
    const messages = await lint(`
      import { query } from './my-query';
      query('a', { loader: function* ({ abortSignal }) { abortSignal.aborted; } });
    `);

    expect(messages).toEqual([]);
  });

  it('says what to write instead', async () => {
    const [message] = await results(
      IMPORTS + loader('{ abortSignal }', 'abortSignal.aborted;'),
    );

    expect(message.message).toContain("abortSignal.addEventListener('abort'");
    expect(message.message).toContain('pass abortSignal to the SDK');
  });

  it('is enabled by the recommended preset', () => {
    const recommended = require('./recommended-config.cjs');
    const plugin = require('./index.cjs');

    expect(plugin.rules['no-dead-abort-check-in-query-loader']).toBe(rule);
    expect(recommended['craft-ts/no-dead-abort-check-in-query-loader']).toBe(
      'error',
    );
  });
});

async function results(code: string): Promise<Linter.LintMessage[]> {
  const eslint = new ESLint({
    cwd: process.cwd(),
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as Linter.Parser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        },
        plugins: { craft: { rules: { 'dead-abort': rule } } },
        rules: { 'craft/dead-abort': 'error' },
      },
    ],
  });

  const [result] = await eslint.lintText(code, { filePath: 'fixture.ts' });
  return result.messages;
}

/** `[messageId, reported property]`, so a parse error can never pass. */
async function lint(code: string) {
  return (await results(code)).map((message) => [
    message.messageId ?? message.message,
    /`abortSignal\.(\w+)`/.exec(message.message)?.[1],
  ]);
}
