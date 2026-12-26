// Critère B : une faute à la fois dans la page `.tsrx` entière ; on compare la
// position attendue (le mot fautif) à celle que rapporte `tsc`. La page est
// restaurée après chaque cas.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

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
  [
    'texte réactif',
    '(yield* order()).customer',
    '(yield* order()).custmer',
    'custmer',
  ],
  ['dans un gabarit', '(yield* order()).city', '(yield* order()).cty', 'cty'],
  ['clé de @for', 'key order.id)', 'key order.idd)', 'idd'],
  [
    'source de @for',
    'of LoadingOrdersView.recentOrders.settledValue',
    'of LoadingOrdersView.recentOrders.settledVal',
    'settledVal',
  ],
  [
    'condition de @if',
    '(yield* order()).sent',
    '(yield* order()).snet',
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
    '<dispatchReceipt\n                  orderId=',
    '<dispatchReceipt\n                  orderIdd=',
    'orderIdd',
  ], // écart connu : signalé sur la balise, comme l'hyperscript sur l'objet
  [
    'type d’une propriété de composant',
    '<dispatchRecentOrderButton\n                  orderId={(yield* order()).id}',
    '<dispatchRecentOrderButton\n                  orderId={(yield* order()).city}',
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
    '{(yield* order()).amount}</span>',
    '{(yield* order()).amount</span>',
    '<',
  ],
  [
    'refus : @if sans nom',
    "@if ('orderSent', (yield* order()).sent)",
    '@if ((yield* order()).sent)',
    '(yield',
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
    if (start < 0) throw new Error(`introuvable : ${from}`);
    const changed =
      original.slice(0, start) + to + original.slice(start + from.length);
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
