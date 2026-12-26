// Critère C : le graphe statique avec la page en hyperscript, en `.tsrx`, puis
// avec le TypeScript que le compilateur produit, posé comme un fichier `.ts`.
// Les `.tsrx` entrent par le mappeur que tsconfig.graph.json déclare.
// Usage : npx tsx --tsconfig tsconfig.base.json libs/tsrx/tools/measure-graph.mjs
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
    runExternalCode: true,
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
        line
          .replaceAll(process.cwd() + '/', '')
          .replace(/#\d+/g, '#…')
          .replaceAll('loading-orders-tsrx.tsrx', 'loading-orders-tsrx.ts'),
      )
      .sort()
  );
};

/** Chaque nœud de la page, avec la ligne du `.tsrx` qu'il désigne. */
const showPositions = ({ nodes }) => {
  const written = readFileSync(page, 'utf8').split('\n');
  for (const node of nodes) {
    if (!node.filePath?.endsWith('loading-orders-tsrx.tsrx')) continue;
    console.log(
      `  ${node.kind} ${node.label} l.${node.line} : ${written[node.line - 1]?.trim()}`,
    );
  }
};

const measure = (label, code) => {
  if (code !== undefined) {
    // Sinon le composant serait compté deux fois.
    renameSync(page, `${page}.hors-mesure`);
    writeFileSync(copy, code);
    writeFileSync(
      routes,
      original.replace('loading-orders-tsrx.tsrx', 'loading-orders-tsrx'),
    );
  }
  try {
    const result = graph();
    if (code === undefined) showPositions(result);
    const lines = aroundPage(result);
    console.log(
      `${label} : ${result.nodes.length} nœuds, ${result.edges.length} arêtes, ${result.diagnostics.length} diagnostics ; autour de la page : ${lines.length} lignes`,
    );
    return lines;
  } finally {
    writeFileSync(routes, original);
    if (code !== undefined) {
      rmSync(copy, { force: true });
      renameSync(`${page}.hors-mesure`, page);
    }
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
const compiledCode = compile(readFileSync(page, 'utf8'), page).code;
const compiled = measure('TypeScript compilé', compiledCode);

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
