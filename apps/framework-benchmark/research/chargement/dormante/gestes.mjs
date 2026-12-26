// Partie A de l'étape D1 : les gestes faits application endormie, comparés à
// l'état final de la référence après le même geste, et la preuve que la variante
// candidate n'évalue rien avant le premier geste. Après `preparer.mjs` :
//
//   node apps/framework-benchmark/research/chargement/dormante/gestes.mjs
//
// Sortie : `tmp/chargement/d1-gestes.json`, écrite après chaque geste ; un
// relancement reprend là où il s'est arrêté si rien n'a changé (`--neuf` pour
// tout refaire, `--filtre <texte>` pour quelques gestes). Code 1 si la candidate
// a un écart non prévu. Les écarts de la dormante de C2 sont seulement classés.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import {
  ARGUMENTS_CHROMIUM,
  DOSSIERS,
  RACINE,
  ROUTES,
  ecouterErreurs,
  servir,
} from './commun.mjs';

const { neuf, filtre } = parseArgs({
  options: {
    neuf: { type: 'boolean', default: false },
    filtre: { type: 'string', default: '' },
  },
}).values;

const VARIANTES = ['ref', 'dormante', 'dormante-repos'];
const CANDIDATE = 'dormante-repos';
const SORTIE = join(RACINE, 'tmp/chargement/d1-gestes.json');
const VIDE = '{"version":1,"values":{},"queries":{}}';
// Marge sur la distance d'un défilement tactile : un pas du geste. Doigt
// immobilisé, on observe 385 px le plus souvent, 394 parfois.
const TOLERANCE_PX = 20;
const attendre = (ms) => new Promise((d) => setTimeout(d, ms));

// --- Ce que fait chaque geste -------------------------------------------------

const present = (selecteur) =>
  `!!document.querySelector(${JSON.stringify(selecteur)})`;
const texte = (t) =>
  `document.querySelector('main')?.textContent.includes(${JSON.stringify(t)})`;
const chemin = (c) => `location.pathname === ${JSON.stringify(c)}`;
const taches = `[...document.querySelectorAll('[data-craft-name=TodoTitle]')].map((e) => e.textContent)`;
const tacheAjoutee = (t) =>
  `${taches}.length === 3 && ${taches}[2] === ${JSON.stringify(t)} && !location.search`;

const LIEN_VARS = 'a[data-craft-name=cardLink][href="/css-vars/required"]';
const SAISIE = '[data-craft-name=TodoNameToAddInput]';
const LETTRES = 'abcdefghijklmnopqrst';
const LOGIN_OK = texte('Login form submitted.');

const connexion = (valider) => async (page) => {
  await page.click('#email');
  await page.keyboard.type('a@b.co');
  await page.click('#password');
  await page.keyboard.type('secret1');
  if (valider === 'clic') await page.click('[data-craft-name=submit]');
  else await page.keyboard.press('Enter');
};
const frappeLente = async (page) => {
  await page.click(SAISIE);
  await page.keyboard.type(LETTRES, { delay: 150 });
};
// « L'application connaît le texte » : on le soumet ensuite.
const soumettreTache = (page) => page.click('[data-craft-name=AddTodoButton]');

const defiler = async (page) => {
  const cdp = await page.context().newCDPSession(page);
  const toucher = (type, y) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x: 200, y }],
    });
  await toucher('touchStart', 600);
  for (let y = 580; y >= 200; y -= 20) {
    await toucher('touchMove', y);
    await attendre(16);
  }
  // Doigt immobile avant de le lever : sans cela l'inertie fait varier la
  // distance d'une fois à l'autre (la référence seule : de 449 à 469 px).
  for (let i = 0; i < 10; i++) {
    await toucher('touchMove', 200);
    await attendre(30);
  }
  await toucher('touchEnd');
  await attendre(1000);
};

/**
 * `retard` : après l'affichage, les fichiers correspondants sont retenus `ms`,
 * pour que le geste soit fait application endormie. `aCheval` : la frappe doit
 * commencer endormie et finir éveillée. `seule` : la candidate se réveille sans
 * geste. `prevu` : écarts admis de la candidate, avec leur raison.
 */
const GESTES = [
  {
    cas: 'A1',
    nom: 'lien interne /css-vars',
    route: '/css-vars',
    faire: (p) => p.click(LIEN_VARS),
    attendu: chemin('/css-vars/required'),
  },
  {
    cas: 'A1',
    nom: 'lien interne /view-transitions',
    route: '/view-transitions',
    faire: (p) => p.click('a[href="/view-transitions/ember"]'),
    // Le contenu final, pas la seule URL : un squelette précède la page.
    attendu: `${chemin('/view-transitions/ember')} && ${texte('Warm coals glowing')}`,
    apres: 4000,
  },
  {
    cas: 'A1',
    nom: 'lien puis Précédent',
    route: '/css-vars',
    faire: (p) => p.click(LIEN_VARS),
    attendu: chemin('/css-vars/required'),
    ensuite: (p) => p.goBack(),
    attenduEnsuite: chemin('/css-vars'),
  },
  {
    cas: 'A1',
    nom: 'lien interne sur /slow-page',
    route: '/slow-page',
    pret: texte('Report generated at'),
    faire: (p) => p.click('[data-craft-name=quietLink]'),
    attendu: chemin('/slow-page/quiet'),
    apres: 3500,
  },
  {
    cas: 'A2',
    nom: 'formulaire vide soumis',
    route: '/login-form',
    faire: (p) => p.click('[data-craft-name=submit]'),
    attendu: `document.activeElement?.id === 'email' && !location.search`,
  },
  {
    cas: 'A2',
    nom: 'formulaire rempli puis clic',
    route: '/login-form',
    faire: connexion('clic'),
    attendu: LOGIN_OK,
  },
  {
    cas: 'A2',
    nom: 'formulaire rempli puis Entrée',
    route: '/login-form',
    faire: connexion('entree'),
    attendu: LOGIN_OK,
  },
  {
    cas: 'A2',
    nom: 'tâche ajoutée par Entrée',
    route: '/full-demo',
    faire: async (p) => {
      await p.click(SAISIE);
      await p.keyboard.type('abc');
      await p.keyboard.press('Enter');
    },
    attendu: tacheAjoutee('abc'),
  },
  {
    cas: 'A3',
    nom: 'texte posé sans focus, puis clic ailleurs',
    route: '/full-demo',
    faire: async (p, variante) => {
      // La référence, déjà éveillée, reçoit l'événement que toute saisie donne.
      await p.evaluate(
        ([s, evenement]) => {
          const champ = document.querySelector(s);
          champ.value = 'pose';
          if (evenement)
            champ.dispatchEvent(new Event('input', { bubbles: true }));
        },
        [SAISIE, variante === 'ref'],
      );
      await p.click('main p');
    },
    attendu: `document.querySelector('${SAISIE}').value === 'pose'`,
    ensuite: soumettreTache,
    attenduEnsuite: tacheAjoutee('pose'),
  },
  {
    cas: 'A3',
    nom: 'frappe pendant le réveil, tous les .js retardés',
    route: '/full-demo',
    faire: frappeLente,
    retard: { motif: /\.js$/, ms: 1500 },
    aCheval: true,
    attendu: `document.querySelector('${SAISIE}').value === '${LETTRES}'`,
    ensuite: soumettreTache,
    attenduEnsuite: tacheAjoutee(LETTRES),
  },
  {
    cas: 'A3',
    nom: 'frappe pendant le réveil, seul le fichier de route retardé',
    route: '/full-demo',
    faire: frappeLente,
    retard: { motif: /\/full-demo-[^/]*\.js$/, ms: 1500 },
    aCheval: true,
    attendu: `document.querySelector('${SAISIE}').value === '${LETTRES}'`,
    ensuite: soumettreTache,
    attenduEnsuite: tacheAjoutee(LETTRES),
  },
  {
    cas: 'A3',
    nom: 'choix dans une liste (selectOption)',
    route: '/list-with-pagination',
    pret: present('[data-craft-name=PageSize]'),
    faire: (p) => p.selectOption('[data-craft-name=PageSize]', '8'),
    attendu: `location.search === '?pageSize=8'`,
    apres: 2500,
  },
  {
    cas: 'A4',
    nom: 'appui tactile sur +1',
    route: '/counter',
    tactile: true,
    faire: (p) => p.tap(ROUTES['/counter'].bouton),
    attendu: ROUTES['/counter'].fini,
  },
  {
    cas: 'A4',
    nom: 'appui tactile sur un lien interne',
    route: '/css-vars',
    tactile: true,
    faire: (p) => p.tap(LIEN_VARS),
    attendu: chemin('/css-vars/required'),
  },
  {
    cas: 'A4',
    nom: 'défilement tactile',
    route: '/herbier',
    tactile: true,
    faire: defiler,
    attendu: `document.scrollingElement.scrollTop + [...document.querySelectorAll('*')].reduce((n, e) => n + e.scrollTop, 0) > 200`,
  },
  {
    cas: 'A5',
    nom: 'route avec requêtes : réveil sans refaire la requête',
    route: '/slow-page',
    pret: texte('Report generated at'),
    faire: (p) => p.click('main p'),
    attendu: texte('Report generated at'),
    apres: 3500,
    // La candidate et la référence doivent garder l'heure déjà affichée.
    heure: true,
  },
  {
    cas: 'A5',
    nom: '/query/1 sans aucun geste',
    route: '/query/1',
    pret: present('main h1'),
    faire: () => attendre(3500),
    seule: true,
    attendu: texte('"name": "Romain"'),
  },
  {
    cas: 'A5',
    nom: '/query/1, clic « Next user »',
    route: '/query/1',
    pret: present('main h1'),
    faire: async (p) => {
      await attendre(3000);
      await p.click('[data-craft-name=GoToNextUser]');
    },
    seule: true,
    attendu: `${chemin('/query/2')} && ${texte('"name": "Geffrault"')}`,
    apres: 3500,
  },
  {
    cas: 'A5',
    nom: '/query/1, deuxième visite (cache localStorage)',
    route: '/query/1',
    pret: present('main h1'),
    premiereVisite: true,
    faire: async (p) => {
      await p.click('main p');
      await attendre(3000);
    },
    seule: true,
    attendu: texte('"name": "Romain"'),
    prevu: {
      divergences:
        'restauration localStorage pendant l’hydratation (libs/core/src/lib/local-storage-persister.ts:132 et 165)',
    },
  },
];

// --- Relevé --------------------------------------------------------------------

// Avant tout script de la page : note si l'application dormait à chaque geste.
const temoin = () => {
  if (location.protocol !== 'http:') return;
  for (const type of ['pointerdown', 'click', 'keydown', 'input', 'change'])
    addEventListener(
      type,
      (e) => {
        const liste = JSON.parse(sessionStorage.getItem('gestes') ?? '[]');
        liste.push({
          type,
          fiable: e.isTrusted,
          dormante: !!document.getElementById('__CRAFT_TRANSFER__'),
        });
        sessionStorage.setItem('gestes', JSON.stringify(liste));
      },
      true,
    );
};

/**
 * DOM normalisé, comme `controle.mjs` : sans `script`, `link`, commentaires ni
 * `data-craft-hk`, attributs triés. De plus que lui, les classes sont triées :
 * leur ordre dépend des bascules passées et n'a pas d'effet. Les attributs d'état des champs (`value`,
 * `checked`, `selected`) sont écartés : les propriétés sont comparées à part.
 */
const releve = () => {
  const attributs = (e) =>
    [...e.attributes]
      .filter(
        (a) =>
          a.name !== 'data-craft-hk' &&
          !(
            ['value', 'checked', 'selected'].includes(a.name) &&
            e.matches('input,select,textarea,option')
          ),
      )
      .map(
        (a) =>
          ` ${a.name}=${JSON.stringify(
            a.name === 'class'
              ? a.value.split(/\s+/).sort().join(' ')
              : a.value,
          )}`,
      )
      .sort()
      .join('');
  const ecrire = (n) => {
    if (n.nodeType === Node.TEXT_NODE) return n.data.replaceAll('<', '&lt;');
    if (n.nodeType !== Node.ELEMENT_NODE) return '';
    if (n.localName === 'script' || n.localName === 'link') return '';
    return `<${n.localName}${attributs(n)}>${[...n.childNodes].map(ecrire).join('')}</${n.localName}>`;
  };
  const heures = (t) => t.replace(/\d{1,2}:\d{2}:\d{2}( [AP]M)?/g, 'HEURE');
  const actif = document.activeElement;
  return {
    url: location.href.replace(location.origin, ''),
    titre: document.title,
    dom: heures(
      `<html${attributs(document.documentElement)}>${ecrire(document.body)}`,
    ),
    focus: heures(
      `${actif?.localName} ${actif?.getAttribute('data-craft-name') ?? ''} ${actif?.id ?? ''} ${actif?.textContent.slice(0, 30) ?? ''}`,
    ),
    champs: [...document.querySelectorAll('input,select,textarea')].map((c) => [
      c.getAttribute('data-craft-name') ?? c.id,
      c.value,
      c.checked ?? null,
    ]),
    defilement:
      document.scrollingElement.scrollTop +
      [...document.querySelectorAll('*')].reduce((n, e) => n + e.scrollTop, 0),
  };
};
const heureRapport = () =>
  document.body.textContent.match(
    /Report generated at\s*(\d{1,2}:\d{2}:\d{2}(?: [AP]M)?)/,
  )?.[1] ?? null;

// --- Exécution -------------------------------------------------------------------

const serveurs = {};
for (const v of VARIANTES)
  serveurs[v] = await servir(DOSSIERS[v], { cache: true });
const navigateur = await chromium.launch({ args: ARGUMENTS_CHROMIUM });

const sha = (t) => createHash('sha256').update(t).digest('hex').slice(0, 16);
const poids = JSON.parse(
  readFileSync(join(RACINE, 'tmp/chargement/poids.json'), 'utf8'),
);
const empreintes = {
  script: sha(readFileSync(import.meta.filename)),
  ecouteurs: Object.fromEntries(
    ['ecouteur.js.txt', 'ecouteur-repos.js.txt', 'reveil.ts.txt'].map((n) => [
      n,
      sha(readFileSync(join(import.meta.dirname, n))),
    ]),
  ),
  // Sans l'instantané, qui porte des heures.
  fichiers: Object.fromEntries(
    VARIANTES.map((v) => [v, sha([...serveurs[v].fichiers.keys()].join())]),
  ),
};
let sortie = { empreintes, resultats: {} };
if (!neuf && existsSync(SORTIE)) {
  const lue = JSON.parse(readFileSync(SORTIE, 'utf8'));
  if (JSON.stringify(lue.empreintes) === JSON.stringify(empreintes))
    sortie = lue;
}
const ecrire = () => {
  writeFileSync(`${SORTIE}.tmp`, JSON.stringify(sortie, null, 2));
  renameSync(`${SORTIE}.tmp`, SORTIE);
};

async function contexteNeuf(tactile) {
  const contexte = await navigateur.newContext(
    tactile
      ? {
          viewport: { width: 412, height: 800 },
          hasTouch: true,
          isMobile: true,
        }
      : { viewport: { width: 1280, height: 720 } },
  );
  await contexte.addInitScript(temoin);
  return contexte;
}

const jusqua = (page, expression, timeout = 12000) =>
  page
    .waitForFunction(expression, null, { timeout })
    .then(() => true)
    .catch(() => false);
const eveillee = `!document.getElementById('__CRAFT_TRANSFER__')`;

async function jouer(g, variante, serveur = serveurs[variante]) {
  const contexte = await contexteNeuf(g.tactile);
  const dort = variante !== 'ref';
  if (g.premiereVisite) {
    const p = await contexte.newPage();
    await p.goto(serveur.url + g.route, { waitUntil: 'load' });
    await p.waitForSelector('main h1');
    await attendre(500);
    await p.click('main p');
    await attendre(3500);
    await p.close();
  }
  const page = await contexte.newPage();
  const erreurs = ecouterErreurs(page);
  let documents = 0;
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) documents++;
  });
  const depart = Date.now();
  await page.goto(serveur.url + g.route, { waitUntil: 'load' });
  await page.waitForFunction(g.pret ?? present('main h1'), null, {
    timeout: 15000,
  });
  const contenuMs = Date.now() - depart;
  // La deuxième visite agit tôt ; les autres laissent finir le téléchargement.
  await attendre(g.premiereVisite ? 300 : 1500);
  const retard = g.retard ?? { motif: /\.js$/, ms: 1000 };
  await page.route(
    (url) => retard.motif.test(url.pathname),
    async (route) => {
      await attendre(retard.ms);
      await route.continue().catch(() => {});
    },
  );
  const historiqueAvant = await page.evaluate(() => history.length);
  const heureAvant = await page.evaluate(heureRapport);
  await page.evaluate(() => sessionStorage.removeItem('gestes'));

  await g.faire(page, variante);
  const atteint = await jusqua(page, g.attendu);
  // Le défilement, le tap et les clics réveillent : attendre la fin.
  if (dort && !(g.seule && variante === 'dormante' && g.cas === 'A5'))
    await jusqua(page, eveillee);
  await attendre(g.apres ?? 1200);
  const evenements = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('gestes') ?? '[]'),
  );
  const intermediaire = g.ensuite ? await page.evaluate(releve) : null;
  let atteintEnsuite = true;
  if (g.ensuite) {
    await g.ensuite(page);
    atteintEnsuite = await jusqua(page, g.attenduEnsuite);
    await attendre(1200);
  }
  const fiables = evenements.filter((e) => e.fiable);
  const etat = {
    ...(await page.evaluate(releve)),
    historique: [historiqueAvant, await page.evaluate(() => history.length)],
    documents,
    erreurs,
    divergences: await page.evaluate(() => window.__divergences ?? []),
    intermediaire,
    atteint: atteint && atteintEnsuite,
    eveillee: await page.evaluate(eveillee),
    contenuMs,
    // `selectOption` n'émet que des événements non fiables : lire le premier.
    premierEndormi: evenements[0]?.dormante ?? null,
    endormi: fiables.filter((e) => e.dormante).length,
    eveille: fiables.filter((e) => !e.dormante).length,
  };
  if (g.heure) {
    etat.heureAvant = heureAvant;
    etat.heureApres = await page.evaluate(heureRapport);
    etat.heureConservee = !!heureAvant && heureAvant === etat.heureApres;
  }
  await contexte.close();
  return etat;
}

const extrait = (a, b) => {
  let i = 0;
  while (a[i] === b[i]) i++;
  return `caractère ${i} : « ${a.slice(Math.max(0, i - 60), i + 80)} » / « ${b.slice(Math.max(0, i - 60), i + 80)} »`;
};
const CLES = [
  'url',
  'titre',
  'dom',
  'focus',
  'champs',
  'defilement',
  'historique',
  'documents',
  'atteint',
  'erreurs',
  'heureConservee',
];

/** Les écarts d'une variante dormante face à la référence, par clé. */
function ecarts(g, variante, ref, etat) {
  const liste = {};
  if (etat.echec) return { execution: etat.echec };
  const comparer = (a, b, prefixe) => {
    for (const cle of CLES) {
      if (a[cle] === undefined && b[cle] === undefined) continue;
      const [x, y] = [JSON.stringify(a[cle]), JSON.stringify(b[cle])];
      const proche =
        cle === 'defilement' && Math.abs(a[cle] - b[cle]) <= TOLERANCE_PX;
      if (x !== y && !proche)
        liste[prefixe + cle] =
          cle === 'dom' ? extrait(a.dom, b.dom) : `${x} / ${y}`.slice(0, 300);
    }
  };
  comparer(ref, etat, '');
  if (ref.intermediaire && etat.intermediaire)
    comparer(ref.intermediaire, etat.intermediaire, 'intermédiaire.');
  if (etat.divergences.length)
    liste.divergences = etat.divergences.join(' | ').slice(0, 300);
  // Le geste doit bien avoir été fait application endormie.
  const autonome = g.seule && variante === CANDIDATE;
  if (!autonome && g.cas !== 'A5') {
    if (etat.premierEndormi !== true) liste.temoin = 'geste fait éveillée';
    else if (g.aCheval && !(etat.endormi > 0 && etat.eveille > 0))
      liste.temoin = `frappe non à cheval (${etat.endormi}/${etat.eveille})`;
  }
  return liste;
}

const echecs = [];
for (const g of GESTES) {
  if (filtre && !g.nom.includes(filtre)) continue;
  const cle = `${g.cas} ${g.nom}`;
  const r = (sortie.resultats[cle] ??= {});
  for (const variante of VARIANTES) {
    if (r[variante] && !r[variante].echec) continue;
    try {
      r[variante] = await jouer(g, variante);
    } catch (e) {
      r[variante] = { echec: e.message.slice(0, 300) };
    }
    ecrire();
  }
  const { ref } = r;
  if (ref.echec || !ref.atteint || ref.erreurs.length) {
    echecs.push(`${cle} : la référence ne fait pas ce qui est attendu`);
    console.log(`ÉCHEC ${cle} [ref]`, ref.echec ?? ref.erreurs);
    continue;
  }
  for (const variante of VARIANTES.slice(1)) {
    const liste = ecarts(g, variante, ref, r[variante]);
    const prevu = variante === CANDIDATE ? (g.prevu ?? {}) : {};
    const imprevus = Object.keys(liste).filter((k) => !(k in prevu));
    r[variante].ecarts = liste;
    const candidat = variante === CANDIDATE;
    console.log(
      `${!Object.keys(liste).length ? 'identique ' : !candidat ? 'diffère   ' : imprevus.length ? 'ÉCHEC     ' : 'prévu     '} ${cle} [${variante}]`,
      Object.keys(liste).length ? JSON.stringify(liste) : '',
    );
    if (candidat && imprevus.length) echecs.push(`${cle} : ${imprevus}`);
  }
  ecrire();
}

// --- Contrôle négatif : instantané vidé -----------------------------------------
if (!filtre) {
  const g = GESTES.find((x) => x.heure);
  sortie.negatif = {};
  for (const variante of VARIANTES.slice(1)) {
    const serveur = await servir(DOSSIERS[variante]);
    const page = serveur.fichiers.get('/slow-page/index.html').toString();
    const videe = page.replace(
      /(<script id="__CRAFT_TRANSFER__"[^>]*>)[\s\S]*?(<\/script>)/,
      (_, a, b) => `${a}${VIDE}${b}`,
    );
    serveur.fichiers.set('/slow-page/index.html', Buffer.from(videe));
    const etat = await jouer(g, variante, serveur);
    serveur.fermer();
    const ok = videe !== page && etat.divergences.length > 0;
    sortie.negatif[variante] = {
      ok,
      divergences: etat.divergences,
      heureConservee: etat.heureConservee,
    };
    console.log(
      `${ok ? 'ok   ' : 'ÉCHEC'} instantané vidé [${variante}] : ${etat.divergences.length} divergence(s), heure conservée ${etat.heureConservee}`,
    );
    if (!ok) echecs.push(`contrôle négatif ${variante}`);
  }
  ecrire();
}

// --- Rien n'est évalué avant le geste ---------------------------------------------
if (!filtre) {
  sortie.preuve = {};
  for (const route of ['/counter', '/herbier'])
    for (const variante of ['dormante', CANDIDATE]) {
      const serveur = serveurs[variante];
      const contexte = await contexteNeuf(false);
      const page = await contexte.newPage();
      const erreurs = ecouterErreurs(page);
      const cdp = await contexte.newCDPSession(page);
      let analyses = 0;
      cdp.on('Debugger.scriptParsed', (e) => {
        if (e.url.includes('/assets/')) analyses++;
      });
      await cdp.send('Debugger.enable');
      const js = () => serveur.demandes.filter((d) => d.endsWith('.js'));
      serveur.demandes.length = 0;
      await page.goto(serveur.url + route, { waitUntil: 'load' });
      const nombre = poids.routes[route].fichiersPrecharges;
      const attendus = variante === CANDIDATE ? nombre : 0;
      for (let i = 0; i < 100 && js().length < attendus; i++)
        await attendre(100);
      await attendre(1500);
      const avant = {
        jsLivres: js().length,
        jsDistincts: new Set(js()).size,
        modulesAnalyses: analyses,
        ...(await page.evaluate(() => ({
          transfertPresent: !!document.getElementById('__CRAFT_TRANSFER__'),
          divergencesIndefinies: window.__divergences === undefined,
        }))),
      };
      await page.click(ROUTES[route].bouton);
      const fini = await jusqua(page, ROUTES[route].fini);
      await attendre(600);
      const apres = {
        modulesAnalyses: analyses,
        jsDemandesEnPlus: js().length - avant.jsLivres,
        // 0 : aucun octet venu du réseau pour les scripts vus par la page.
        jsTransferesVusParLaPage: await page.evaluate(
          () =>
            performance
              .getEntriesByType('resource')
              .filter((e) => e.name.endsWith('.js') && e.transferSize > 0)
              .length,
        ),
        fini,
      };
      const ok =
        avant.modulesAnalyses === 0 &&
        avant.jsLivres === attendus &&
        avant.jsDistincts === attendus &&
        avant.transfertPresent &&
        avant.divergencesIndefinies &&
        apres.modulesAnalyses > 0 &&
        apres.jsDemandesEnPlus === (variante === CANDIDATE ? 0 : nombre) &&
        fini &&
        !erreurs.length;
      sortie.preuve[`${route} ${variante}`] = { ok, avant, apres, erreurs };
      console.log(
        `${ok ? 'ok   ' : 'ÉCHEC'} preuve ${route} [${variante}]`,
        JSON.stringify({ avant, apres }),
      );
      if (!ok && variante === CANDIDATE) echecs.push(`preuve ${route}`);
      await contexte.close();
    }
  ecrire();
}

for (const v of VARIANTES)
  if (serveurs[v].manquants.length)
    echecs.push(`${v} : 404 ${serveurs[v].manquants.join(' ')}`);
sortie.echecs = echecs;
sortie.date = new Date().toISOString();
ecrire();
await navigateur.close();
for (const s of Object.values(serveurs)) s.fermer();
console.log(`${echecs.length} échec(s) de la candidate`, echecs.join(' ; '));
process.exit(echecs.length ? 1 : 0);
