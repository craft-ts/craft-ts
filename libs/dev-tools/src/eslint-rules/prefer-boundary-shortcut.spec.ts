import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./prefer-boundary-shortcut.cjs');
const recommended = require('./recommended-config.cjs');
const pluginConfigs = require('./index.cjs').configs;

const imports = `import { CraftRandomRuntime, CraftTemporalRuntime, LocalStorage, LocalStorageService, Console, ConsoleService } from '@craft-ts/core';\n`;

describe('prefer-boundary-shortcut', () => {
  describe('does not report when the shortcut is not equivalent', () => {
    const valid: Record<string, string> = {
      'a second call on the handle': `
        function* f() {
          const random = yield* CraftRandomRuntime();
          return [random.next(), random.next()];
        }`,
      'a call and a member that is not shortcut': `
        function* f() {
          const temporal = yield* CraftTemporalRuntime();
          temporal.schedule(() => undefined, temporal.now());
        }`,
      'the handle passed to another function': `
        function* f() {
          const random = yield* CraftRandomRuntime();
          return use(random);
        }`,
      'the handle captured by a closure': `
        function* f() {
          const random = yield* CraftRandomRuntime();
          return () => random.next();
        }`,
      'the handle captured by a nested generator': `
        function* f() {
          const random = yield* CraftRandomRuntime();
          return function* () { return random.next(); };
        }`,
      'the handle used in a loop body': `
        function* f(items: number[]) {
          const random = yield* CraftRandomRuntime();
          for (const item of items) item + random.next();
        }`,
      'a method without a shortcut': `
        function* f() {
          const temporal = yield* CraftTemporalRuntime();
          return temporal.schedule(() => undefined, 10);
        }`,
      'a method reference that is not called': `
        function* f() {
          const random = yield* CraftRandomRuntime();
          return random.next;
        }`,
      'a destructured handle': `
        function* f() {
          const { next } = yield* CraftRandomRuntime();
          return next();
        }`,
      'a let handle': `
        function* f() {
          let random = yield* CraftRandomRuntime();
          return random.next();
        }`,
      'a handle never used': `
        function* f() {
          const random = yield* CraftRandomRuntime();
        }`,
      'a handle with a second declarator': `
        function* f() {
          const random = yield* CraftRandomRuntime(), other = 1;
          return random.next() + other;
        }`,
      'an optional call': `
        function* f() {
          const random = yield* CraftRandomRuntime();
          return random?.next();
        }`,
      'an already short form': `
        function* f() {
          return yield* CraftRandomRuntime.next();
        }`,
      'a resolver shadowed by a local binding': `
        function* f() {
          const CraftRandomRuntime = function* () { return { next: () => 1 }; };
          const random = yield* CraftRandomRuntime();
          return random.next();
        }`,
      'a resolver with arguments': `
        function* f() {
          return (yield* CraftRandomRuntime(1)).next();
        }`,
      'a function that is not a generator': `
        const f = () => {
          const random = CraftRandomRuntime();
          return random.next();
        };`,
      'Console.log, which adds call-site metadata': `
        function* f() {
          const consoleService = yield* ConsoleService();
          consoleService.log('hello');
        }`,
    };

    for (const [name, source] of Object.entries(valid)) {
      it(name, async () => {
        const [result] = await run(source);
        expect(result.messages).toEqual([]);
        expect(result.output).toBeUndefined();
      });
    }
  });

  describe('reports and fixes the single-use handle', () => {
    it('migrates the nested call of a function argument', async () => {
      const [result] = await run(`
function* f(latency: (value: number) => number) {
  const random = yield* CraftRandomRuntime();
  yield* craftSleep(latency(random.next()));
}`);

      expect(
        await reportCount(`
function* f(latency: (value: number) => number) {
  const random = yield* CraftRandomRuntime();
  yield* craftSleep(latency(random.next()));
}`),
      ).toBe(1);
      expect(result.output).toBe(`${imports}
function* f(latency: (value: number) => number) {
  yield* craftSleep(latency(yield* CraftRandomRuntime.next()));
}`);
    });

    it('keeps the evaluation order of the arguments', async () => {
      const [result] = await run(`
function* f() {
  const temporal = yield* CraftTemporalRuntime();
  return compute(first(), temporal.now(), second());
}`);

      expect(result.output).toBe(`${imports}
function* f() {
  return compute(first(), yield* CraftTemporalRuntime.now(), second());
}`);
    });

    it('wraps the shortcut where yield* would not parse bare', async () => {
      const [result] = await run(`
function* f() {
  const random = yield* CraftRandomRuntime();
  return 2 * random.next() + random.next().toFixed(1).length;
}`);
      // A second read: nothing is reported.
      expect(result.messages).toEqual([]);

      const [binary] = await run(`
function* f() {
  const random = yield* CraftRandomRuntime();
  return 2 * random.next();
}`);
      expect(binary.output).toBe(`${imports}
function* f() {
  return 2 * (yield* CraftRandomRuntime.next());
}`);

      const [member] = await run(`
function* f() {
  const random = yield* CraftRandomRuntime();
  return random.uuid().toUpperCase();
}`);
      expect(member.output).toBe(`${imports}
function* f() {
  return (yield* CraftRandomRuntime.uuid()).toUpperCase();
}`);
    });

    it('migrates the inline parenthesised resolution', async () => {
      const [result] = await run(`
function* f(days: number) {
  const cutoff = (yield* CraftTemporalRuntime()).dateNow() - days * 1000;
  return cutoff;
}`);

      expect(
        await reportCount(`
function* f(days: number) {
  const cutoff = (yield* CraftTemporalRuntime()).dateNow() - days * 1000;
  return cutoff;
}`),
      ).toBe(1);
      expect(result.output).toBe(`${imports}
function* f(days: number) {
  const cutoff = (yield* CraftTemporalRuntime.dateNow()) - days * 1000;
  return cutoff;
}`);
    });

    it('migrates a storage service handle when the DSL is imported', async () => {
      const [result] = await run(`
function* f() {
  const storage = yield* LocalStorageService();
  return storage.getItem('token');
}`);

      expect(result.output).toBe(`${imports}
function* f() {
  return yield* LocalStorage.getItem('token');
}`);
    });

    it('reports without fixing when the shortcut name is not imported', async () => {
      const [result] = await run(
        `
function* f() {
  const storage = yield* LocalStorageService();
  return storage.getItem('token');
}`,
        "import { LocalStorageService } from '@craft-ts/core';\n",
      );

      expect(result.messages).toHaveLength(1);
      expect(result.output).toBeUndefined();
    });

    it('is stable: a second pass changes nothing and lint is clean', async () => {
      const [first] = await run(`
function* f() {
  const random = yield* CraftRandomRuntime();
  const temporal = yield* CraftTemporalRuntime();
  return 2 * random.next() + temporal.now();
}`);
      expect(first.output).toBeDefined();

      const eslint = createEslint(true);
      const [second] = await eslint.lintText(first.output as string, {
        filePath: 'fixture.ts',
      });
      expect(second.messages).toEqual([]);
      expect(second.output).toBeUndefined();
    });
  });

  describe('boundary list', () => {
    const core = (file: string) =>
      readFileSync(join(__dirname, '../../../core/src/lib', file), 'utf8');

    it('matches the homonymous shortcuts declared by libs/core', () => {
      const expected = new Map<string, Set<string>>();

      // `*name()` members of the Object.assign shortcut of each runtime.
      for (const [file, boundary] of [
        ['craft-random-runtime.ts', 'CraftRandomRuntime'],
        ['temporal-runtime.ts', 'CraftTemporalRuntime'],
      ] as const) {
        const body = core(file).split(`export const ${boundary} = `)[1];
        const assign = body.slice(0, body.indexOf('\n});'));
        expected.set(
          boundary,
          new Set([...assign.matchAll(/^ {2}\*(\w+)\(\)/gm)].map((m) => m[1])),
        );
      }

      // `key: callX('key')` entries of each browser DSL, keyed by its service.
      const browser = core('browser-boundaries.ts');
      const serviceOf = new Map(
        [
          ...browser.matchAll(
            /const (call\w+) = createBoundaryCall<[^>]*?typeof (\w+)\s*>/g,
          ),
        ].map((m) => [m[1], m[2]]),
      );
      const dsls = [
        ...browser.matchAll(
          /export const (\w+): BrowserBoundaryDsl<[\s\S]*?> = \{([\s\S]*?)\n\};/g,
        ),
      ];
      const dslNames = new Map<string, string>();
      for (const [, dsl, body] of dsls) {
        for (const [, key, caller, arg] of body.matchAll(
          /(\w+): (call\w+)\('(\w+)'\)/g,
        )) {
          if (key !== arg) continue;
          const service = serviceOf.get(caller) as string;
          dslNames.set(service, dsl);
          expected.set(service, (expected.get(service) ?? new Set()).add(key));
        }
      }

      const actual = new Map<string, Set<string>>(
        [...rule.boundaryShortcuts].map(([resolver, entry]) => [
          resolver,
          new Set<string>(entry.methods),
        ]),
      );

      // Console.log & co. are built by createConsoleCall, not callRawConsole:
      // they are not homonymous shortcuts, so `expected` lacks them too.
      expect(
        Object.fromEntries([...actual].map(([k, v]) => [k, [...v].sort()])),
      ).toEqual(
        Object.fromEntries([...expected].map(([k, v]) => [k, [...v].sort()])),
      );
      for (const [service, dsl] of dslNames) {
        expect(rule.boundaryShortcuts.get(service).boundary).toBe(dsl);
      }
    });
  });

  it('is enabled at error by the recommended preset', () => {
    expect(recommended['craft-ts/prefer-boundary-shortcut']).toBe('error');
    expect(
      pluginConfigs.recommended.rules['craft-ts/prefer-boundary-shortcut'],
    ).toBe('error');
  });
});

function createEslint(fix: boolean): ESLint {
  return new ESLint({
    overrideConfigFile: true,
    fix,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        },
        plugins: { local: { rules: { shortcut: rule as never } } },
        rules: { 'local/shortcut': 'error' },
      },
    ],
  });
}

async function run(source: string, header = imports) {
  return createEslint(true).lintText(`${header}${source}`, {
    filePath: 'fixture.ts',
  });
}

async function reportCount(source: string): Promise<number> {
  const [result] = await createEslint(false).lintText(`${imports}${source}`, {
    filePath: 'fixture.ts',
  });
  return result.messages.length;
}
