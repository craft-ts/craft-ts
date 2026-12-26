/**
 * The Vite plugin: evaluate the style modules in Node, emit static CSS.
 *
 * The generation never goes through the typechecker API. The plugin imports the
 * modules and reads the values they registered — which is why a `*.style.ts` is
 * only allowed to import vocabulary (the `style-file-boundary` Oxlint rule),
 * and why importing one in Node is safe: there is no application code in it to
 * run.
 *
 * Every style module is bundled into **one** synthetic entry before being
 * imported. Importing them one by one would give each its own copy of the
 * registry, and deduplication across files — the whole point of atomic
 * emission — would quietly stop working.
 *
 * The bundler is Vite's own `build()` in SSR mode rather than esbuild called
 * directly: Vite 8 no longer ships esbuild, and a plugin that reaches for a
 * bundler its host does not have is a plugin that breaks on the next upgrade.
 *
 * In a client production build the same evaluation also decides which sheets
 * are plain data, and serves those as their values (see `prebuild.ts`).
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import {
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AtomicRule, RegisteredClass } from '../lib/styles.ts';
import type { CssVarDeclaration } from '../lib/css-vars.ts';
import type { RegisteredKeyframes } from '../lib/animation.ts';
import type { RegisteredFont } from '../lib/font.ts';
import { CRAFT_BASE_VARS, type GlobalRule } from '../lib/global/index.ts';
import {
  asyncSlotPlacementsOfAtoms,
  selfStateClassesOfAtoms,
} from '../lib/atom-registry.ts';
import {
  prebuildSheets,
  type SheetExports,
  type SheetModuleHost,
  watchExports,
} from './prebuild.ts';
import {
  fontHeadTags,
  globalVarReads,
  renderCss,
  renderHeadTags,
  styleDump,
  validateAtoms,
  validateFoundation,
  type HeadTag,
  type StyleDump,
} from './emit.ts';

/**
 * Re-exported so a consumer can build the graph dump without running a build —
 * a test that already imported the sheets has the registry in hand.
 */
export {
  fontFaces,
  fontHeadTags,
  renderCss,
  renderHeadTags,
  styleDump,
  validateAtoms,
  validateFoundation,
  type FoundationInput,
  type HeadTag,
  type StyleDump,
} from './emit.ts';

export const VIRTUAL_CSS_ID = 'virtual:craft-style.css';
const RESOLVED_CSS_ID = '\0' + VIRTUAL_CSS_ID;

/** `id?query` → `[id, '?query']`, the query kept whole. */
const splitQuery = (id: string): readonly [string, string] => {
  const at = id.indexOf('?');
  return at === -1 ? [id, ''] : [id.slice(0, at), id.slice(at)];
};

/**
 * `import head from 'virtual:craft-style-head'` — the font `<link>` tags as an
 * HTML string, for a server renderer that writes `<head>` itself. A
 * client-rendered app needs nothing: the plugin injects the same tags into
 * `index.html`.
 */
export const VIRTUAL_HEAD_ID = 'virtual:craft-style-head';
const RESOLVED_HEAD_ID = '\0' + VIRTUAL_HEAD_ID;

const DEFAULT_IGNORED = ['node_modules', 'dist', '.git', '.nx', 'tmp'];

export interface CraftStyleOptions {
  /** File suffix that marks a style module. */
  readonly suffix?: string;
  /** Directory names never walked into. */
  readonly ignore?: readonly string[];
  /** Where to write the graph dump. Skipped when absent. */
  readonly dumpPath?: string;
  /**
   * Module aliases for the Node evaluation, e.g. a workspace source path.
   * `@craft-ts/style` defaults to the entry of the package this plugin ships
   * in; an `@craft-ts/style` key here replaces it.
   */
  readonly alias?: Readonly<Record<string, string>>;
  /**
   * The craft-ts reset, in `craft.reset`. On by default: an app does not write
   * its own. `false` is a deliberate opt-out.
   */
  readonly reset?: boolean;
  /**
   * The craft-ts good defaults in `craft.base` — colour scheme, focus ring,
   * reduced motion, selection. On by default.
   */
  readonly base?: boolean;
  /**
   * Emit the CSS aliases used to reproduce Craft-managed hover states during
   * replay. Defaults to enabled outside Vite's `production` mode.
   */
  readonly replayHover?: boolean;
  /**
   * Emit replay aliases for Craft-managed focus, focus-visible and active
   * states. Defaults to enabled outside Vite's `production` mode.
   */
  readonly replayFocusActive?: boolean;
  /**
   * Style modules to evaluate from outside the project root: package names
   * (`'@craft-ts/component'`, resolved from the root) or directories.
   *
   * A library that ships components ships their sheets too — the AI overlay,
   * the pending indicator. They live in `node_modules`, which the walk of the
   * project never enters, so without this their classes would reach the DOM
   * with no CSS behind them. `@craft-ts/component` is included by default
   * whenever it resolves; list it by path inside a monorepo, where it does not.
   */
  readonly include?: readonly string[];
  /**
   * In a client production build, serve the style modules that are plain data
   * as the values computed here, so that the browser does not compute them
   * again. On by default; `{ report: true }` also lists what was decided for
   * each module, and why.
   */
  readonly prebuild?: boolean | { readonly report?: boolean };
}

/** Always looked for; a project that does not use it simply does not resolve it. */
export const DEFAULT_STYLE_PACKAGES = ['@craft-ts/component'] as const;

/**
 * Directories to walk for an `include` entry: the directory itself, or the
 * package's root when the entry is a package name. Undefined when a package
 * does not resolve — for a default entry that is fine, for an explicit one the
 * caller reports it.
 */
export function resolveStyleInclude(
  root: string,
  entry: string,
): string | undefined {
  const asPath = isAbsolute(entry) ? entry : resolve(root, entry);
  if (
    (entry.startsWith('.') || isAbsolute(entry)) &&
    existsSync(asPath) &&
    statSync(asPath).isDirectory()
  ) {
    return asPath;
  }
  try {
    const manifest = createRequire(join(root, 'package.json')).resolve(
      `${entry}/package.json`,
    );
    return dirname(manifest);
  } catch {
    return undefined;
  }
}

/**
 * Every style module the project emits: its own, and those of the included
 * packages. Published packages ship `*.style.js`, sources ship `*.style.ts`.
 */
export async function findProjectStyleModules(
  root: string,
  options: Pick<CraftStyleOptions, 'suffix' | 'ignore' | 'include'> = {},
): Promise<readonly string[]> {
  const own = await findStyleModules(root, options.suffix, options.ignore);
  const included: string[] = [];
  const explicit = options.include ?? [];
  for (const entry of [...DEFAULT_STYLE_PACKAGES, ...explicit]) {
    const directory = resolveStyleInclude(root, entry);
    if (!directory) {
      if (explicit.includes(entry)) {
        throw new Error(
          `craft-style: '${entry}' in include resolves to no directory and no package. Pass a directory path, or a package installed from ${root}.`,
        );
      }
      continue;
    }
    for (const suffix of ['.style.ts', '.style.js']) {
      included.push(
        ...(await findStyleModules(directory, suffix, options.ignore)),
      );
    }
  }
  // By real path: a package reached both by default and through an explicit
  // `include` — or through a symlink, as pnpm installs it — is one set of
  // modules, and evaluating it twice would register its sheets twice.
  return [
    ...new Set([...own, ...included].map((file) => realpathSync(file))),
  ].sort();
}

interface Registry {
  readonly classes: readonly RegisteredClass[];
  readonly atoms: readonly AtomicRule[];
  readonly vars: readonly CssVarDeclaration[];
  readonly globals: readonly GlobalRule[];
  readonly keyframes: readonly RegisteredKeyframes[];
  readonly fonts: readonly RegisteredFont[];
}

/** Sorted, so that two runs on the same tree evaluate in the same order. */
export async function findStyleModules(
  root: string,
  suffix = '.style.ts',
  ignore: readonly string[] = DEFAULT_IGNORED,
): Promise<readonly string[]> {
  const found: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!ignore.includes(entry.name) && !entry.name.startsWith('.')) {
          await walk(path);
        }
      } else if (entry.name.endsWith(suffix)) {
        found.push(path);
      }
    }
  };
  await walk(root);
  return found.sort();
}

/**
 * The entry of the package this plugin ships in — `../index.js` once built,
 * `../index.ts` in the sources.
 *
 * The evaluation entry is written in a temp directory with no `node_modules`
 * above it, so a bare `@craft-ts/style` resolves to nothing there unless it is
 * aliased. Pointing it at this copy also keeps one registry: the sheets and the
 * entry read the same module.
 */
const STYLE_PACKAGE_ENTRY = fileURLToPath(
  new URL(
    `../index${extname(fileURLToPath(import.meta.url))}`,
    import.meta.url,
  ),
);

/**
 * The caller's aliases, with `@craft-ts/style` defaulted to
 * {@link STYLE_PACKAGE_ENTRY}. The default matches the bare specifier only, so
 * a subpath such as `@craft-ts/style/vite` keeps its normal resolution.
 */
function styleEvaluationAliases(
  alias: Readonly<Record<string, string>> = {},
): readonly { readonly find: string | RegExp; readonly replacement: string }[] {
  const entries = Object.entries(alias).map(([find, replacement]) => ({
    find,
    replacement,
  }));
  return '@craft-ts/style' in alias
    ? entries
    : [
        ...entries,
        { find: /^@craft-ts\/style$/, replacement: STYLE_PACKAGE_ENTRY },
      ];
}

/**
 * Written at the top of every evaluated module: the bundle is one file, so this
 * is what tells which module was running when it threw.
 */
const EVALUATING = '__craftStyleEvaluating';

/** Called at the end of every evaluated module, with its own exports. */
const EVALUATED = '__craftStyleEvaluated';

interface Evaluated {
  readonly sheets: readonly SheetExports[];
  /** Why the exports of a module cannot be trusted, by module. */
  readonly unstable: ReadonlyMap<string, string>;
}

/**
 * Bundles the given style modules and reads the registry they filled, and the
 * exports of each.
 */
export async function evaluateStyleModules(
  files: readonly string[],
  alias: Readonly<Record<string, string>> = {},
): Promise<Registry & Evaluated> {
  const { build } = await import('vite');
  // The real path, as Vite names it: the entry has to be recognised below.
  const directory = realpathSync(await mkdtemp(join(tmpdir(), 'craft-style-')));
  try {
    const entry = join(directory, 'entry.mjs');
    // Each module is imported as a **namespace** and re-exported, not imported
    // for its side effects. `@craft-ts/style` is marked `sideEffects: false`,
    // so a bare side-effect import lets the bundler drop the very calls the
    // registry is built from — silently, and only for some of them.
    const sorted = [...files].sort();
    const imports = sorted
      .map(
        (file, index) =>
          `import * as module${index} from ${JSON.stringify(pathToFileURL(file).href)};`,
      )
      .join('\n');
    const held = sorted.map((_, index) => `module${index}`).join(', ');
    await writeFile(
      entry,
      `${imports}\nexport const evaluated = [${held}];\nexport { registeredAtoms, registeredClasses, registeredVars, registeredGlobalRules, registeredKeyframes, registeredFonts } from '@craft-ts/style';\n`,
    );

    await build({
      configFile: false,
      logLevel: 'silent',
      resolve: { alias: [...styleEvaluationAliases(alias)] },
      plugins: [
        {
          name: 'craft-style-evaluating',
          transform: (code, id) =>
            id === entry || id.startsWith('\0')
              ? undefined
              : {
                  code: [
                    `globalThis.${EVALUATING} = ${JSON.stringify(id)};\n${code}`,
                    ...(/^export\b/m.test(code)
                      ? [
                          `import * as __craftStyleSelf from ${JSON.stringify(id)};`,
                          `globalThis.${EVALUATED}(${JSON.stringify(id)}, __craftStyleSelf);`,
                        ]
                      : []),
                  ].join('\n'),
                  map: null,
                },
        },
      ],
      // Nothing may stay external: an externalised `@craft-ts/style` would be
      // resolved again at import time and hand back a second, empty registry.
      ssr: { noExternal: true },
      build: {
        ssr: entry,
        outDir: directory,
        emptyOutDir: false,
        minify: false,
        write: true,
        rollupOptions: {
          output: { format: 'cjs', entryFileNames: 'bundle.cjs' },
        },
      },
    });

    // Loaded through `require` rather than `import()`: a test runner sitting on
    // top of this module intercepts dynamic imports and resolves them against
    // its own module graph, where a file in a temp directory does not exist.
    // `require` goes to the filesystem, in the runner and in a real build alike.
    let module: {
      readonly evaluated: readonly Readonly<Record<string, unknown>>[];
      registeredClasses(): readonly RegisteredClass[];
      registeredAtoms(): readonly AtomicRule[];
      registeredVars(): readonly CssVarDeclaration[];
      registeredGlobalRules(): readonly GlobalRule[];
      registeredKeyframes(): readonly RegisteredKeyframes[];
      registeredFonts(): readonly RegisteredFont[];
    };
    const watched = new Map<string, () => string | undefined>();
    Reflect.set(
      globalThis,
      EVALUATED,
      (id: string, exports: Readonly<Record<string, unknown>>) => {
        try {
          watched.set(id, watchExports(exports));
        } catch {
          // A cycle: some of its exports do not exist yet.
          watched.set(id, () => 'are part of an import cycle');
        }
      },
    );
    try {
      module = createRequire(import.meta.url)(join(directory, 'bundle.cjs'));
    } catch (error) {
      const faulty: unknown = Reflect.get(globalThis, EVALUATING);
      if (typeof faulty !== 'string') throw error;
      throw new Error(
        `craft-style: the style module '${faulty}' failed to evaluate: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    } finally {
      Reflect.deleteProperty(globalThis, EVALUATING);
      Reflect.deleteProperty(globalThis, EVALUATED);
    }
    return {
      classes: module.registeredClasses(),
      atoms: module.registeredAtoms(),
      vars: module.registeredVars(),
      globals: module.registeredGlobalRules(),
      keyframes: module.registeredKeyframes(),
      fonts: module.registeredFonts(),
      unstable: new Map(
        [...watched].flatMap(([id, doubtOf]) => {
          const doubt = doubtOf();
          return doubt ? [[id, doubt] as const] : [];
        }),
      ),
      sheets: module.evaluated.map((namespace, index) => ({
        file: sorted[index] ?? '',
        exports: { ...namespace },
      })),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export interface EmitResult {
  readonly css: string;
  readonly dump: StyleDump;
  /** The font `<link>` tags for `<head>`. */
  readonly head: readonly HeadTag[];
}

export interface EmitOptions {
  readonly reset?: boolean;
  readonly base?: boolean;
  readonly replayHover?: boolean;
  readonly replayFocusActive?: boolean;
}

export async function emitStyles(
  files: readonly string[],
  alias?: Readonly<Record<string, string>>,
  options: EmitOptions = {},
): Promise<EmitResult> {
  return (await evaluateAndEmit(files, alias, options)).result;
}

/** One evaluation, for the stylesheet and for the values the sheets exported. */
async function evaluateAndEmit(
  files: readonly string[],
  alias: Readonly<Record<string, string>> | undefined,
  options: EmitOptions,
): Promise<{
  readonly result: EmitResult;
  readonly atoms: readonly AtomicRule[];
  readonly evaluated: Evaluated;
}> {
  const registry = await evaluateStyleModules(files, alias);
  const source = files.join(', ');
  const foundation = {
    reset: options.reset ?? true,
    base: options.base ?? true,
    globals: registry.globals,
    keyframes: registry.keyframes,
    fonts: registry.fonts,
  };
  validateAtoms(registry.atoms, source);
  validateFoundation(foundation, source);
  // The foundation's variables are declared by the emitter, not by a sheet;
  // the dump lists them so that a sheet reading `craftBase.accent` does not
  // look like it reads an undeclared variable.
  const vars = foundation.base
    ? [...registry.vars, ...CRAFT_BASE_VARS]
    : registry.vars;
  return {
    result: {
      css: renderCss(registry.atoms, registry.vars, foundation, {
        replayHover: options.replayHover,
        replayFocusActive: options.replayFocusActive,
      }),
      dump: {
        ...styleDump(registry.classes, registry.atoms, vars),
        globalReads: globalVarReads(foundation),
      },
      head: fontHeadTags(registry.fonts),
    },
    atoms: registry.atoms,
    evaluated: registry,
  };
}

/**
 * The style dump of a project, without a Vite server: every `*.style.ts`
 * under `rootDir`, evaluated in Node.
 *
 * What an architecture spec merges into its graph
 * (`mergeStyleDump(graph, await loadStyleDump(appDir))`), so the style rules
 * read the same picture the build emits.
 */
export async function loadStyleDump(
  rootDir: string,
  options: Pick<
    CraftStyleOptions,
    'suffix' | 'ignore' | 'alias' | 'reset' | 'base' | 'include'
  > = {},
): Promise<StyleDump> {
  const files = await findProjectStyleModules(rootDir, options);
  if (files.length === 0) {
    return { version: 2, classes: [], atoms: [], vars: [], globalReads: [] };
  }
  const { dump } = await emitStyles(files, options.alias, {
    reset: options.reset,
    base: options.base,
  });
  return dump;
}

/**
 * Minimal shape of the Vite plugin object, declared here rather than imported.
 *
 * `vite` is a peer, not a dependency: a consumer building with something else
 * can still call `emitStyles` without pulling Vite's types in.
 */
export interface CraftStylePlugin {
  readonly name: string;
  readonly enforce?: 'pre' | 'post';
  configResolved?(config: {
    readonly root: string;
    readonly mode?: string;
  }): void;
  resolveId?(id: string): string | undefined;
  load?(id: string): Promise<string | undefined>;
  transformIndexHtml?(): Promise<HeadTag[]>;
  handleHotUpdate?(context: {
    readonly file: string;
    readonly server: {
      readonly moduleGraph?: {
        getModuleById(id: string): unknown;
        invalidateModule(module: never): void;
      };
      readonly ws: {
        send(message: {
          readonly type: 'full-reload';
          readonly path: '*';
        }): void | Promise<void>;
      };
    };
  }): void;
}

/** The two modules of the engine whose content the build writes. */
const TABLE_MODULE = /[\\/]prebuilt-(async-slots|self-states)\.[cm]?[jt]s$/;

/**
 * Recognised by the package it belongs to, not by a path next to this plugin:
 * an application may hold a second copy of the engine.
 */
const isEngineModule = async (id: string): Promise<boolean> => {
  if (!existsSync(id)) return false;
  let directory = dirname(realpathSync(id));
  while (!existsSync(join(directory, 'package.json'))) {
    if (dirname(directory) === directory) return false;
    directory = dirname(directory);
  }
  const manifest: unknown = JSON.parse(
    await readFile(join(directory, 'package.json'), 'utf8'),
  );
  return (
    typeof manifest === 'object' &&
    manifest !== null &&
    'name' in manifest &&
    manifest.name === '@craft-ts/style'
  );
};

const tableOf = async (
  id: string,
): Promise<'async-slots' | 'self-states' | undefined> => {
  const match = TABLE_MODULE.exec(id);
  return match && (await isEngineModule(id))
    ? (match[1] as 'async-slots' | 'self-states')
    : undefined;
};

/**
 * Why the engine a sheet registers in could not answer for its values. Judged
 * for each sheet: every copy of the engine has its own registry, so another
 * copy in the same build never saw this sheet, with or without the prebuild.
 */
const engineRefusal = (
  engine: { readonly id: string; readonly external?: boolean | string } | null,
): string | undefined => {
  if (!engine) return `'@craft-ts/style' cannot be resolved from it`;
  if (engine.external) return `'@craft-ts/style' is external to this build`;
  const [id] = splitQuery(engine.id);
  const table = join(dirname(id), 'lib', `prebuilt-async-slots${extname(id)}`);
  return existsSync(table)
    ? undefined
    : `its copy of '@craft-ts/style' cannot read prebuilt modules (${id})`;
};

/** The same pure functions the readers use at run time, over every atom. */
const renderTable = (
  table: 'async-slots' | 'self-states',
  atoms: readonly AtomicRule[],
): string => {
  if (table === 'async-slots') {
    const placements = [...asyncSlotPlacementsOfAtoms(atoms)];
    return `export const prebuiltAsyncSlots = ${JSON.stringify(placements)};\n`;
  }
  const states = Object.fromEntries(
    (['hover', 'focus', 'active'] as const).map((state) => [
      state,
      [...selfStateClassesOfAtoms(atoms, state)],
    ]),
  );
  return `export const prebuiltSelfStates = ${JSON.stringify(states)};\n`;
};

/** A module that can declare: a sheet, or one importing the engine's values. */
const IMPORTS_ENGINE =
  /^[ \t]*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s*['"]@craft-ts\/style['"]/m;

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

/**
 * The calls that let a module evaluated again replace its own declarations (see
 * `dev-modules.ts`). Kept on the existing lines, so that positions still match;
 * a copy of the engine without them is left alone.
 */
const bracketed = (
  code: string,
  file: string,
  gone: readonly string[],
): string => {
  const engine = '__craftStyleDev';
  return `import * as ${engine} from '@craft-ts/style';${engine}.ɵbeginStyleModule?.(${JSON.stringify(file)}, ${JSON.stringify(gone)});${code}\n;${engine}.ɵendStyleModule?.();\n`;
};

/** What to serve for one evaluated sheet, or why its source stays. */
type Decision =
  | { readonly code: string }
  | {
      readonly reasons: readonly string[];
      readonly sideEffectFree: boolean;
    };

/** One client build: its decisions, and what it actually loaded. */
interface Prebuild {
  decisions?: Promise<ReadonlyMap<string, Decision>>;
  readonly replaced: Set<string>;
  readonly kept: Map<string, readonly string[]>;
}

/** What the prebuild hooks take from Rollup's plugin context. */
interface HookContext {
  readonly environment?: {
    readonly name?: string;
    readonly config: { readonly consumer?: string };
  };
  resolve(
    source: string,
    importer: string,
  ): Promise<{
    readonly id: string;
    readonly external?: boolean | string;
  } | null>;
}

/**
 * The hooks only the prebuild needs, kept out of {@link CraftStylePlugin}: that
 * type is what a consumer sees.
 */
interface PrebuildHooks {
  buildStart(this: HookContext): void;
  transform(
    this: HookContext,
    code: string,
    id: string,
    options?: { readonly ssr?: boolean },
  ): Promise<
    | { readonly moduleSideEffects: false }
    | { readonly code: string; readonly map: null }
    | undefined
  >;
  buildEnd(this: HookContext, error?: Error): void;
}

/**
 * `import 'virtual:craft-style.css'` once, at the app entry, and the whole
 * stylesheet arrives — built, not computed. No class is ever assembled at
 * runtime, so what the browser gets is what the emitter proved.
 */
export function craftStyle(options: CraftStyleOptions = {}): CraftStylePlugin {
  let root = process.cwd();
  let mode = 'development';
  // A build whose output is final: not the dev server, not a watched build,
  // which would stop watching what a replaced module no longer imports.
  let productionBuild = false;
  let devServer = false;
  const bracketedFiles = new Set<string>();
  let log: (message: string) => void = () => undefined;
  // Promises, not results: `load` is called concurrently.
  let listed: Promise<readonly string[]> | undefined;
  let cached: ReturnType<typeof evaluateAndEmit> | undefined;
  const builds = new Map<string, Prebuild>();

  const styleFiles = (): Promise<readonly string[]> =>
    (listed ??= findProjectStyleModules(root, options));

  const evaluate = async (): ReturnType<typeof evaluateAndEmit> => {
    const evaluation = await evaluateAndEmit(
      await styleFiles(),
      options.alias,
      {
        reset: options.reset,
        base: options.base,
        replayHover: options.replayHover ?? mode !== 'production',
        replayFocusActive: options.replayFocusActive ?? mode !== 'production',
      },
    );
    if (options.dumpPath) {
      // The folder is the plugin's to create: a fresh checkout has no `tmp/`.
      await mkdir(dirname(options.dumpPath), { recursive: true });
      await writeFile(
        options.dumpPath,
        JSON.stringify(evaluation.result.dump, null, 2) + '\n',
      );
    }
    return evaluation;
  };

  const evaluated = (): ReturnType<typeof evaluateAndEmit> =>
    (cached ??= evaluate().catch((error: unknown) => {
      cached = undefined;
      listed = undefined;
      throw error;
    }));

  const emitted = async (): Promise<EmitResult> => (await evaluated()).result;

  /** Undefined wherever the sources are served as they are. */
  const prebuildOf = (
    context: HookContext,
    hook?: { readonly ssr?: boolean },
  ): Prebuild | undefined => {
    if (!productionBuild || options.prebuild === false) return undefined;
    const consumer =
      context.environment?.config.consumer ?? (hook?.ssr ? 'server' : 'client');
    if (consumer !== 'client') return undefined;
    const name = context.environment?.name ?? consumer;
    let build = builds.get(name);
    if (!build) {
      build = { replaced: new Set(), kept: new Map() };
      builds.set(name, build);
    }
    return build;
  };

  const decide = async (
    context: HookContext,
  ): Promise<ReadonlyMap<string, Decision>> => {
    const { sheets, unstable } = (await evaluated()).evaluated;
    const host: SheetModuleHost = {
      resolve: async (specifier, importer) =>
        (await context.resolve(specifier, importer))?.id,
      read: (id) => readFile(id, 'utf8'),
    };
    const suffixes = [options.suffix ?? '.style.ts', '.style.ts', '.style.js'];
    const results = await prebuildSheets(sheets, host, {
      suffixes: [...new Set(suffixes)],
      unstable,
    });
    const decisions = new Map<string, Decision>();
    for (const [file, result] of results) {
      // Without filled tables, the engine has to see the registration: the
      // sheet is neither replaced nor dropped.
      const refusal = engineRefusal(
        await context.resolve('@craft-ts/style', file),
      );
      decisions.set(
        file,
        refusal
          ? { reasons: [refusal], sideEffectFree: false }
          : 'code' in result
            ? result
            : {
                reasons: result.refusals,
                sideEffectFree: result.cause === 'values',
              },
      );
    }
    return decisions;
  };

  /** The sheet behind an id; a query such as `?raw` asks for something else. */
  const sheetOf = async (id: string): Promise<string | undefined> => {
    if (id.includes('?') || !isAbsolute(id) || !existsSync(id)) {
      return undefined;
    }
    const file = realpathSync(id);
    return (await styleFiles()).includes(file) ? file : undefined;
  };

  const prebuiltModule = async (
    context: HookContext,
    build: Prebuild,
    id: string,
  ): Promise<string | undefined> => {
    if (id.includes('?')) return undefined;
    const table = await tableOf(id);
    if (table) return renderTable(table, (await evaluated()).atoms);
    const file = await sheetOf(id);
    if (!file) {
      const suffixes = [options.suffix ?? '.style.ts', '.style.js'];
      if (suffixes.some((suffix) => id.endsWith(suffix)) && existsSync(id)) {
        build.kept.set(realpathSync(id), [
          'is not among the evaluated style modules',
        ]);
      }
      return undefined;
    }
    const decision = (await (build.decisions ??= decide(context))).get(file);
    if (!decision) return undefined;
    if ('code' in decision) {
      build.replaced.add(file);
      return decision.code;
    }
    build.kept.set(file, decision.reasons);
    return undefined;
  };

  const reloadable = async (
    context: HookContext,
    code: string,
    id: string,
  ): Promise<string | undefined> => {
    const [file, query] = splitQuery(id);
    if (file.startsWith('\0') || !SCRIPT_FILE.test(file)) return undefined;
    // `?raw` and its likes serve the source as a value, not as a module.
    if (/[?&](raw|url)\b/.test(query)) return undefined;
    const sheet = file.endsWith(options.suffix ?? '.style.ts');
    if (!sheet && !IMPORTS_ENGINE.test(code)) return undefined;
    if (await isEngineModule(file)) return undefined;
    if (!(await context.resolve('@craft-ts/style', file))) return undefined;
    const gone = [...bracketedFiles].filter((known) => !existsSync(known));
    bracketedFiles.add(file);
    return bracketed(code, file, gone);
  };

  const report = ({ replaced, kept }: Prebuild): string => {
    const summary = `craft-style: prebuild replaced ${replaced.size} style module(s), kept ${kept.size}`;
    if (typeof options.prebuild !== 'object' || !options.prebuild.report) {
      return summary;
    }
    const base = existsSync(root) ? realpathSync(root) : root;
    const name = (file: string) => relative(base, file).split(sep).join('/');
    // A sheet of variables has one reason for each of them.
    const known = [...replaced, ...kept.keys()];
    const why = (reasons: readonly string[]) =>
      known
        .reduce(
          (text, file) => text.replaceAll(file, name(file)),
          [
            ...reasons.slice(0, 3),
            ...(reasons.length > 3 ? [`and ${reasons.length - 3} more`] : []),
          ].join('; '),
        )
        .replaceAll(`${base}${sep}`, '');
    return [
      summary,
      ...[...replaced].sort().map((file) => `  replaced ${name(file)}`),
      ...[...kept]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([file, reasons]) => `  kept ${name(file)}: ${why(reasons)}`),
    ].join('\n');
  };

  const plugin: CraftStylePlugin & PrebuildHooks = {
    name: 'craft-style',
    enforce: 'pre',
    configResolved(config: {
      readonly root: string;
      readonly mode?: string;
      readonly command?: string;
      readonly isProduction?: boolean;
      readonly build?: { readonly watch?: object | null };
      readonly logger?: { info(message: string): void };
    }) {
      root = config.root;
      mode = config.mode ?? mode;
      devServer = config.command === 'serve';
      productionBuild =
        config.command === 'build' &&
        config.isProduction === true &&
        !config.build?.watch;
      const { logger } = config;
      if (logger) log = (message) => logger.info(message);
    },
    buildStart() {
      builds.delete(this.environment?.name ?? 'client');
      prebuildOf(this);
    },
    resolveId(id) {
      // The query is kept: `virtual:craft-style.css?direct` is how a server
      // renderer links the sheet in dev (`<link href="/@id/__x00__…?direct">`),
      // and Vite serves it as CSS rather than as the JS module an import gets.
      const [bare, query] = splitQuery(id);
      if (bare === VIRTUAL_CSS_ID) return RESOLVED_CSS_ID + query;
      if (bare === VIRTUAL_HEAD_ID) return RESOLVED_HEAD_ID;
      return undefined;
    },
    async load(
      this: HookContext,
      id: string,
      hook?: { readonly ssr?: boolean },
    ) {
      if (splitQuery(id)[0] === RESOLVED_CSS_ID) return (await emitted()).css;
      if (id === RESOLVED_HEAD_ID) {
        return `export default ${JSON.stringify(renderHeadTags((await emitted()).head))};\n`;
      }
      const build = prebuildOf(this, hook);
      return build ? prebuiltModule(this, build, id) : undefined;
    },
    // A module kept only for what JSON cannot carry does nothing but register:
    // unused, it must not stay in the bundle, or the engine would stay with it.
    async transform(code, id, hook) {
      if (devServer) {
        const served = await reloadable(this, code, id);
        return served ? { code: served, map: null } : undefined;
      }
      const build = prebuildOf(this, hook);
      const file = build && (await sheetOf(id));
      if (!build || !file) return undefined;
      const decision = (await (build.decisions ??= decide(this))).get(file);
      return decision && 'sideEffectFree' in decision && decision.sideEffectFree
        ? { moduleSideEffects: false }
        : undefined;
    },
    buildEnd(error) {
      const build = prebuildOf(this);
      if (build && !error) log(report(build));
    },
    async transformIndexHtml() {
      return [...(await emitted()).head];
    },
    handleHotUpdate(context) {
      // A style module changed: the whole sheet is re-derived rather than
      // patched. Atomic output is small and the emission is one bundle away —
      // an incremental path here would be a second source of truth. The
      // stylesheet is a virtual module imported once by the app entry, so
      // invalidating the cache alone would leave the browser on old CSS.
      if (context.file.endsWith(options.suffix ?? '.style.ts')) {
        cached = undefined;
        listed = undefined;
        // Vite keeps the transformed sheet in its module graph: without this
        // the page reloads onto the old CSS and new atoms never reach it.
        const graph = context.server.moduleGraph;
        const sheet = graph?.getModuleById(RESOLVED_CSS_ID);
        if (graph && sheet) graph.invalidateModule(sheet as never);
        context.server.ws.send({ type: 'full-reload', path: '*' });
      }
    },
  };
  return plugin;
}
