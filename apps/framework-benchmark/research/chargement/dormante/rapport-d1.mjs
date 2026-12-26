// Rassemble les gestes, les poids, les contrôles, les deux séries et la charge
// dans `mesures/d1.json`, et applique les règles du plan à l'étape D1.
//
//   node apps/framework-benchmark/research/chargement/dormante/rapport-d1.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE, ROUTES } from './commun.mjs';

const lire = (nom) => readFileSync(join(RACINE, 'tmp/chargement', nom), 'utf8');
const json = (nom) => JSON.parse(lire(nom));
const chargement = json('d1-chargement.json');
const visite = json('d1-visite.json');
const poids = json('poids.json');
const gestes = json('d1-gestes.json');
if (!visite.fini) throw new Error('série B2 non finie');

const arrondi = (x) => Math.round(x * 100) / 100;
const mediane = (l) => {
  const t = [...l].sort((a, b) => a - b);
  const m = t.length >> 1;
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
};
const resume = (l) => ({
  mediane: arrondi(mediane(l)),
  min: arrondi(Math.min(...l)),
  max: arrondi(Math.max(...l)),
});
const sha = (fichier) =>
  createHash('sha256')
    .update(readFileSync(join(import.meta.dirname, fichier)))
    .digest('hex');
const dernier = (nom) => lire(nom).trim().split('\n').at(-1);

// B1 : gain par passe, la référence étant toujours prise à son affichage.
const gains = {};
for (const [route, a] of Object.entries(chargement.temoin.agregats)) {
  const ref = a.ref.thread.passes;
  const gain = (variante, colonne, colonneRef = 'thread') =>
    a[variante][colonne].passes.map((x, i) =>
      arrondi((1 - x / a.ref[colonneRef].passes[i]) * 100),
    );
  const E = Math.max(...a.aa.thread.ecartParPasse.map(Math.abs));
  const decide = gain('dormante-repos', 'threadTelecharge');
  gains[route] = {
    referenceMs: a.ref.thread.mediane,
    temoinMaximalPourcent: E,
    seuilDeLecturePourcent: arrondi(3 * E),
    decide: {
      quoi: 'dormante-repos, jusqu’à la fin du téléchargement',
      parPasse: decide,
      ...resume(decide),
      lisible: Math.min(...decide) > 3 * E,
      abandon: Math.min(...decide) < 35,
      ref,
    },
    aCote: {
      reposAffichage: resume(gain('dormante-repos', 'thread')),
      reposFenetre400ms: resume(gain('dormante-repos', 'repos', 'repos')),
      reposProcessus: resume(
        gain('dormante-repos', 'processusTelecharge', 'processus'),
      ),
      dormanteAffichage: resume(gain('dormante', 'thread')),
      dormanteProcessus: resume(gain('dormante', 'processus', 'processus')),
    },
  };
}

// B2 : par route et geste, puis le témoin par bloc.
const toutes = Object.values(visite.visites);
const GRANDEURS = {
  delai: (v) => v.delai,
  visible: (v) => v.visible,
  dom: (v) => v.dom,
};
const premiereVisite = {};
for (const route of Object.keys(ROUTES)) {
  premiereVisite[route] = {};
  for (const geste of ['immediat', 'apres5s']) {
    const de = (variante) =>
      toutes.filter(
        (v) =>
          v.route === route && v.geste === geste && v.variante === variante,
      );
    const cellule = (premiereVisite[route][geste] = { variantes: {} });
    for (const variante of ['ref', 'aa', 'dormante', 'dormante-repos']) {
      const l = de(variante);
      const faites = l.filter((v) => !v.perdu);
      const champs = (f) => resume(faites.map(f));
      cellule.variantes[variante] = {
        visites: l.length,
        gestesPerdus: l.length - faites.length,
        ecouteurPoseAuContenuVisible: l.filter((v) => v.ecouteurPose).length,
        delai: champs(GRANDEURS.delai),
        visible: champs(GRANDEURS.visible),
        dom: champs(GRANDEURS.dom),
        fcp: champs((v) => v.fcp),
        gesteApresVisible: champs((v) => v.gesteA - v.visible),
        avantRequetes: champs((v) => v.avant.requetes),
        avantOctets: champs((v) => v.avant.octets),
        avantJs: champs((v) => v.avant.js),
        apresRequetes: champs((v) => v.apres.requetes),
        apresOctets: champs((v) => v.apres.octets),
        apresJs: champs((v) => v.apres.js),
        jsAvantEtalementMs: champs((v) => v.jsAvantEtalementMs ?? 0),
      };
    }
    cellule.temoin = {};
    cellule.contreReference = {};
    for (const [nom, f] of Object.entries(GRANDEURS)) {
      const parBloc = [0, 1, 2].map((bloc) => {
        const m = (variante) =>
          mediane(
            de(variante)
              .filter((v) => v.bloc === bloc && !v.perdu)
              .map(f),
          );
        return arrondi((m('aa') / m('ref') - 1) * 100);
      });
      const E = Math.max(...parBloc.map(Math.abs));
      cellule.temoin[nom] = {
        parBlocPourcent: parBloc,
        maximalPourcent: E,
        seuilDeLecturePourcent: arrondi(3 * E),
      };
      const ref = cellule.variantes.ref[nom];
      for (const variante of ['dormante', 'dormante-repos']) {
        const x = cellule.variantes[variante][nom];
        (cellule.contreReference[variante] ??= {})[nom] = Object.fromEntries(
          ['mediane', 'max'].map((k) => {
            const ecart = arrondi((x[k] / ref[k] - 1) * 100);
            return [
              k,
              { ecartPourcent: ecart, lisible: Math.abs(ecart) > 3 * E },
            ];
          }),
        );
      }
    }
  }
}

const parRoute = {};
for (const route of Object.keys(ROUTES)) {
  const cinq = premiereVisite[route].apres5s.variantes['dormante-repos'];
  const immediat = premiereVisite[route].immediat;
  const reserve = immediat.contreReference['dormante-repos'].dom;
  parRoute[route] = {
    gain: {
      seuilAbandonPourcent: 35,
      minimum: gains[route].decide.min,
      lisible: gains[route].decide.lisible,
      abandon: gains[route].decide.abandon,
    },
    clicApres5s: {
      seuilMs: 200,
      mediane: cinq.delai.mediane,
      pireCas: cinq.delai.max,
      abandon: cinq.delai.max > 200,
    },
    reserveClicImmediat: {
      seuilPourcent: 20,
      mediane: reserve.mediane,
      pireCas: reserve.max,
      signalee: [reserve.mediane, reserve.max].some(
        (x) => x.ecartPourcent > 20 && x.lisible,
      ),
    },
  };
}
const perdus = toutes.filter((v) => v.perdu).length;
const conditions = [
  'libs/core/src/lib/craft-router-outlet.ts:847-848 : le rendu serveur de /slow-page lève « getElementById is not a function »',
  'libs/core/src/lib/local-storage-persister.ts:132 et :165 : différer la restauration pendant l’hydratation (/query/1, deuxième visite)',
  'détecter à la construction les routes qui agissent seules (liste manuelle AGIT_SEULE dans preparer.mjs)',
  'liste de transfert d’état écrite route par route (dormante/serveur.ts.txt)',
];
const echecsGestes = gestes.echecs ?? null;
const abandons = [];
for (const [route, d] of Object.entries(parRoute)) {
  if (d.gain.abandon) abandons.push(`gain sous 35 % sur ${route}`);
  if (d.clicApres5s.abandon)
    abandons.push(`clic à 5 s au-delà de 200 ms sur ${route}`);
}
if (perdus) abandons.push(`${perdus} geste(s) perdu(s) en première visite`);
const nonConcluant = Object.values(parRoute).some((d) => !d.gain.lisible);
const decision = abandons.length
  ? 'abandon'
  : nonConcluant
    ? 'non-concluant'
    : conditions.length
      ? 'prête sous conditions'
      : 'prête';

const sortie = {
  etape: 'D1 : page dormante, suite',
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: RACINE })
    .toString()
    .trim(),
  chromium: chargement.chromium,
  node: chargement.node,
  empreintes: {
    dossiers: Object.fromEntries(
      chargement.variantes.map((v) => [v.nom, v.sha256]),
    ),
    ecouteurDormante: sha('ecouteur.js.txt'),
    ecouteurRepos: sha('ecouteur-repos.js.txt'),
  },
  charge: {
    serie1: lire('d1-serie1.charge').trim().split('\n'),
    serie2: lire('d1-serie2.charge').trim().split('\n'),
  },
  decision: {
    selonMaSerie: decision,
    abandons,
    conditions,
    parRoute,
    gestesPerdusEnPremiereVisite: perdus,
  },
  gains,
  premiereVisite,
  poids,
  controles: {
    c2: dernier('d1-exec2/controle-c2.log'),
    dormanteRepos: dernier('d1-exec2/controle-repos.log'),
    gestes: dernier('d1-exec2/gestes.log'),
    echecsGestes,
  },
  // Les DOM complets (4 Mo) restent sous `tmp/` : chaînes coupées à 300 signes.
  gestes,
  serieChargement: chargement,
  seriePremiereVisite: visite,
};
writeFileSync(
  join(import.meta.dirname, '../mesures/d1.json'),
  `${JSON.stringify(sortie, (_, x) =>
    typeof x === 'string' && x.length > 300 ? `${x.slice(0, 300)}…` : x,
  )}\n`,
);
console.log(JSON.stringify({ decision: sortie.decision, gains }, null, 1));
