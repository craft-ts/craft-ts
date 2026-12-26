// Critère A : le type de la page `.tsrx` est exactement celui de l'hyperscript.
// Le nom du composant fait partie du type, et la copie en porte un autre (il doit
// être unique à l'exécution) : on compare une copie temporaire sous le nom
// d'origine, jamais montée. Un témoin modifié vérifie que la comparaison échoue.
// Usage : node libs/tsrx/tools/measure-type-equality.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const folder = 'apps/demo/src/app/examples/tsrx';
const source = readFileSync(`${folder}/loading-orders-tsrx.tsrx`, 'utf8');
const page = `${folder}/same-name.tsrx`;
const spec = `${folder}/same-name.types.spec.ts`;

const check = (label, code) => {
  writeFileSync(page, code.replaceAll('loadingOrdersTsrx', 'loadingOrders'));
  const { stdout } = spawnSync(
    process.execPath,
    [
      'tools/tsc.mjs',
      ...['-p', 'apps/demo/tsconfig.spec.json', '--noEmit'],
      ...['--pretty', 'false', '--runExternalCode'],
    ],
    { encoding: 'utf8', env: { ...process.env, GOMEMLIMIT: '4GiB' } },
  );
  const errors = stdout.split('\n').filter((line) => line.includes('error TS'));
  console.log(`${label} : ${errors.length} erreur(s)`);
  for (const error of errors) console.log(`  ${error.slice(0, 200)}`);
  return errors.length;
};

try {
  writeFileSync(
    spec,
    `import type { Equal, Expect } from 'test-type';
import type { loadingOrders as hyperscript } from '../component/loading-orders';
import type { loadingOrders as tsrx } from './same-name.tsrx';

type IsAny<T> = 0 extends 1 & T ? true : false;

export type NotAny = Expect<Equal<IsAny<typeof tsrx>, false>>;
export type SameAsHyperscript = Expect<Equal<typeof tsrx, typeof hyperscript>>;
`,
  );
  const same = check('page .tsrx contre hyperscript', source);
  const altered = source.replace(
    '<div class={ui.body}>',
    '<div class={ui.body}><span />',
  );
  const control = check('témoin avec un élément de plus', altered);
  process.exitCode = same === 0 && altered !== source && control > 0 ? 0 : 1;
} finally {
  rmSync(page, { force: true });
  rmSync(spec, { force: true });
}
