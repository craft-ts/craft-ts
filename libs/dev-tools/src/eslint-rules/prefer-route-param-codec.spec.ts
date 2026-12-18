import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const plugin = createRequire(import.meta.url)('./index.cjs');
const rule = 'craft-ts/prefer-route-param-codec';

const lint = (code: string, cwd?: string) =>
  new Linter({ cwd }).verify(
    code,
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tsParser,
        parserOptions: cwd
          ? {
              project: './tsconfig.json',
              tsconfigRootDir: cwd,
              // Under `CI=true` typescript-estree assumes a single run and
              // builds the program once: this spec rewrites `feature.ts`
              // between lints, so each lint needs the program of its own file.
              disallowAutomaticSingleRunInference: true,
            }
          : {},
      },
      plugins: { 'craft-ts': plugin },
      rules: { [rule]: 'error' },
    },
    { filename: 'feature.ts' },
  );

const header = `
  import {
    abstract,
    craftService,
    pathParams,
    query,
    queryParams,
    state,
    type PathParamsRefOf,
  } from '@craft-ts/core';

  const userIdPathParam = pathParams('userId');
  const pagePathParam = pathParams('page', {
    codec: {
      decode: (raw: string) => Number(raw),
      encode: (page: number) => String(page),
    },
  });
  const { UserIdPathParams } = craftService(
    { name: 'UserIdPathParams', providedIn: 'abstract' },
    abstract<PathParamsRefOf<typeof userIdPathParam>>(),
  );
  const { PagePathParams } = craftService(
    { name: 'PagePathParams', providedIn: 'abstract' },
    abstract<PathParamsRefOf<typeof pagePathParam>>(),
  );

  const contactsQueryParams = function* () {
    return yield* queryParams('contacts', {
      state: {
        sort: {
          fallbackValue: 'asc',
          codec: {
            decode: (raw: string) => raw,
            encode: (value: string) => value,
          },
        },
        page: {
          fallbackValue: 1,
          codec: {
            decode: (raw: string) => Number(raw),
            encode: (page: number) => String(page),
          },
        },
      },
    });
  };
  type ContactsQueryParamsRef =
    ReturnType<typeof contactsQueryParams> extends Generator<
      infer _Yielded,
      infer Ref,
      infer _Next
    >
      ? Ref
      : never;
  const { ContactsQueryParams } = craftService(
    { name: 'ContactsQueryParams', providedIn: 'abstract' },
    abstract<ContactsQueryParamsRef>(),
  );
`;

const fixture = (body: string) => `${header}
  export const { Detail } = craftService(
    { name: 'Detail', providedIn: 'toProvide' },
    function* () {
      const userId = yield* UserIdPathParams();
      const page = yield* PagePathParams();
      const address = yield* ContactsQueryParams();
      const local = yield* state('local', '1');
      ${body}
    },
  );
`;

describe('prefer-route-param-codec', () => {
  let cwd: string;

  beforeAll(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'craft-route-param-codec-'));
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
  });

  afterAll(async () => {
    await rm(cwd, { force: true, recursive: true });
  });

  const lintFixture = async (body: string) => {
    const code = fixture(body);
    await writeFile(join(cwd, 'feature.ts'), code);
    return lint(code, cwd);
  };

  it.each(['recommended', 'plainFrontend'])('is an error in %s', (preset) => {
    expect(plugin.configs[preset].rules[rule]).toBe('error');
  });

  it.each([
    ['Number', 'Number(yield* userId())'],
    ['parseInt', 'parseInt(yield* userId(), 10)'],
    ['parseFloat', 'parseFloat(yield* userId())'],
    ['Number.parseInt', 'Number.parseInt(yield* userId(), 10)'],
    ['JSON.parse', 'JSON.parse(yield* userId())'],
    ['Boolean', 'Boolean(yield* userId())'],
    ['Number behind ??', "Number((yield* userId()) ?? '0')"],
    ['Number of a non-null read', 'Number((yield* userId())!)'],
  ])(
    'reports %s of a path parameter and points at the pathParams codec',
    async (_label, cast) => {
      const messages = await lintFixture(
        `yield* query('request', {
          params: function* () { return ${cast}; },
          loader: async () => 1,
        });`,
      );

      expect(messages).toEqual([
        expect.objectContaining({ ruleId: rule, messageId: 'castPathParam' }),
      ]);
      expect(messages[0].message).toContain("pathParams('userId', { codec })");
      expect(messages[0].message).toContain('PathParamDecodeError');
      expect(messages[0].message).toContain('handleExceptions');
      expect(messages[0].fix).toBeUndefined();
    },
  );

  it('follows a const bound to the read', async () => {
    expect(
      await lintFixture(
        `yield* query('request', {
          params: function* () {
            const raw = yield* userId();
            return Number(raw);
          },
          loader: async () => 1,
        });`,
      ),
    ).toEqual([expect.objectContaining({ messageId: 'castPathParam' })]);
  });

  it('reports a cast of a query parameter and names its other semantics', async () => {
    const messages = await lintFixture(
      `yield* query('request', {
        params: function* () { return Number(yield* address.sort()); },
        loader: async () => 1,
      });`,
    );

    expect(messages).toEqual([
      expect.objectContaining({ ruleId: rule, messageId: 'castQueryParam' }),
    ]);
    expect(messages[0].message).toContain('codec');
    expect(messages[0].message).toContain('fallbackValue');
    expect(messages[0].message).toContain('exceptions');
    expect(messages[0].message).not.toContain('PathParamDecodeError');
    expect(messages[0].message).not.toContain('handleExceptions');
  });

  it.each([
    ['a parameter its codec already decoded', 'Number(yield* page())'],
    [
      'a query parameter its codec already decoded',
      'Number(yield* address.page())',
    ],
    ['the raw value of a state', 'Number(yield* local())'],
    ['a plain string', "Number('1')"],
    ['an unrelated call', "Number(yield* userId.set('1'))"],
    ['a value that is not a cast', 'String(yield* userId())'],
  ])('leaves %s alone', async (_label, expression) => {
    expect(
      await lintFixture(
        `yield* query('request', {
          params: function* () { return ${expression}; },
          loader: async () => 1,
        });`,
      ),
    ).toEqual([]);
  });

  it('leaves the cast a codec performs on its own input alone', async () => {
    const code = `
      import { pathParams } from '@craft-ts/core';
      export const orderId = pathParams('orderId', {
        codec: {
          decode: (raw: string) => Number(raw),
          encode: (value: number) => String(value),
        },
      });
    `;
    await writeFile(join(cwd, 'feature.ts'), code);
    expect(lint(code, cwd)).toEqual([]);
  });

  it('asks for type information instead of guessing from names', () => {
    expect(lint('Number(yield* userId());')).toEqual([
      expect.objectContaining({ messageId: 'missingTypeInfo' }),
    ]);
  });
});
