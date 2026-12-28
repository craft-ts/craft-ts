import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { lintTsrx, sourceOffset } from './lint.ts';

const workspace = join(import.meta.dirname, '../../..');
const oxlint = join(workspace, 'node_modules/.bin/oxlint');

// Les accents avant les fautes : Oxlint compte en octets, `.tsrx` en caractères.
const page = `import { craftComponent } from '@craft-ts/component';

// Une page à fautes, écrite en français accentué : « éàç ».
export default craftComponent('page', () =>
  <section>
    <button node="task-start" type="button">Démarrer</button>
    <button node="task-start" type="button">Arrêter</button>
    <button node="sans-type">Sans type</button>
    <img src="photo.png" />
  </section>,
);
`;

let project: string;

beforeEach(() => {
  // Sous `apps/demo` : ses règles s'appliquent et ses modules s'y résolvent.
  project = mkdtempSync(join(workspace, 'apps/demo/tmp-tsrx-lint-'));
  mkdirSync(join(project, 'src/app/examples'), { recursive: true });
  writeFileSync(
    join(project, 'tsconfig.json'),
    JSON.stringify({ extends: '../tsconfig.json' }),
  );
  writeFileSync(join(project, 'src/app/examples/page.tsrx'), page);
});

afterEach(() => rmSync(project, { recursive: true, force: true }));

const temporary = () =>
  readdirSync(project, { recursive: true, encoding: 'utf8' }).filter((path) =>
    path.includes('tsrx-lint-'),
  );

describe('lint des .tsrx', () => {
  it('rapporte chaque faute à sa ligne et ne laisse rien', () => {
    const diagnostics = lintTsrx({ project, oxlint, cwd: workspace });
    const found = diagnostics.map(
      ({ line, code }) => `${line} ${code.replace(/^.*\((.*)\)$/, '$1')}`,
    );

    expect(found).toContain('7 template-element-name-unique');
    expect(found).toContain('8 button-has-type');
    expect(found).toContain('9 img-has-alt');
    expect(
      diagnostics.every((d) => d.file.endsWith('src/app/examples/page.tsrx')),
    ).toBe(true);
    expect(temporary()).toEqual([]);
  }, 60_000);

  it('refuse les conditions de JSX ordinaire, comme en hyperscript', () => {
    writeFileSync(
      join(project, 'src/app/examples/page.tsrx'),
      `import { craftComponent } from '@craft-ts/component';

export default craftComponent('page', (inputs: { readonly many: boolean }) =>
  <section>
    {inputs.many ? <p>many</p> : <p>one</p>}
    {inputs.many && <p>many</p>}
  </section>,
);
`,
    );

    const lines = lintTsrx({ project, oxlint, cwd: workspace })
      .filter(({ code }) => code.includes('prefer-craft-template-blocks'))
      .map(({ line }) => line);

    expect(lines).toEqual([5, 6]);
  }, 60_000);

  it('rapporte un refus du compilateur à sa ligne', () => {
    writeFileSync(
      join(project, 'src/app/examples/page.tsrx'),
      'const a = 1;\nconst b = <style />;\n',
    );

    expect(lintTsrx({ project, oxlint, cwd: workspace })).toMatchObject([
      { line: 2, severity: 'error', code: 'tsrx' },
    ]);
    expect(temporary()).toEqual([]);
  });

  it('ne laisse rien quand Oxlint ne se lance pas', () => {
    expect(() =>
      lintTsrx({ project, oxlint: join(project, 'absent'), cwd: workspace }),
    ).toThrow('Oxlint n’a pas rendu de rapport');
    expect(temporary()).toEqual([]);
  });

  it('rend au morceau précédent un signe ajouté par le compilateur', () => {
    const positions = [
      {
        sourceStart: 10,
        sourceLength: 3,
        generatedStart: 0,
        generatedLength: 3,
      },
    ];

    expect(sourceOffset(positions, 1)).toBe(11);
    expect(sourceOffset(positions, 5)).toBe(10);
  });
});
