// @vitest-environment node
/**
 * A dev server keeps the engine alive while it evaluates a style module again,
 * so what the module declared before has to make room for what it declares now.
 */
import { existsSync } from 'node:fs';
import {
  mkdtemp,
  mkdir,
  realpath,
  rm,
  rename,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { craftStyle } from './vite.ts';

const entry = join(process.cwd(), 'libs/style/src/index.ts');
const alias = [{ find: /^@craft-ts\/style$/, replacement: entry }];

let root: string;
let server: ViteDevServer;

const pathOf = (name: string) => join(root, 'src', name);

/**
 * What the watcher does on a change, without waiting for it: Vite invalidates
 * only after its own asynchronous hooks.
 */
const changed = (event: 'add' | 'change' | 'unlink', name: string) => {
  server.watcher.emit(event, pathOf(name));
  server.environments.ssr.moduleGraph.onFileChange(pathOf(name));
};

const write = async (name: string, body: string) => {
  const event = existsSync(pathOf(name)) ? 'change' : 'add';
  await writeFile(pathOf(name), body);
  changed(event, name);
};

const load = (name: string) => server.ssrLoadModule(`/src/${name}`);

/** What the engine the server keeps in memory holds. */
const registry = async () => {
  const engine = await server.ssrLoadModule(entry);
  return {
    classes: engine['registeredClasses']().map((c: { key: string }) => c.key),
    values: engine['registeredAtoms']().map((a: { value: string }) => a.value),
    vars: engine['registeredVars']().map((v: { name: string }) => v.name),
    frames: engine['registeredKeyframes']().map(
      (k: { name: string }) => k.name,
    ),
    fonts: engine['registeredFonts']().map((f: { family: string }) => f.family),
    globals: engine['registeredGlobalRules']().map(
      (r: { value: string }) => r.value,
    ),
  };
};

const sheet = (prefix: string, value: 'flex' | 'block' | 'grid') =>
  `import { craftStyles, display } from '@craft-ts/style';
export const a = craftStyles('${prefix}', { root: [display['${value}']] });
`;

const everything = (color: string, family: string) =>
  `import { craftGlobalStyles, cssVars, defineFont, display, keyframes, kind, localFont, unit } from '@craft-ts/style';
export const vars = cssVars('every', { gap: kind.length(unit.px(${color.length})) });
export const spin = keyframes('every-spin', { from: [display.${color}] });
export const font = defineFont('every-body', {
  family: '${family}',
  source: localFont({ files: [{ url: '/a.woff2' }] }),
  fallback: 'serif',
});
craftGlobalStyles('every-app', { root: [display.${color}] });
`;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'craft-style-reload-')));
  await mkdir(join(root, 'src'));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: join(root, '.vite'),
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true },
    plugins: [craftStyle({ alias: { '@craft-ts/style': entry } })],
    resolve: { alias },
    ssr: { noExternal: [/@craft-ts/] },
  });
});

afterAll(async () => {
  await server.close();
  await rm(root, { recursive: true, force: true });
});

describe('a style module evaluated again by the dev server', () => {
  it('replaces its classes, twice in a row', async () => {
    await write('edit.style.ts', sheet('Edit', 'flex'));
    await load('edit.style.ts');

    await write('edit.style.ts', sheet('Edit', 'block'));
    await load('edit.style.ts');
    await write('edit.style.ts', sheet('Edit', 'grid'));
    await load('edit.style.ts');

    const { classes, values } = await registry();
    expect(classes).toContain('Edit-root');
    expect(values).toContain('grid');
    expect(values).not.toContain('flex');
    expect(values).not.toContain('block');
  }, 60_000);

  it('recovers once a failing module is fixed', async () => {
    await write('broken.style.ts', sheet('Broken', 'flex'));
    await load('broken.style.ts');

    await write(
      'broken.style.ts',
      `${sheet('Broken', 'block')}throw new Error('boom');\n`,
    );
    await expect(load('broken.style.ts')).rejects.toThrow('boom');
    await write('broken.style.ts', sheet('Broken', 'grid'));

    await expect(load('broken.style.ts')).resolves.toHaveProperty('a');
  }, 60_000);

  it('still refuses two modules with the same prefix', async () => {
    await write('first.style.ts', sheet('Twice', 'flex'));
    await write('second.style.ts', sheet('Twice', 'block'));
    await load('first.style.ts');

    await expect(load('second.style.ts')).rejects.toThrow(
      "class 'Twice-root' is already declared",
    );
    // The refused module took nothing over from the first one.
    await write('second.style.ts', sheet('Twice', 'grid'));
    await expect(load('second.style.ts')).rejects.toThrow('already declared');
    await write('first.style.ts', sheet('Twice', 'grid'));
    await expect(load('first.style.ts')).resolves.toHaveProperty('a');
  }, 60_000);

  it('does the same for variables, keyframes, fonts and globals', async () => {
    await write('every.style.ts', everything('flex', 'One'));
    await load('every.style.ts');

    await write('every.style.ts', everything('grid', 'Two'));
    await load('every.style.ts');

    const { vars, frames, fonts, globals } = await registry();
    expect(vars).toEqual(['--every-gap']);
    expect(frames).toEqual(['every-spin']);
    expect(fonts).toEqual(['Two']);
    expect(globals).toEqual(['grid']);
  }, 60_000);

  it('follows a declaring module that does not carry the style suffix', async () => {
    const vocabulary = (value: number) =>
      `import { cssVars, kind, unit } from '@craft-ts/style';
export const theme = cssVars('theme', { gap: kind.length(unit.px(${value})) });
`;
    await write('theme.ts', vocabulary(1));
    await load('theme.ts');
    await write('theme.ts', vocabulary(2));

    await expect(load('theme.ts')).resolves.toHaveProperty('theme');
  }, 60_000);

  it('frees the prefix of a renamed module', async () => {
    await write('old.style.ts', sheet('Moved', 'flex'));
    await load('old.style.ts');

    await rename(pathOf('old.style.ts'), pathOf('new.style.ts'));
    changed('unlink', 'old.style.ts');
    changed('add', 'new.style.ts');

    await expect(load('new.style.ts')).resolves.toHaveProperty('a');
  }, 60_000);
});

describe('a production build', () => {
  it('carries nothing of the reload support', async () => {
    const file = join(root, 'production.style.ts');
    await writeFile(file, sheet('Production', 'flex'));

    const result = await build({
      configFile: false,
      root,
      logLevel: 'silent',
      plugins: [craftStyle({ prebuild: false })],
      resolve: { alias },
      build: {
        write: false,
        minify: false,
        lib: { entry: file, formats: ['es'] },
      },
    });

    const outputs = Array.isArray(result) ? result : [result];
    const code = outputs
      .flatMap((output) => ('output' in output ? output.output : []))
      .map((chunk) => ('code' in chunk ? chunk.code : ''))
      .join('\n');
    expect(code).toContain('Production');
    expect(code).not.toMatch(/StyleModule|queueMicrotask/);
  }, 60_000);
});
