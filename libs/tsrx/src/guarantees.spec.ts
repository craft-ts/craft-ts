import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from './compile.ts';
import { TsrxCompileError } from './error.ts';
import {
  faults,
  page,
  refused,
  routes,
  service,
  style,
  type Fault,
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

/** La page avec une faute. Un texte absent ferait passer le cas à vide. */
function broken({ name, edits }: Fault): string {
  return edits.reduce((text, [from, to]) => {
    if (!text.includes(from)) throw new Error(`${name} : « ${from} » absent`);
    return text.replace(from, () => to);
  }, page);
}

// Un seul lancement de `tsc` pour la page témoin et toutes les fautes : chacune
// a sa copie de la page et de ses routes.
beforeAll(() => {
  // Sous `apps/demo` : le mappeur et le compilateur s'y résolvent.
  folder = mkdtempSync(join(workspace, 'apps/demo/tmp-tsrx-guarantees-'));
  write('service.ts', service);
  write('style.ts', style);
  write('witness.tsrx', page);
  write('witness.routes.ts', routes.replace('__PAGE__', 'witness'));
  faults.forEach((fault, index) => {
    write(`fault${index}.tsrx`, broken(fault));
    write(
      `fault${index}.routes.ts`,
      routes.replace('__PAGE__', `fault${index}`),
    );
  });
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

describe('garanties de types d’une page .tsrx', () => {
  it('ne dit rien de la page témoin ni de ses routes', () => {
    expect(of('witness.tsrx'), output).toEqual([]);
    expect(of('witness.routes.ts'), output).toEqual([]);
    expect(of('service.ts'), output).toEqual([]);
    expect(of('style.ts'), output).toEqual([]);
  });

  it.each(faults.map((fault, index) => ({ ...fault, index })))(
    'signale : $name',
    ({ index, at, code, in: where }) => {
      const file = where ? `fault${index}.routes.ts` : `fault${index}.tsrx`;
      const line = lineOf(sources.get(file) ?? '', at);

      expect(of(file), output).toContainEqual({ file, line, code });
    },
  );

  it(`refuse à la compilation : ${refused.name}`, () => {
    const source = broken(refused);

    expect(() => compile(source, 'page.tsrx')).toThrow(TsrxCompileError);
    expect(() => compile(source, 'page.tsrx')).toThrow(
      `(page.tsrx:${lineOf(source, refused.at)}:`,
    );
  });
});
