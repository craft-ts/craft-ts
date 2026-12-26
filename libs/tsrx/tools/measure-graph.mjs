// Critère C : le graphe statique avec la page en hyperscript, en `.tsrx`, puis
// avec le TypeScript que le compilateur produit, posé comme un fichier `.ts`.
// `dependency-graph.ts` n'est pas modifié.
// Usage : npx tsx --tsconfig tsconfig.base.json libs/tsrx/tools/measure-graph.mjs
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { analyzeDependencyGraph } from '../../dev-tools/src/scripts/dependency-graph.ts';
import { compile } from '../src/compile.ts';

const folder = 'apps/demo/src/app/examples';
const routes = 'apps/demo/src/app/app.routes.ts';
const page = `${folder}/tsrx/loading-orders-tsrx.tsrx`;
const copy = `${folder}/tsrx/loading-orders-tsrx.ts`;
const original = readFileSync(routes, 'utf8');

const graph = () =>
  analyzeDependencyGraph({
    rootDir: process.cwd(),
    tsConfigFilePath: 'apps/demo/tsconfig.graph.json',
  });

/** Ce qui touche la page : ses nœuds, et les arêtes qui partent ou arrivent. */
const aroundPage = ({ nodes, edges }) => {
  const own = new Set(
    nodes
      .filter((node) => JSON.stringify(node).includes('examples/tsrx/'))
      .map((node) => node.id),
  );
  return (
    [
      ...[...own].map((id) => `nœud ${id}`),
      ...edges
        .filter((edge) => own.has(edge.from) || own.has(edge.to))
        .map((edge) => `arête ${edge.from} -${edge.kind}-> ${edge.to}`),
    ]
      // Les helpers sont identifiés par leur décalage dans le fichier.
      .map((line) =>
        line.replaceAll(process.cwd() + '/', '').replace(/#\d+/g, '#…'),
      )
      .sort()
  );
};

const measure = (label, code) => {
  if (code !== undefined) {
    writeFileSync(copy, code);
    writeFileSync(
      routes,
      original.replace('loading-orders-tsrx.tsrx', 'loading-orders-tsrx'),
    );
  }
  try {
    const result = graph();
    const lines = aroundPage(result);
    console.log(
      `${label} : ${result.nodes.length} nœuds, ${result.edges.length} arêtes, ${result.diagnostics.length} diagnostics ; autour de la page : ${lines.length} lignes`,
    );
    return lines;
  } finally {
    writeFileSync(routes, original);
    rmSync(copy, { force: true });
  }
};

const hyperscript = measure(
  'hyperscript',
  readFileSync(`${folder}/component/loading-orders.ts`, 'utf8')
    .replaceAll("from './", "from '../component/")
    .replaceAll(
      'export const loadingOrders ',
      'export const loadingOrdersTsrx ',
    )
    .replaceAll(
      "craftComponent('loadingOrders'",
      "craftComponent('loadingOrdersTsrx'",
    ) + '\nexport default loadingOrdersTsrx;\n',
);
const tsrx = measure('.tsrx tel quel');
const compiled = measure(
  'TypeScript compilé',
  compile(readFileSync(page, 'utf8'), page).code,
);

const diff = (label, lines) => {
  const missing = hyperscript.filter((line) => !lines.includes(line));
  const extra = lines.filter((line) => !hyperscript.includes(line));
  console.log(
    `\n${label} contre hyperscript : ${missing.length} manquante(s), ${extra.length} en trop`,
  );
  for (const line of missing) console.log(`  - ${line}`);
  for (const line of extra) console.log(`  + ${line}`);
};
diff('.tsrx', tsrx);
diff('compilé', compiled);
