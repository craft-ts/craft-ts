import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from './compile.ts';
import { TsrxCompileError } from './error.ts';
import {
  edited,
  faults,
  hyperscriptPage,
  refused,
  routes,
  service,
  typeArguments,
  style,
  writings,
} from './guarantees.fixture.ts';

const workspace = join(import.meta.dirname, '../../..');

type Diagnostic = { file: string; line: number; code: string };

let folder: string;
let diagnostics: Diagnostic[];
let output: string;
const sources = new Map<string, string>();

function write(name: string, text: string) {
  sources.set(name, text);
  writeFileSync(join(folder, name), text);
}

/** La seule ligne, à partir de 1, où le texte apparaît. */
function lineOf(source: string, at: string): number {
  const found = source
    .split('\n')
    .flatMap((text, line) => (text.includes(at) ? [line + 1] : []));
  expect(found, `« ${at} » désigne une seule ligne`).toHaveLength(1);
  return found[0];
}

// Un seul lancement de `tsc` pour les pages témoins et toutes les fautes, dans les
// deux écritures : chacune a sa copie de la page et de ses routes.
beforeAll(() => {
  // Sous `apps/demo` : le mappeur et le compilateur s'y résolvent.
  folder = mkdtempSync(join(workspace, 'apps/demo/tmp-tsrx-guarantees-'));
  write('service.ts', service);
  write('style.ts', style);
  for (const { prefix, page } of writings) {
    write(`${prefix}-witness.tsrx`, page);
    write(
      `${prefix}-witness.routes.ts`,
      routes.replace('__PAGE__', `${prefix}-witness.tsrx`),
    );
    faults.forEach(({ edits }, index) => {
      const name = `${prefix}-fault${index}`;
      write(`${name}.tsrx`, edited(page, edits));
      write(`${name}.routes.ts`, routes.replace('__PAGE__', `${name}.tsrx`));
    });
  }
  write('hs-witness.ts', hyperscriptPage);
  write('hs-witness.routes.ts', routes.replace('__PAGE__', 'hs-witness'));
  [...faults, refused].forEach(({ hyperscript }, index) => {
    write(`hs-fault${index}.ts`, edited(hyperscriptPage, hyperscript.edits));
    write(
      `hs-fault${index}.routes.ts`,
      routes.replace('__PAGE__', `hs-fault${index}`),
    );
  });
  for (const [name, text] of Object.entries(typeArguments)) write(name, text);
  write(
    'tsconfig.json',
    JSON.stringify({
      extends: '../tsconfig.json',
      contentMappers: [
        { package: '@tsrx/content-mapper', extensions: ['.tsrx'] },
      ],
      tsrx: { compiler: '@craft-ts/tsrx' },
      compilerOptions: { types: [], skipLibCheck: true, noEmit: true },
      files: [],
      include: ['*.ts', '*.tsrx'],
      exclude: ['*.spec.ts'],
    }),
  );

  const run = spawnSync(
    process.execPath,
    [
      join(workspace, 'tools/tsc.mjs'),
      '-p',
      join(folder, 'tsconfig.json'),
      '--pretty',
      'false',
      '--runExternalCode',
    ],
    { cwd: folder, encoding: 'utf8', maxBuffer: 1 << 26 },
  );
  output = `${run.stdout}${run.stderr}`;
  diagnostics = [
    ...output.matchAll(/^(\S+?)\((\d+),\d+\): error (TS(?:RX)?\d+)/gm),
  ].map(([, file, line, code]) => ({
    file: file.split('/').at(-1) ?? file,
    line: Number(line),
    code,
  }));
}, 120_000);

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const of = (file: string) =>
  diagnostics.filter((diagnostic) => diagnostic.file === file);

describe.each(writings)('garanties de types, $writing', ({ prefix, page }) => {
  it('ne dit rien de la page témoin ni de ses routes', () => {
    expect(of(`${prefix}-witness.tsrx`), output).toEqual([]);
    expect(of(`${prefix}-witness.routes.ts`), output).toEqual([]);
    expect(of('service.ts'), output).toEqual([]);
    expect(of('style.ts'), output).toEqual([]);
  });

  it.each(faults.map((fault, index) => ({ ...fault, index })))(
    'signale : $name',
    ({ index, at, code, in: where }) => {
      const file = `${prefix}-fault${index}${where ? '.routes.ts' : '.tsrx'}`;
      const line = lineOf(sources.get(file) ?? '', at);

      expect(of(file), output).toContainEqual({ file, line, code });
    },
  );

  it(`refuse à la compilation : ${refused.name}`, () => {
    const source = edited(page, refused.edits);

    expect(() => compile(source, 'page.tsrx')).toThrow(TsrxCompileError);
    expect(() => compile(source, 'page.tsrx')).toThrow(
      `(page.tsrx:${lineOf(source, refused.at)}:`,
    );
  });
});

describe('témoin hyperscript', () => {
  it('ne dit rien de la page témoin ni de ses routes', () => {
    expect(of('hs-witness.ts'), output).toEqual([]);
    expect(of('hs-witness.routes.ts'), output).toEqual([]);
  });

  it.each(faults.map((fault, index) => ({ ...fault, index })))(
    'signale avec le même code : $name',
    ({ index, code, in: where, hyperscript }) => {
      const file = `hs-fault${index}${where ? '.routes.ts' : '.ts'}`;
      const line = lineOf(sources.get(file) ?? '', hyperscript.at);

      expect(of(file), output).toContainEqual({ file, line, code });
    },
  );

  it(`refuse aussi : ${refused.name}`, () => {
    const file = `hs-fault${faults.length}.ts`;
    const line = lineOf(sources.get(file) ?? '', refused.hyperscript.at);

    expect(
      of(file).map((diagnostic) => diagnostic.line),
      output,
    ).toContain(line);
  });
});

describe('arguments de type d’un composant', () => {
  it.each(['box', 'row'])('%s : accepte le cas valide', (name) => {
    expect(of(`${name}-valid.tsrx`), output).toEqual([]);
  });

  it.each([
    ['box-wrong', 'TS2322'],
    ['box-unknown', 'TS2304'],
    ['row-wrong', 'TS2322'],
  ])('%s : %s, comme dans un `.ts`', (name, code) => {
    for (const file of [`${name}.tsrx`, `${name}-witness.ts`])
      expect(
        of(file).map((diagnostic) => diagnostic.code),
        output,
      ).toEqual([code]);
  });
});
