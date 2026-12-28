// Critère B : une faute à la fois dans la page `.tsrx` entière ; on compare la
// position attendue (le mot fautif) à celle que rapporte `tsc`. La page est
// restaurée après chaque cas.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { replaced } from './replaced.mjs';

const page = 'apps/demo/src/app/examples/tsrx/loading-orders-tsrx.tsrx';
const original = readFileSync(page, 'utf8');

// [nom, texte à remplacer, remplacement, mot attendu dans le remplacement, occurrence]
const cases = [
  ['propriété d’une classe', 'class={ui.panel}', 'class={ui.panell}', 'panell'],
  [
    'référence dans un attribut',
    'recentOrders.isLoading}',
    'recentOrders.isLoadin}',
    'isLoadin',
  ],
  [
    'gestionnaire de clic',
    'recentOrders.refresh}',
    'recentOrders.refreh}',
    'refreh',
  ],
  ['texte réactif', '{order.customer}', '{order.custmer}', 'custmer'],
  ['dans un générateur', 'yield* order.id()', 'yield* order.idd()', 'idd'],
  ['clé de @for', 'key order.id)', 'key order.idd)', 'idd'],
  [
    'source de @for',
    'recentOrders.orderRows)',
    'recentOrders.orderRow)',
    'orderRow)',
  ],
  [
    'condition de @if',
    "'orderSent', order.sent",
    "'orderSent', order.snet",
    'snet',
  ],
  [
    'condition de @else if',
    'dispatchOrder.select(',
    'dispatchOrder.selec(',
    'selec',
  ],
  [
    'propriété de composant mal écrite',
    '<dispatchReceipt orderId=',
    '<dispatchReceipt orderIdd=',
    'orderIdd',
  ], // écart connu : signalé sur la balise, comme l'hyperscript sur l'objet
  [
    'type d’une propriété de composant',
    '<dispatchRecentOrderButton orderId={order.id}',
    '<dispatchRecentOrderButton orderId={order.customer}',
    'orderId',
  ],
  [
    'dans un rappel d’expression',
    'class={ui.status}>Actu',
    'class={ui.statu}>Actu',
    'statu',
  ],
  ['syntaxe : balise mal fermée', '</ul>', '</ol>', '</'],
  [
    'syntaxe : accolade oubliée',
    '{order.amount}</span>',
    '{order.amount</span>',
    '<',
  ],
  [
    'refus : @if sans nom',
    "@if ('orderSent', order.sent)",
    '@if (!order.sent)',
    '!order',
  ],
  [
    'refus : <style>',
    '<div class={ui.body}>',
    '<div class={ui.body}>\n      <style>p { color: red }</style>',
    '<style',
  ],
  ['refus : spread', 'node="refreshRecentOrders"', '{...extra}', '{'],
];

const place = (text, offset) => {
  const before = text.slice(0, offset).split('\n');
  return `${before.length}:${before.at(-1).length + 1}`;
};

let exact = 0;
try {
  for (const [name, from, to, word] of cases) {
    const start = original.indexOf(from);
    const changed = replaced(original, from, to);
    if (!to.includes(word)) throw new Error(`introuvable : ${word}`);
    const expected = place(changed, start + to.indexOf(word));
    writeFileSync(page, changed);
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
    const all = `${run.stdout}${run.stderr}`
      .split('\n')
      .filter((line) => /error/.test(line));
    const lines = all.filter((line) => line.startsWith(`${page}(`));
    const first = lines[0] ?? '(aucune erreur dans la page)';
    const found = /\((\d+),(\d+)\)/.exec(first);
    const at = found ? `${found[1]}:${found[2]}` : '-';
    if (at === expected) exact++;
    console.log(
      `${at === expected ? 'OK ' : 'ECART'} ${name} : attendu ${expected}, obtenu ${at} (${lines.length} dans la page, ${all.length - lines.length} ailleurs)`,
    );
    console.log(`      ${first.replace(/^[^(]*/, '').slice(0, 220)}`);
  }
} finally {
  writeFileSync(page, original);
}
console.log(`${exact}/${cases.length} positions exactes`);
