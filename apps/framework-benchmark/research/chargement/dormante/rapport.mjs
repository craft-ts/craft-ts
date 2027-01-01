// Rassemble les deux séries, les poids, les contrôles et la charge dans
// `mesures/c2.json`, et applique les règles du plan à chaque critère.
//
//   node apps/framework-benchmark/research/chargement/dormante/rapport.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE } from './commun.mjs';

const lire = (nom) => readFileSync(join(RACINE, 'tmp/chargement', nom), 'utf8');
const json = (nom) => JSON.parse(lire(nom));
const chargement = json('c2-chargement.json');
const clic = json('c2-clic.json');
const poids = json('poids.json');
const controle = json('c2-controle.json');
const loadavg = (nom) => lire(nom).trim().split('\n');

const decision = {};
for (const [route, a] of Object.entries(chargement.temoin.agregats)) {
  const temoin = a.aa.thread.ecartParPasse;
  const gains = a.dormante.thread.ecartParPasse.map((x) => -x);
  const E = Math.max(...temoin.map(Math.abs));
  decision[route] = {
    gainAuChargement: {
      seuilAbandonPourcent: 35,
      temoinMaximalPourcent: E,
      seuilDeLecturePourcent: 3 * E,
      gainsParPassePourcent: gains,
      gainMinimal: Math.min(...gains),
      lisible: Math.min(...gains) > 3 * E,
      abandon: Math.min(...gains) < 35,
    },
    ecouteur: {
      seuilOctets: 5000,
      gzip: poids.routes[route].ecouteur.gzip,
      abandon: poids.routes[route].ecouteur.gzip > 5000,
    },
    premierClic: {
      seuilMs: 200,
      mediane: clic.routes[route].dormante.dom.mediane,
      pireCas: clic.routes[route].dormante.dom.max,
      abandon: clic.routes[route].dormante.dom.max > 200,
    },
  };
}
const divergence = {
  echecsDesControles: controle.echecs,
  abandon: controle.echecs > 0,
};

writeFileSync(
  join(import.meta.dirname, '../mesures/c2.json'),
  `${JSON.stringify(
    {
      etape: 'C2 : page dormante',
      commit: chargement.commit,
      chromium: chargement.chromium,
      node: chargement.node,
      empreintes: Object.fromEntries(
        chargement.variantes.map((v) => [v.nom, v.sha256]),
      ),
      charge: {
        serie1: loadavg('c2-serie1.charge'),
        serie2: loadavg('c2-serie2.charge'),
      },
      decision: { parRoute: decision, divergence },
      poids,
      controles: controle,
      serie1Chargement: chargement,
      serie2PremierClic: clic,
    },
    null,
    1,
  )}\n`,
);
console.log(JSON.stringify({ decision, divergence }, null, 2));
