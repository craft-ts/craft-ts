// @vitest-environment node
/**
 * The rule that decides whether a style module is shipped as values: the values
 * part on plain objects, the source part on modules held in a map.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path/posix';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  checkSheetSources,
  prebuildSheets,
  prebuildValues,
  watchExports,
  type SheetModuleHost,
  type ValueResult,
} from './prebuild.ts';

// ─── Values ──────────────────────────────────────────────────────────────────

let directory = '';
let evaluated = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'craft-prebuild-'));
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** The exports of the generated code, read back as a browser would. */
const evaluate = async (code: string): Promise<Record<string, unknown>> => {
  const file = join(directory, `module${evaluated++}.mjs`);
  await writeFile(file, code);
  const loaded = { ...createRequire(import.meta.url)(file) };
  // `require` adds this marker to a module that has a default export.
  delete loaded['__esModule'];
  return loaded;
};

const one = (exports: Record<string, unknown>): ValueResult | undefined =>
  prebuildValues([{ file: '/a.style.ts', exports }]).get('/a.style.ts');

const refusalsOf = (result: unknown): readonly string[] =>
  typeof result === 'object' && result !== null && 'refusals' in result
    ? (result.refusals as readonly string[])
    : [];

const codeOf = (result: unknown): string =>
  typeof result === 'object' && result !== null && 'code' in result
    ? String(result.code)
    : '';

const roundTrip = async (exports: Record<string, unknown>): Promise<void> => {
  const code = codeOf(one(exports));
  expect(code).not.toBe('');
  expect(await evaluate(code)).toStrictEqual(exports);
};

describe('prebuildValues', () => {
  it('writes out strings, booleans, null, numbers, arrays and objects', async () => {
    await roundTrip({
      sheet: { root: 'a b', on: true, off: null, n: -1.5, zero: 0 },
      list: [['x'], [], {}],
      text: 'plain',
    });
  });

  it('keeps a default export, U+2028 and names that are not identifiers', async () => {
    await roundTrip({
      default: { root: 'a' },
      separators: 'a\u2028b\u2029c</script>',
      'not an identifier': 1,
      class: 2,
      __craft0: 3,
    });
  });

  it('writes an empty module for a sheet that exports nothing', async () => {
    expect(one({})).toEqual({ code: 'export {};\n' });
    await roundTrip({});
  });

  const getter = Object.defineProperty({}, 'a', {
    enumerable: true,
    configurable: true,
    get: () => 1,
  });
  const cycle: Record<string, unknown> = {};
  cycle['self'] = cycle;
  const extra = Object.assign([1], { extra: true });

  it.each([
    ['a function', () => 1, 'a function'],
    ['a nested function, as a CSS variable has', { or: () => 1 }, 'at .or'],
    ['undefined', { a: undefined }, 'undefined'],
    ['NaN', Number.NaN, 'NaN'],
    ['Infinity', Number.POSITIVE_INFINITY, 'Infinity'],
    ['-0', -0, '-0'],
    ['a symbol', Symbol('s'), 'a symbol'],
    ['a symbol key', { [Symbol('s')]: 1 }, 'a symbol key'],
    ['a bigint', 1n, 'a bigint'],
    ['an accessor', getter, "an accessor 'a'"],
    [
      'a hidden property',
      Object.defineProperty({}, 'a', {
        value: 1,
        writable: true,
        configurable: true,
      }),
      "a hidden property 'a'",
    ],
    ['a frozen object', Object.freeze({ a: 1 }), 'a frozen or sealed object'],
    ['a cycle', cycle, 'a cycle'],
    ['a class instance', new (class A {})(), 'a special prototype'],
    ['a Set', new Set(), 'a special prototype'],
    ['a null prototype', Object.create(null), 'a special prototype'],
    ['a __proto__ key', JSON.parse('{"__proto__": 1}'), "a '__proto__' key"],
    ['a sparse array', new Array(2), 'a sparse array'],
    ['an array with a property', extra, "an extra property 'extra'"],
  ])('refuses %s', (_label, value, reason) => {
    const refusals = refusalsOf(one({ bad: value }));
    expect(refusals.join('\n')).toContain(reason);
    expect(refusals.join('\n')).toContain("export 'bad'");
  });

  it('refuses an object two exports share', () => {
    const shared = { a: 1 };
    expect(refusalsOf(one({ a: shared, b: { inner: shared } }))).toEqual([
      "export 'a' shares an object with export 'b'",
      "export 'b' shares an object with export 'a'",
    ]);
    expect(refusalsOf(one({ a: shared, default: shared }))).toHaveLength(2);
  });

  it('refuses an object reached twice inside one export', () => {
    const shared = ['x'];
    expect(refusalsOf(one({ a: [shared, shared] }))).toEqual([
      "export 'a' reaches the same object twice",
    ]);
  });

  it('refuses both sheets that share an object, whatever their order', () => {
    const shared = { a: 1 };
    const sheets = [
      { file: '/a.style.ts', exports: { one: shared } },
      { file: '/b.style.ts', exports: { two: { shared } } },
      { file: '/c.style.ts', exports: { three: 'c' } },
    ];
    const result = prebuildValues(sheets);
    expect(prebuildValues([...sheets].reverse())).toEqual(result);
    expect(refusalsOf(result.get('/a.style.ts'))).toEqual([
      "export 'one' shares an object with export 'two' of /b.style.ts",
    ]);
    expect(refusalsOf(result.get('/b.style.ts'))).toEqual([
      "export 'two' shares an object with export 'one' of /a.style.ts",
    ]);
    expect(result.get('/c.style.ts')).toHaveProperty('code');
  });
});

// ─── Source ──────────────────────────────────────────────────────────────────

const host = (files: Record<string, string>): SheetModuleHost => ({
  resolve: async (specifier, importer) => {
    const id = specifier.startsWith('.')
      ? join(dirname(importer), specifier)
      : `/packages/${specifier}.ts`;
    return id in files ? id : undefined;
  },
  read: async (id) => files[id] ?? '',
});

const check = async (
  source: string,
  others: Record<string, string> = {},
): Promise<readonly string[]> => {
  const files = { '/app/a.style.ts': source, ...others };
  const result = await checkSheetSources(['/app/a.style.ts'], host(files));
  return result.get('/app/a.style.ts') ?? [];
};

describe('watchExports', () => {
  const CHANGED = 'are changed by another module';
  const cycle: { self?: unknown; list: number[] } = { list: [1] };
  cycle.self = cycle;
  const key = { id: 1 };

  it.each<[string, Record<string, unknown>, (exports: any) => void]>([
    ['a longer array', { a: [1] }, ({ a }) => a.push(2)],
    ['a value of the same array', { a: [1, 2] }, ({ a }) => (a[1] = 3)],
    ['the order of an array', { a: [1, 2] }, ({ a }) => a.reverse()],
    ['a nested object', { a: { b: { c: 1 } } }, ({ a }) => (a.b.c = 2)],
    ['an equal copy', { a: { b: {} } }, ({ a }) => (a.b = {})],
    ['a renamed key', { a: { b: 1 } }, ({ a }) => (delete a.b, (a.c = 1))],
    ['a Map value', { a: new Map([['k', 1]]) }, ({ a }) => a.set('k', 2)],
    ['a Map key', { a: new Map([[key, 1]]) }, () => (key.id = 2)],
    [
      'inside a Map',
      { a: new Map([['k', [1]]]) },
      ({ a }) => (a.get('k')[0] = 2),
    ],
    [
      'a Set of the same size',
      { a: new Set([1, 2]) },
      ({ a }) => (a.delete(1), a.add(3)),
    ],
    ['inside a Set', { a: new Set([cycle.list]) }, () => (cycle.list[0] = 5)],
    ['inside a cycle', { a: cycle }, () => (cycle.list[0] = 6)],
    ['a property of a function', { a: () => 1 }, ({ a }) => (a.x = 1)],
    ['the export itself', { a: 1 }, (exports) => (exports.a = 2)],
  ])('sees %s', (_name, exports, change) => {
    const doubt = watchExports(exports);
    expect(doubt()).toBeUndefined();
    change(exports);
    expect(doubt()).toBe(CHANGED);
  });

  it('never calls an accessor, and trusts nothing that has one', () => {
    let calls = 0;
    const deep = {
      b: [
        {
          get c() {
            return (calls += 1);
          },
        },
      ],
    };
    expect(watchExports({ a: deep })()).toContain('accessor');

    const later: Record<string, unknown> = {};
    const doubt = watchExports({ later });
    Object.defineProperty(later, 'c', { get: () => (calls += 1) });
    expect(doubt()).toBe(CHANGED);
    expect(calls).toBe(0);
  });

  it('refuses every sheet that reaches an untrusted module', async () => {
    const files = {
      '/app/a.style.ts': "import './b.style.ts';",
      '/app/b.style.ts': "import './c.style.ts';",
      '/app/c.style.ts': '',
      '/app/d.style.ts': '',
    };
    const result = await checkSheetSources(Object.keys(files), host(files), {
      unstable: new Map([['/app/c.style.ts', 'hold an accessor']]),
    });
    expect(result.get('/app/a.style.ts')).toEqual([
      'imports /app/c.style.ts, whose exports hold an accessor',
    ]);
    expect(result.get('/app/b.style.ts')).toHaveLength(1);
    expect(result.get('/app/c.style.ts')).toEqual([
      'its exports hold an accessor',
    ]);
    expect(result.get('/app/d.style.ts')).toEqual([]);
  });
});

describe('what a sheet may read', () => {
  it.each([
    // the time
    ['export const a = Date.now();', "uses 'Date'"],
    ['export const a = new Date().getHours();', "uses 'Date'"],
    ['export const a = performance.now();', "uses 'performance'"],
    ['export const a = { Date };', "uses 'Date'"],
    // the environment
    ['export const a = process.env.THEME;', "uses 'process'"],
    ['export const a = import.meta.env.DEV;', "uses 'import.meta'"],
    ['export const a = __APP_VERSION__;', "uses '__APP_VERSION__'"],
    ['export const a = require("x");', "uses 'require'"],
    // the browser
    ['export const a = window.innerWidth;', "uses 'window'"],
    ['export const a = typeof document;', "uses 'document'"],
    ['export const a = globalThis.x;', "uses 'globalThis'"],
    ['export const a = navigator.language;', "uses 'navigator'"],
    ['export const a = matchMedia("x").matches;', "uses 'matchMedia'"],
    ['export const a = crypto.randomUUID();', "uses 'crypto'"],
    ['export const a = this;', "uses 'this'"],
    // chance
    ['export const a = Math.random();', "uses 'Math.random'"],
    ['export const a = Math?.random();', "uses 'Math.random'"],
    ["export const a = Math['random']();", "uses 'Math' other than"],
    [
      'const { random } = Math; export const a = random();',
      "uses 'Math' other",
    ],
    ['const m = Math; export const a = m.random();', "uses 'Math' other"],
    ['export const a = { Math };', "uses 'Math' other"],
    // the language
    ['export const a = (1).toLocaleString();', "uses 'toLocaleString'"],
    ['export const a = "a".localeCompare("b");', "uses 'localeCompare'"],
    ['export const a = "A"["toLocaleLowerCase"]();', 'toLocaleLowerCase'],
    ['const { toLocaleString: f } = 1; export const a = f;', 'toLocaleString'],
    ['export const a = Intl.NumberFormat;', "uses 'Intl'"],
    // ways out
    ['export const a = [].constructor;', "uses 'constructor'"],
    ['export const a = []["constructor"];', "uses 'constructor'"],
    ['export const a = Function("return 1")();', "uses 'Function'"],
    ['export const a = eval("1");', "uses 'eval'"],
    // waiting and loading
    ['export const a = await 1;', 'uses a top-level await'],
    ['for await (const x of []) {}', 'uses a top-level await'],
    ['export const a = import("./b.style.ts");', "uses 'import()'"],
    // effects
    ['Object.prototype.x = 1;', "writes to 'Object'"],
    ['Math.x = 1;', "writes to 'Math'"],
    [
      'import { theme } from "@craft-ts/style"; theme.x = 1;',
      "writes to 'theme'",
    ],
    [
      'import { theme } from "@craft-ts/style"; Object.assign(theme, { x: 1 });',
      "writes to 'theme'",
    ],
    ['debugger;', 'DebuggerStatement'],
    // declarations that create no binding
    [
      'declare const Date: { now(): number }; export const a = Date.now();',
      "uses 'Date'",
    ],
    [
      'import type { Date } from "./t"; export const a = Date.now();',
      "uses 'Date'",
    ],
    // what the walk does not know
    ['namespace N { export const a = 1 }', 'TSModuleDeclaration'],
    ['export const a = <b />;', 'cannot be parsed'],
  ])('refuses %s', async (source, reason) => {
    expect((await check(source)).join('\n')).toContain(reason);
  });

  it.each([
    'export const a = { Date: 1, window: "x" }; export const b = a.Date;',
    'const window = { x: 1 }; export const a = window.x;',
    'export const a = (window: number) => window + 1;',
    'export const a = ({ window, ...process }: any) => [window, process];',
    'export const a = ([Date = 1, ...navigator]: any) => [Date, navigator];',
    'export function a() { return document(); function document() { return 1; } }',
    'export function a() { if (true) { var window = 1; } return window; }',
    'try {} catch (window) { window; } try {} catch ({ Date }) { Date; }',
    '{ const window = 1; window; }',
    'for (const window of [1]) window; for (let Date = 0; Date < 1; Date++) Date;',
    'switch (1) { case 1: const window = 1; break; default: window; }',
    'export class window { m() { return window; } }',
    'export const a = class Date { m() { return Date; } };',
    'export const a = function performance() { return performance; };',
    'export enum E { window = 1, other = window }',
    'export class C { #x = 1; static y; constructor() {} static { var z = 1; z; } }',
    'export const a: Date | null = null; export type B = typeof window;',
    'interface W { w: Window } export const a = {} as W satisfies W;',
    'interface W {} export { W }; export default 1;',
    'export const a = Math.round(1.4) + Math.PI;',
    'export const a = `url("data:image/svg+xml,${encodeURIComponent("<svg/>")}")`;',
    'export const a = async () => { await 1; };',
    'export const a = Object.keys({}).map((k) => `${k}`);',
    'export const a = Object.assign({}, { x: 1 });',
    'const o: any = {}; o.x = 1; let n = 0; n++; [n, o.y] = [1, 2]; export const a = n;',
    'label: for (;;) { break label; }',
  ])('accepts %s', async (source) => {
    expect(await check(source)).toEqual([]);
  });

  it.each([
    'export const a = () => window; { const window = 1; }',
    'export function a(x = window) { var window = 1; return x; }',
    '{ const window = 1; } export const a = window;',
    'try {} catch (window) {} export const a = window;',
    'for (const window of [1]) {} export const a = window;',
    'export const a = class window {}; export const b = window;',
    'export function a() { var window = 1; } export const b = window;',
  ])('does not let an inner name leak: %s', async (source) => {
    expect((await check(source)).join('\n')).toContain("uses 'window'");
  });

  it('names the line', async () => {
    expect(await check('const a = 1;\nexport const b = window;')).toEqual([
      "uses 'window', which is not allowed at build time (line 2)",
    ]);
  });
});

describe('what a sheet may import', () => {
  const sheet = 'export const b = 1;';

  it('accepts the engine, other sheets and */style entries, and stops there', async () => {
    expect(
      await check(
        `import { craftStyles } from '@craft-ts/style';
         import { b } from './b.style.ts';
         import { c } from '@scope/ui/style';
         import type { T } from './types.ts';
         import { type U } from './types.ts';
         export * from './b.style.ts';`,
        {
          '/app/b.style.ts': sheet,
          '/packages/@scope/ui/style.ts': "export * from './c.style.ts';",
          '/packages/@scope/ui/c.style.ts': sheet,
        },
      ),
    ).toEqual([]);
  });

  it('applies the list to a */style entry too', async () => {
    const refusals = await check("import { c } from '@scope/ui/style';", {
      '/packages/@scope/ui/style.ts': 'export const c = window;',
    });
    expect(refusals.join()).toContain(
      "imports refused module /packages/@scope/ui/style.ts: uses 'window'",
    );
  });

  it.each([
    ["import { x } from './b.ts';", "imports './b.ts'"],
    ["import './b.ts';", "imports './b.ts'"],
    ["export { x } from './b.ts';", "imports './b.ts'"],
    ["export * from './b.ts';", "imports './b.ts'"],
    ["import { x } from './missing.style.ts';", "cannot resolve './missing"],
  ])('refuses %s', async (source, reason) => {
    const refusals = await check(source, { '/app/b.ts': sheet });
    expect(refusals.join('\n')).toContain(reason);
  });

  it.each([
    ["import { registeredAtoms } from '@craft-ts/style';", 'registeredAtoms'],
    [
      "import { registeredVars as v } from '@craft-ts/style';",
      'registeredVars',
    ],
    ["import { classKeyOf } from '@craft-ts/style';", 'classKeyOf'],
    ["import { resetStyleRegistry } from '@craft-ts/style';", 'resetStyleReg'],
    ["import { ɵx } from '@craft-ts/style';", 'ɵx'],
    ["import * as style from '@craft-ts/style';", '*'],
    ["export { registeredFonts as f } from '@craft-ts/style';", 'registeredF'],
    ["export * from '@craft-ts/style';", '*'],
  ])('refuses the registry of the engine: %s', async (source, name) => {
    const refusals = await check(source);
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toContain(`takes '${name}`);
  });

  it('ignores a type that has the name of a registry reader', async () => {
    const source = "import { type registeredAtoms } from '@craft-ts/style';";
    expect(await check(source)).toEqual([]);
  });

  it.each([
    ["import './b.style.ts';", "export * from './c.style.ts';"],
    ["export * from './b.style.ts';", "import './c.style.ts';"],
  ])(
    'applies the same list one and two levels down (%s)',
    async (first, second) => {
      const bad = 'export const x = window;';
      expect((await check(first, { '/app/b.style.ts': bad })).join()).toContain(
        "imports refused module /app/b.style.ts: uses 'window'",
      );
      expect(
        (
          await check(first, {
            '/app/b.style.ts': second,
            '/app/c.style.ts': bad,
          })
        ).join(),
      ).toContain("imports refused module /app/c.style.ts: uses 'window'");
    },
  );

  it('ends on a cycle, and every module of it inherits the refusal', async () => {
    const files = {
      '/app/a.style.ts': "import './b.style.ts';",
      '/app/b.style.ts': "import './a.style.ts'; export const x = window;",
    };
    const result = await checkSheetSources(Object.keys(files), host(files));
    expect(result.get('/app/a.style.ts')?.join()).toContain('/app/b.style.ts');
    expect(result.get('/app/b.style.ts')).toHaveLength(1);
  });
});

describe('prebuildSheets', () => {
  it('tells a refusal for values from a refusal for the source', async () => {
    const files = {
      '/app/a.style.ts': '',
      '/app/b.style.ts': '',
      '/app/c.style.ts': 'window;',
    };
    const result = await prebuildSheets(
      [
        { file: '/app/a.style.ts', exports: { a: 'x' } },
        { file: '/app/b.style.ts', exports: { b: () => 1 } },
        { file: '/app/c.style.ts', exports: { c: () => 1 } },
      ],
      host(files),
    );
    expect(result.get('/app/a.style.ts')).toEqual({
      code: 'export const a = "x";\n',
    });
    expect(result.get('/app/b.style.ts')).toMatchObject({ cause: 'values' });
    expect(result.get('/app/c.style.ts')).toMatchObject({ cause: 'source' });
    expect(refusalsOf(result.get('/app/c.style.ts'))).toHaveLength(2);
  });
});
