// @vitest-environment node
/**
 * What the plugin serves in a production build, proved by small real Vite
 * builds whose output is then executed: the readers of the engine must answer
 * the same with replaced sheets as with their sources.
 */
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import {
  build,
  createLogger,
  createServer,
  transformWithOxc,
  type InlineConfig,
} from 'vite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { craftStyle, type CraftStyleOptions } from './vite.ts';

const ENGINE_SOURCES = join(process.cwd(), 'libs/style/src');
const ENGINE = join(ENGINE_SOURCES, 'index.ts');
const STATES = ['hover', 'focus', 'active'] as const;

/**
 * `plain` imports a sheet that stays, and `computed` one that is replaced. No
 * kept sheet has an `asyncSlot`: it would register the atoms the replaced ones
 * wear, and the registry would answer in place of a missing table.
 */
const SHEETS: Readonly<Record<string, string>> = {
  'src/vars.style.ts': `
import { craftStyles, cssVars, display, interaction, kind, palette, when } from '@craft-ts/style';
export const ink = cssVars('hard', { ink: kind.color(palette.text.strong) });
export const hard = craftStyles('hard', {
  hover: [when(interaction.hover, [display.grid])],
});
`,
  'src/plain.style.ts': `
import { asyncSlot, color, craftStyles, display, interaction, when } from '@craft-ts/style';
import { ink } from './vars.style.ts';
export const plain = craftStyles('plain', {
  root: [color(ink.ink), display.block],
  over: [asyncSlot.overlay],
  hover: [when(interaction.hover, [display.flex])],
});
`,
  'src/base.style.ts': `
import { asyncSlot, craftStyles, display, interaction, when } from '@craft-ts/style';
export const base = craftStyles('base', {
  stack: [asyncSlot.stack],
  focus: [when(interaction.focus, [display.flex])],
  active: [when(interaction.active, [display.grid])],
});
`,
  'src/computed.style.ts': `
import { craftStyles, display } from '@craft-ts/style';
import { base } from './base.style.ts';
export const computed = craftStyles('computed', { root: [display.block] });
export const stacked = () => base.stack;
`,
};

const entry = (sheets: Readonly<Record<string, string>>): string => {
  const files = Object.keys(sheets);
  return [
    `import 'virtual:craft-style.css';`,
    `import { ɵasyncSlotPlacementOfClass, ɵcraftStyleClassesForSelfState } from '@craft-ts/style';`,
    ...files.map(
      (file, index) => `import * as sheet${index} from './${file}';`,
    ),
    `globalThis.__craftFixture = {`,
    `  sheets: [${files.map((_, index) => `sheet${index}`).join(', ')}],`,
    `  placement: ɵasyncSlotPlacementOfClass,`,
    `  states: ɵcraftStyleClassesForSelfState,`,
    `};`,
  ].join('\n');
};

let scratch = '';
let count = 0;
let nodeEnv: string | undefined;

beforeAll(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'craft-prebuilt-')));
});
afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});
// Vite reads "production" from NODE_ENV, which the runner and the terminal set.
beforeEach(() => {
  nodeEnv = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = 'production';
});
afterEach(() => {
  if (nodeEnv === undefined) delete process.env['NODE_ENV'];
  else process.env['NODE_ENV'] = nodeEnv;
});

const write = async (
  root: string,
  files: Readonly<Record<string, string>>,
): Promise<void> => {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), content);
  }
};

const fixture = async (
  files: Readonly<Record<string, string>> = SHEETS,
  main = entry(files),
): Promise<string> => {
  const root = join(scratch, `app${count++}`);
  await write(root, {
    'package.json': '{ "name": "fixture", "type": "module" }',
    'main.ts': main,
    ...files,
  });
  return root;
};

interface Setup {
  readonly plugin?: CraftStyleOptions;
  /** `null` leaves the engine to Node resolution from the application. */
  readonly engine?: string | null;
  readonly config?: InlineConfig;
  readonly logs?: string[];
}

const configOf = (
  root: string,
  { plugin, engine = ENGINE, config = {}, logs = [] }: Setup,
): InlineConfig => {
  const logger = createLogger('silent');
  // Vite logs through the same logger: only the plugin's lines are kept.
  logger.info = (message) => {
    if (message.startsWith('craft-style')) logs.push(message);
  };
  return {
    configFile: false,
    root,
    customLogger: logger,
    logLevel: 'silent',
    resolve: {
      alias: engine === null ? {} : { '@craft-ts/style': engine },
    },
    plugins: [craftStyle(plugin)],
    ...config,
    build: {
      outDir: join(root, `dist${count++}`),
      minify: false,
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: join(root, 'main.ts'),
        output: { entryFileNames: 'app.mjs' },
      },
      ...config.build,
    },
  };
};

interface Built {
  readonly code: string;
  readonly css: string;
  readonly file: string;
  readonly logs: readonly string[];
}

const readOutput = async (
  directory: string,
  logs: readonly string[],
): Promise<Built> => {
  const names = (await readdir(directory, { recursive: true })).sort();
  const read = async (suffix: string) =>
    (
      await Promise.all(
        names
          .filter((name) => name.endsWith(suffix))
          .map((name) => readFile(join(directory, name), 'utf8')),
      )
    ).join('\n');
  return {
    code: await read('js'),
    css: await read('.css'),
    file: join(directory, 'app.mjs'),
    logs,
  };
};

const bundle = async (root: string, setup: Setup = {}): Promise<Built> => {
  const logs: string[] = [];
  const config = configOf(root, { ...setup, logs });
  await build(config);
  return readOutput(config.build?.outDir ?? '', logs);
};

const both = async (
  root: string,
  setup: Setup = {},
): Promise<{ readonly built: Built; readonly source: Built }> => ({
  built: await bundle(root, {
    ...setup,
    plugin: { ...setup.plugin, prebuild: { report: true } },
  }),
  source: await bundle(root, {
    ...setup,
    plugin: { ...setup.plugin, prebuild: false },
  }),
});

interface Fixture {
  readonly sheets: readonly Readonly<Record<string, unknown>>[];
  placement(className: string): 'over' | 'replace' | undefined;
  states(state: (typeof STATES)[number]): ReadonlySet<string>;
}

const strings = (value: unknown): readonly string[] => {
  if (typeof value === 'string') return value.split(' ');
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(strings);
};

/** What the engine answers, in the built bundle, about every exported class. */
const answers = (built: Built) => {
  createRequire(import.meta.url)(built.file);
  const loaded: Fixture = Reflect.get(globalThis, '__craftFixture');
  Reflect.deleteProperty(globalThis, '__craftFixture');
  const theirs: unknown = Reflect.get(globalThis, '__craftTheirs');
  Reflect.deleteProperty(globalThis, '__craftTheirs');
  const classes = [...new Set(loaded.sheets.flatMap(strings))].sort();
  return {
    /** What a dependency's own copy of the engine said of its own class. */
    theirs,
    placements: classes.flatMap((name) => {
      const placement = loaded.placement(name);
      return placement ? [`${name} ${placement}`] : [];
    }),
    states: STATES.flatMap((state) =>
      classes
        .filter((name) => loaded.states(state).has(name))
        .map((name) => `${state} ${name}`),
    ),
  };
};

const replacedIn = (logs: readonly string[]): readonly string[] =>
  logs
    .join('\n')
    .split('\n')
    .flatMap((line) => /^ {2}replaced (.+)$/.exec(line)?.[1] ?? []);

/** The reference reads the registry: it must have something to say. */
const expectSameAnswers = (built: Built, source: Built) => {
  const reference = answers(source);
  expect(reference.placements.some((line) => line.endsWith(' over'))).toBe(
    true,
  );
  expect(reference.placements.some((line) => line.endsWith(' replace'))).toBe(
    true,
  );
  for (const state of STATES) {
    expect(reference.states.some((line) => line.startsWith(state))).toBe(true);
  }
  const served = answers(built);
  expect(served.placements).toEqual(reference.placements);
  expect(served.states).toEqual(reference.states);
  return { reference, served };
};

describe('a client production build', () => {
  let built: Built;
  let source: Built;

  beforeAll(async () => {
    process.env['NODE_ENV'] = 'production';
    ({ built, source } = await both(await fixture()));
  }, 60_000);

  it('replaces the data sheets, whichever side imports the other', () => {
    expect(replacedIn(built.logs)).toEqual([
      'src/base.style.ts',
      'src/plain.style.ts',
    ]);
    // A replaced sheet registers nothing; a kept one still does.
    expect(built.code).not.toContain('craftStyles("plain"');
    expect(built.code).not.toContain('craftStyles("base"');
    expect(built.code).toContain('craftStyles("computed"');
    expect(built.code).toContain('craftStyles("hard"');
    expect(source.code).toContain('craftStyles("plain"');
  });

  it('answers from the tables what the registry would have answered', () => {
    expectSameAnswers(built, source);
  });

  it('emits the same stylesheet, byte for byte', () => {
    expect(source.css).toContain('@layer craft.reset');
    expect(Buffer.from(built.css).equals(Buffer.from(source.css))).toBe(true);
  });

  it('reports every module with its reason', () => {
    expect(built.logs).toHaveLength(1);
    const [report = ''] = built.logs;
    expect(report.split('\n')[0]).toBe(
      'craft-style: prebuild replaced 2 style module(s), kept 2',
    );
    expect(report).toMatch(/ {2}kept src\/computed\.style\.ts: .*stacked/);
    expect(report).toMatch(/ {2}kept src\/vars\.style\.ts: .*ink/);
  });

  it('says nothing when switched off', () => {
    expect(source.logs).toEqual([]);
  });

  it('keeps the reasons of one module short, with paths from the root', async () => {
    const root = await fixture({
      ...SHEETS,
      'src/many.style.ts': `
import { ink } from './vars.style.ts';
export const [a, b, c, d, e] = Array.from({ length: 5 }, () => () => 1);
export const same = ink;
`,
    });
    const { logs } = await bundle(root, {
      plugin: { prebuild: { report: true } },
    });

    expect(logs.join()).toMatch(
      / {2}kept src\/many\.style\.ts: ([^;]+; ){3}and 4 more/,
    );
    expect(logs.join()).not.toContain(root);
  }, 60_000);
});

describe('the summary', () => {
  it('is one line by default', async () => {
    const { logs } = await bundle(await fixture());

    expect(logs).toEqual([
      'craft-style: prebuild replaced 2 style module(s), kept 2',
    ]);
  }, 60_000);
});

describe('a sheet the build loads but did not evaluate', () => {
  it('stays, and is reported', async () => {
    const root = await fixture({
      'skipped/late.style.ts': `
import { craftStyles, display } from '@craft-ts/style';
export const late = craftStyles('late', { root: [display.block] });
`,
    });

    const built = await bundle(root, {
      plugin: { ignore: ['skipped'], prebuild: { report: true } },
    });

    expect(built.logs.join()).toContain(
      'kept skipped/late.style.ts: is not among the evaluated style modules',
    );
    expect(built.code).toContain('craftStyles("late"');
  }, 60_000);
});

describe('the side effects of a kept module', () => {
  it('lets an unused one go only when its values were the sole reason', async () => {
    const sheets = {
      'src/values.style.ts': `
import { craftStyles, display } from '@craft-ts/style';
export const a = craftStyles('unusedValues', { root: [display.block] });
export const fn = () => a;
`,
      'src/source.style.ts': `
import { craftStyles, display } from '@craft-ts/style';
export const b = craftStyles('unusedSource', { root: [display.block] });
export const at = () => Date.now();
`,
    };
    const root = await fixture(
      sheets,
      `import 'virtual:craft-style.css';
import './src/values.style.ts';
import './src/source.style.ts';
`,
    );
    // As a published package declares its sheets.
    await write(root, {
      'package.json':
        '{ "name": "fixture", "type": "module", "sideEffects": ["*.style.ts"] }',
    });

    const { built, source } = await both(root);

    expect(source.code).toContain('unusedValues');
    expect(built.code).not.toContain('unusedValues');
    expect(built.code).toContain('unusedSource');
    expect(built.css).toBe(source.css);
  }, 60_000);
});

describe('a sheet that changes what it imports, by a detour', () => {
  /** What the page would show: the classes of each entry, in order. */
  const shown = async (
    files: Readonly<Record<string, string>>,
  ): Promise<{ built: unknown; source: unknown; report: string }> => {
    const root = await fixture(
      files,
      `import 'virtual:craft-style.css';
${Object.keys(files)
  .map((file, index) => `import * as sheet${index} from './${file}';`)
  .join('\n')}
import { shown } from './src/list.style.ts';
globalThis.__craftSheets = [${Object.keys(files).map((_, index) => `sheet${index}`)}];
globalThis.__craftShown = JSON.stringify(shown);
`,
    );
    const { built, source } = await both(root);
    const run = (bundled: Built): unknown => {
      createRequire(import.meta.url)(bundled.file);
      const value: unknown = Reflect.get(globalThis, '__craftShown');
      Reflect.deleteProperty(globalThis, '__craftShown');
      return value;
    };
    return {
      built: run(built),
      source: run(source),
      report: built.logs.join(),
    };
  };
  const list = (more = '') => `
import { craftStyles, display } from '@craft-ts/style';
export const list = craftStyles('list', { root: [display.block] });
export const shown = ['first'];
${more}`;
  const extra = (more = '') => `
import { shown } from './list.style.ts';
shown.push('second');
export const extra = 1;
${more}`;

  it.each([
    [
      'the changed module stays, the other would be replaced: a lost change',
      list('export const kept = () => 1;'),
      extra(),
    ],
    [
      'the changed module would be replaced, the other stays: a double change',
      list(),
      extra('export const kept = () => 1;'),
    ],
  ])(
    '%s',
    async (_name, changed, changer) => {
      const { built, source, report } = await shown({
        'src/list.style.ts': changed,
        'src/extra.style.ts': changer,
      });

      expect(source).toBe('["first","second"]');
      expect(built).toBe(source);
      expect(report).toContain('replaced 0 style module(s), kept 2');
      expect(report).toContain('its exports are changed by another module');
      expect(report).toContain('list.style.ts, whose exports are changed');
    },
    60_000,
  );

  it('through a third module: every sheet on the way stays', async () => {
    const { built, source, report } = await shown({
      'src/list.style.ts': list(),
      'src/b.style.ts': `export { shown as viaB } from './list.style.ts';`,
      'src/extra.style.ts': `
import { viaB } from './b.style.ts';
viaB.push('second');
export const extra = 1;
export const kept = () => 1;
`,
      'src/apart.style.ts': `export const apart = 1;`,
    });

    expect(source).toBe('["first","second"]');
    expect(built).toBe(source);
    expect(report).toContain('replaced 1 style module(s), kept 3');
    expect(report).toContain('replaced src/apart.style.ts');
    expect(report).toMatch(
      /kept src\/extra\.style\.ts: .*imports src\/list\.style\.ts, whose exports are changed/,
    );
  }, 60_000);

  // The documented limit: when this fails, update "Known limits" in setup.md.
  it('does not see state a module hides behind a function', async () => {
    const { built, source, report } = await shown({
      'src/list.style.ts': `
const names: string[] = [];
export const add = (name: string) => names.push(name);
export const shown = { toJSON: () => names };
`,
      'src/extra.style.ts': `
import { add } from './list.style.ts';
add('x');
export const extra = 'extra';
`,
    });

    expect(source).toBe('["x"]');
    expect(built).toBe('[]');
    expect(report).toContain('replaced src/extra.style.ts');
  }, 60_000);

  it('and the engine itself: no sheet is replaced', async () => {
    const { built, source, report } = await shown({
      'src/changer.style.ts': `
import { display } from '@craft-ts/style';
const alias: any = display;
alias.block.value = 'grid';
export const changer = 1;
`,
      'src/list.style.ts': `
import { display } from '@craft-ts/style';
export const shown = [1].map(() => display.block.value);
export const kept = () => 1;
`,
    });

    expect(built).toBe(source);
    expect(report).toContain('replaced 0 style module(s), kept 2');
    expect(report).toContain('the engine is not as it was');
  }, 60_000);
});

describe('where the sources are served as they are', () => {
  const unchanged = async (setup: Setup, root?: string): Promise<void> => {
    const { built, source } = await both(root ?? (await fixture()), setup);
    expect(built.code).toContain('craftStyles("plain"');
    expect(built.code).toBe(source.code);
    expect(built.css).toBe(source.css);
    expect(built.logs).toEqual([]);
  };

  it('a server build', async () => {
    const root = await fixture();
    await unchanged(
      { config: { build: { ssr: join(root, 'main.ts') } } },
      root,
    );
  }, 60_000);

  it('a build that is not for production', async () => {
    process.env['NODE_ENV'] = 'development';
    await unchanged({ config: { mode: 'development' } });
  }, 60_000);

  it('a watched build', async () => {
    const root = await fixture();
    const watched = async (prebuild: boolean): Promise<Built> => {
      const logs: string[] = [];
      const config = configOf(root, {
        plugin: { prebuild },
        logs,
        config: { build: { watch: {} } },
      });
      const watcher = (await build(config)) as unknown as {
        on(
          event: 'event',
          listener: (event: { code: string; error?: Error }) => void,
        ): void;
        close(): Promise<void>;
      };
      try {
        await new Promise<void>((done, fail) => {
          watcher.on('event', (event) => {
            if (event.code === 'BUNDLE_END') done();
            if (event.code === 'ERROR') fail(event.error);
          });
        });
      } finally {
        await watcher.close();
      }
      return readOutput(config.build?.outDir ?? '', logs);
    };

    const built = await watched(true);
    const source = await watched(false);

    expect(built.code).toContain('craftStyles("plain"');
    expect(built.code).toBe(source.code);
    expect(built.logs).toEqual([]);
  }, 60_000);

  it('a sheet asked for with ?raw', async () => {
    const root = await fixture(
      SHEETS,
      `import 'virtual:craft-style.css';
import text from './src/base.style.ts?raw';
import { base } from './src/base.style.ts';
globalThis.__craftFixture = { text, base };
`,
    );
    const { file } = await bundle(root);

    createRequire(import.meta.url)(file);
    const loaded: { text: string } = Reflect.get(globalThis, '__craftFixture');
    Reflect.deleteProperty(globalThis, '__craftFixture');
    expect(loaded.text).toBe(SHEETS['src/base.style.ts']);
  }, 60_000);

  it('the development server', async () => {
    const root = await fixture();
    const served = async (prebuild: boolean) => {
      const server = await createServer({
        ...configOf(root, { plugin: { prebuild } }),
        optimizeDeps: { noDiscovery: true },
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: null,
          fs: { strict: false },
        },
      });
      try {
        const request = async (url: string) =>
          (await server.transformRequest(url))?.code.replace(
            /\/\/# sourceMappingURL=.*/,
            '',
          );
        return [
          await request('/src/plain.style.ts'),
          await request(
            `/@fs${join(ENGINE_SOURCES, 'lib/prebuilt-async-slots.ts')}`,
          ),
        ];
      } finally {
        await server.close();
      }
    };

    const built = await served(true);

    expect(built[0]).toContain('craftStyles("plain"');
    expect(built[1]).toContain('prebuiltAsyncSlots = []');
    expect(built).toEqual(await served(false));
  }, 60_000);
});

describe('the engine an application holds', () => {
  it('replaces nothing when the engine is left out of the bundle', async () => {
    const root = await fixture();
    const { built, source } = await both(root, {
      engine: null,
      config: {
        build: {
          rollupOptions: {
            input: join(root, 'main.ts'),
            external: ['@craft-ts/style'],
          },
        },
      },
    });

    expect(built.logs.join()).toContain('replaced 0 style module(s), kept 4');
    expect(built.logs.join()).toContain('is external to this build');
    expect(built.code).toBe(source.code);
  }, 60_000);

  /** The engine as published: `.js` files, in a package of the application. */
  const publishEngine = async (root: string): Promise<void> => {
    const target = join(root, 'node_modules/@craft-ts/style');
    const files = await readdir(ENGINE_SOURCES, { recursive: true });
    for (const file of files) {
      if (!/(?<!\.spec)\.ts$/.test(file) || file.startsWith('plugin')) continue;
      const { code } = await transformWithOxc(
        await readFile(join(ENGINE_SOURCES, file), 'utf8'),
        file,
      );
      await write(target, {
        [join('src', file.replace(/ts$/, 'js'))]: code.replace(
          /(['"]\.{1,2}\/[^'"]*)\.ts(['"])/g,
          '$1.js$2',
        ),
      });
    }
    await write(target, {
      'package.json': JSON.stringify({
        name: '@craft-ts/style',
        type: 'module',
        sideEffects: false,
        exports: {
          '.': './src/index.js',
          './package.json': './package.json',
        },
      }),
    });
  };

  it('fills the tables of a second, published copy of the engine', async () => {
    const root = await fixture();
    await publishEngine(root);

    const { built, source } = await both(root, { engine: null });

    expect(built.code).toContain('node_modules/@craft-ts/style/src/lib/');
    expect(built.code).not.toContain(relative(root, ENGINE_SOURCES));
    expect(replacedIn(built.logs)).toHaveLength(2);
    expectSameAnswers(built, source);
    expect(built.css).toBe(source.css);
  }, 60_000);

  /** `fake-ui` finds its own copy of the engine, the application another. */
  const twoCopies = async (tables: boolean): Promise<string> => {
    const root = await fixture(
      SHEETS,
      `${entry(SHEETS)}
import { theirs, placement } from 'fake-ui';
globalThis.__craftTheirs = theirs.over.split(' ').map(placement).find(Boolean);
`,
    );
    await publishEngine(root);
    const dependency = join(root, 'node_modules/fake-ui');
    await publishEngine(dependency);
    await write(dependency, {
      'package.json': '{ "name": "fake-ui", "type": "module", "main": "i.js" }',
      'i.js': `export { theirs } from './theirs.style.js';
export { ɵasyncSlotPlacementOfClass as placement } from '@craft-ts/style';`,
      'theirs.style.js': `import { asyncSlot, craftStyles } from '@craft-ts/style';
export const theirs = craftStyles('theirs', { over: [asyncSlot.overlay] });`,
    });
    if (!tables) {
      // As before the tables existed: the readers know only the registry.
      const lib = join(dependency, 'node_modules/@craft-ts/style/src/lib');
      const registry = join(lib, 'atom-registry.js');
      const code = await readFile(registry, 'utf8');
      await writeFile(
        registry,
        code
          .replace(
            /import .*prebuilt-async-slots.*/,
            'const prebuiltAsyncSlots = [];',
          )
          .replace(
            /import .*prebuilt-self-states.*/,
            'const prebuiltSelfStates = { hover: [], focus: [], active: [] };',
          ),
      );
      await rm(join(lib, 'prebuilt-async-slots.js'));
      await rm(join(lib, 'prebuilt-self-states.js'));
    }
    return root;
  };
  it.each([
    ['two current copies: replaces the sheets of both', true],
    ['an older copy: keeps the sheets that register in it', false],
  ])(
    '%s',
    async (_name, tables) => {
      const { built, source } = await both(await twoCopies(tables), {
        engine: null,
        plugin: { include: ['fake-ui'] },
      });

      const theirs = 'node_modules/fake-ui/theirs.style.js';
      expect(replacedIn(built.logs)).toEqual([
        ...(tables ? [theirs] : []),
        'src/base.style.ts',
        'src/plain.style.ts',
      ]);
      if (!tables) {
        expect(built.logs.join()).toMatch(
          /kept node_modules\/fake-ui\/theirs\.style\.js: its copy of .* cannot read/,
        );
      }
      const { reference, served } = expectSameAnswers(built, source);
      expect(reference.theirs).toBe('replace');
      expect(served.theirs).toBe('replace');
      expect(built.css).toBe(source.css);
    },
    60_000,
  );

  it('replaces the .style.js of a published package', async () => {
    const published = Object.fromEntries(
      Object.entries(SHEETS).map(([file, code]) => [
        file
          .replace('src/', 'node_modules/fake-ui/')
          .replace('.style.ts', '.style.js'),
        code.replaceAll('.style.ts', '.style.js'),
      ]),
    );
    const root = await fixture({}, entry(published));
    await write(root, {
      ...published,
      'node_modules/fake-ui/package.json':
        '{ "name": "fake-ui", "type": "module", "sideEffects": ["*.style.js"] }',
    });

    const { built, source } = await both(root, {
      plugin: { include: ['fake-ui'] },
    });

    expect(replacedIn(built.logs)).toEqual([
      'node_modules/fake-ui/base.style.js',
      'node_modules/fake-ui/plain.style.js',
    ]);
    expectSameAnswers(built, source);
    expect(built.css).toBe(source.css);
  }, 60_000);
});

describe('a build that must stop', () => {
  const failing = async (
    files: Readonly<Record<string, string>>,
  ): Promise<string> =>
    bundle(await fixture(files)).then(
      () => 'built',
      (error: unknown) => String(error),
    );

  const sheet = (prefix: string, value: string) => `
import { craftStyles } from '@craft-ts/style';
export const ${prefix} = craftStyles('${prefix}', { root: [${value}] });
`;
  const BROKEN = `throw new Error('broken on purpose');\n`;

  it('on a control that fails, as before', async () => {
    const message = await failing({
      'src/bad.style.ts': sheet(
        'bad',
        `{ property: 'no-such-property', value: '1', unproven: '' }`,
      ),
    });

    expect(message).toContain(
      `'no-such-property' is not a property of the vocabulary`,
    );
  }, 60_000);

  it('naming the sheet whose evaluation threw', async () => {
    const message = await failing({
      'src/broken.style.ts': BROKEN,
      'src/fine.style.ts': sheet('fine', ''),
    });

    expect(message).toMatch(
      /style module '[^']*\/src\/broken\.style\.ts' failed to evaluate: broken on purpose/,
    );
  }, 60_000);

  it('naming the imported sheet, not its importer', async () => {
    const message = await failing({
      'src/a.style.ts': `import './z.style.ts';\nexport const a = 1;\n`,
      'src/z.style.ts': BROKEN,
    });

    expect(message).toMatch(/style module '[^']*\/src\/z\.style\.ts' failed/);
    expect(message).not.toContain('a.style.ts');
  }, 60_000);

  it('naming the sheet when the engine is what throws', async () => {
    const message = await failing({
      'src/first.style.ts': sheet('twice', ''),
      'src/second.style.ts': sheet('twice', ''),
    });

    expect(message).toMatch(
      /style module '[^']*\/src\/second\.style\.ts' failed to evaluate: craftStyles: class 'twice-root'/,
    );
  }, 60_000);
});
