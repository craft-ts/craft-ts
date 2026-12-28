import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RuleLinter, type RuleMessage } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');

const BASE = resolve(__dirname, '../../../../tsconfig.base.json');

const IMPORTS = `import { asyncProcess, craftAwait, craftException, craftGen, craftHttpClient, CraftHttpClient, catchTag, mutation, query, response } from '@craft-ts/core';
`;

const HELPERS = `
export function* getItem(id: number) {
  return yield* CraftHttpClient.get(() => ({ url: '/items/' + id, success: response<{ id: number }>() }));
}
export const { ShopHttp } = craftHttpClient({ name: 'ShopHttp', baseUrl: '/v1' });
export const api = { getItem };
`;

const CALL = `yield* CraftHttpClient.get(() => ({ url: '/items', success: response<{ id: number }>() }))`;

const inQuery = (body: string) => `
query('items', {
  params: () => 1,
  loader: function* ({ params }) {
    ${body}
  },
});`;

let directory: string;
let files = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'no-redundant-craft-await-'));
  await writeFile(join(directory, 'helpers.ts'), IMPORTS + HELPERS);
  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      extends: BASE,
      compilerOptions: { noEmit: true },
      include: ['*.ts'],
    }),
  );
});

afterAll(() => rm(directory, { force: true, recursive: true }));

/** One fixture per case, all written before the project is first opened. */
const cases: { name: string; code: string; file: string }[] = [];
function fixture(name: string, code: string) {
  const entry = { name, code, file: `case-${files++}.ts` };
  cases.push(entry);
  return entry;
}

const HELPER_IMPORT = `import { api, getItem, ShopHttp } from './helpers';
`;
const source = (code: string) => IMPORTS + HELPER_IMPORT + code;

const reported = [
  fixture('CraftHttpClient', inQuery(`return yield* craftAwait(${CALL});`)),
  fixture(
    'a named client',
    inQuery(
      `return yield* craftAwait(yield* ShopHttp.get(() => ({ url: '/items', success: response<string>() })));`,
    ),
  ),
  fixture(
    'an imported function',
    inQuery(`return yield* craftAwait(yield* getItem(params));`),
  ),
  fixture(
    'a method',
    inQuery(`return yield* craftAwait(yield* api.getItem(params));`),
  ),
  fixture(
    'a kept request',
    inQuery(
      `const request = yield* getItem(params);\n return yield* craftAwait(request);`,
    ),
  ),
  fixture(
    'a kept value',
    inQuery(
      `const item = yield* craftAwait(yield* getItem(params));\n return item;`,
    ),
  ),
  fixture(
    'a mutation',
    `mutation('save', { method: (id: number) => id, loader: function* ({ params }) { return yield* craftAwait(yield* getItem(params)); } });`,
  ),
  fixture(
    'an asyncProcess with a loader declared apart',
    `function* load({ params }: { params: number }) { return yield* craftAwait(yield* getItem(params)); }
asyncProcess('run', { method: (id: number) => id, loader: load });`,
  ),
  fixture(
    'a craftGen loader in a branch',
    `query('items', { params: () => 1, loader: craftGen(function* ({ params }: { params: number }) { if (params) { return yield* craftAwait(yield* getItem(params)); } return null; }) });`,
  ),
];

const accepted = [
  fixture(
    'a response read in the loader',
    inQuery(
      `const item = yield* craftAwait(yield* getItem(params));\n return (item as { id: number }).id;`,
    ),
  ),
  fixture(
    'a kept value read twice',
    inQuery(
      `const item = yield* craftAwait(yield* getItem(params));\n if (item) return item;\n return item;`,
    ),
  ),
  fixture(
    'a result handled before the return',
    inQuery(
      `return yield* craftAwait(yield* getItem(params)).pipe(catchTag('HttpError', function* () { return undefined; }));`,
    ),
  ),
  fixture(
    'an SDK promise',
    inQuery(`return yield* craftAwait(fetch('/items'));`),
  ),
  fixture(
    'a promise factory',
    inQuery(`return yield* craftAwait(() => Promise.resolve(params));`),
  ),
  fixture(
    'options',
    inQuery(
      `return yield* craftAwait(yield* getItem(params), { cancel: () => undefined });`,
    ),
  ),
  fixture(
    'a nested function',
    inQuery(
      `const run = function* () { return yield* craftAwait(yield* getItem(params)); };\n return yield* run();`,
    ),
  ),
  fixture(
    'a try',
    inQuery(
      `try { return yield* craftAwait(yield* getItem(params)); } catch { return null; }`,
    ),
  ),
  fixture(
    'a piped loader',
    `query('items', { params: () => 1, loader: craftGen(function* () { return yield* craftAwait(yield* getItem(1)); }).pipe(catchTag('HttpError', function* () { return null; })) });`,
  ),
  fixture(
    'a loader also called elsewhere',
    `function* load({ params }: { params: number }) { return yield* craftAwait(yield* getItem(params)); }
query('items', { params: () => 1, loader: load });
export function* other() { return yield* load({ params: 2 }); }`,
  ),
  fixture(
    'an exported loader',
    `export function* load({ params }: { params: number }) { return yield* craftAwait(yield* getItem(params)); }
query('items', { params: () => 1, loader: load });`,
  ),
  fixture(
    'a generator outside a loader',
    `export function* load() { return yield* craftAwait(yield* getItem(1)); }`,
  ),
];

const aliased = `import { craftAwait as wait, query } from '@craft-ts/core';
import { getItem } from './helpers';
query('items', { params: () => 1, loader: function* () { return yield* wait(yield* getItem(1)); } });
export function* other() { return yield* wait(Promise.resolve(1)); }`;

async function lint({
  file,
}: {
  file: string;
}): Promise<readonly RuleMessage[]> {
  const linter = new RuleLinter({
    cwd: directory,
    plugins: { 'craft-ts': plugin },
    rules: { 'craft-ts/no-redundant-craft-await': 'error' },
  });
  return linter.lintFiles([file])[0].messages;
}

describe('no-redundant-craft-await', () => {
  beforeAll(async () => {
    await Promise.all([
      writeFile(join(directory, 'alias.ts'), aliased),
      ...cases.map(({ code, file }) =>
        writeFile(join(directory, file), source(code)),
      ),
    ]);
  });

  const applied = (code: string, message: RuleMessage) => {
    const { range, text } = message.suggestions![0].fix;
    return code.slice(0, range[0]) + text + code.slice(range[1]);
  };

  it.each(reported)('reports $name', async (entry) => {
    const messages = await lint(entry);
    expect(messages.map((message) => message.messageId)).toEqual(['redundant']);
    expect(messages[0].fix).toBeUndefined();
    const output = applied(source(entry.code), messages[0]);
    expect(output).not.toContain('craftAwait');
    expect(output).toMatch(/return (yield\*|request)/);
  });

  it.each(accepted)('accepts $name', async (entry) => {
    expect(await lint(entry)).toEqual([]);
  });

  it('keeps the import when another call uses it, and follows an alias', async () => {
    const [message] = await lint({ file: 'alias.ts' });
    expect(applied(aliased, message)).toBe(
      aliased.replace('yield* wait(yield* getItem(1))', 'yield* getItem(1)'),
    );
  });

  it('says nothing without type information', async () => {
    const linter = new RuleLinter({
      plugins: { 'craft-ts': plugin },
      rules: { 'craft-ts/no-redundant-craft-await': 'error' },
    });
    const [result] = linter.lintText(source(reported[0].code));
    expect(result.messages).toEqual([]);
  });
});
