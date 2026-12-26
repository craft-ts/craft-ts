// Critère A : chaque faute, injectée seule dans la page `.tsrx`, doit être
// refusée par `tsc`. La page est restaurée après chaque cas.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const page = 'apps/demo/src/app/examples/tsrx/loading-orders-tsrx.tsrx';
const original = readFileSync(page, 'utf8');
const cases = [
  ['témoin : page intacte', '', ''],
  [
    'fournisseur retiré',
    '.pipe(withProviders(() => [provideLoadingOrdersView()]))',
    '',
  ],
  [
    'propriété mal écrite',
    '(yield* order()).customer',
    '(yield* order()).custmer',
  ],
  ['mauvais argument', 'String((yield* order()).id)', '(yield* order()).id'],
];

try {
  for (const [name, from, to] of cases) {
    if (!original.includes(from)) throw new Error(`introuvable : ${from}`);
    writeFileSync(page, original.replace(from, to));
    const run = spawnSync(
      process.execPath,
      [
        'tools/tsc.mjs',
        '-p',
        'apps/demo/tsconfig.app.json',
        '--noEmit',
        '--pretty',
        'false',
        '--runExternalCode',
      ],
      { encoding: 'utf8' },
    );
    const errors = `${run.stdout}${run.stderr}`
      .split('\n')
      .filter((line) => /error TS/.test(line));
    console.log(`${name} : code ${run.status}, ${errors.length} erreur(s)`);
    for (const line of errors) console.log(`  ${line.slice(0, 260)}`);
  }
} finally {
  writeFileSync(page, original);
}
