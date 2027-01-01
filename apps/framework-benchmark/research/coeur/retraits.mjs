// Sonde C0 : les retraits « rejeu et outils », posés à la construction par un
// greffon Vite dans la copie du moteur. Aucun fichier n'est modifié sur disque.
// Chaque remplacement est un motif exact qui doit se trouver une seule fois ;
// sinon la construction échoue. Une autre copie du moteur fait donc échouer le
// greffon : c'est voulu.
//
// Les retraits donnent une borne haute, pas un gain promis : ils coupent des
// fonctions (rejeu, outils, transfert serveur, hydratation, localisateurs).
const C = 'libs/core/src/lib/';
const R = 'libs/component/src/lib/render/interpreter/';

export const RETRAITS = {
  registre: {
    retire:
      'Registre des primitives : adresse, occurrence, entrée et effet changeWatch par état ou requête.',
    casse:
      'Transfert serveur vers navigateur, points de reprise, rejeu, garde de boucle.',
    remplacements: [
      [
        `${C}craft-primitive-registry.ts`,
        `export function ɵregisterCraftPrimitive(
  options: RegisterOptions,
): CraftPrimitiveRegistration {
`,
        `export function ɵregisterCraftPrimitive(
  options: RegisterOptions,
): CraftPrimitiveRegistration {
  if (1) return SANS_REGISTRE;
`,
      ],
      [
        `${C}craft-primitive-registry.ts`,
        '/** Only `forNode` names a segment',
        `const SANS_REGISTRE: CraftPrimitiveRegistration = { link: () => undefined };
/** Only \`forNode\` names a segment`,
      ],
    ],
  },
  methodes: {
    retire:
      'Registre des méthodes de rejeu : adresse et inscription par méthode.',
    casse: 'Le rejeu.',
    remplacements: [
      [
        `${C}craft-method-replay-registry.ts`,
        `  invoke: CraftReplayMethod,
): void {
  try {`,
        `  invoke: CraftReplayMethod,
): void {
  if (1) return;
  try {`,
      ],
    ],
  },
  instantanes: {
    retire:
      'Lecteurs d’instantané des états et des computed, registre d’instantané des insertions, suivi des effets actifs.',
    casse:
      'takeAppSnapshot et le panneau des outils. Le même travail dans query.ts reste (une requête par page).',
    remplacements: [
      [
        `${C}state.ts`,
        `  const insertionSnapshotRegistry = new InsertionSnapshotRegistry();`,
        `  const insertionSnapshotRegistry = null as any;`,
      ],
      [
        `${C}state.ts`,
        `      provideInsertionSnapshotRegistry(insertionSnapshotRegistry),
`,
        ``,
      ],
      [
        `${C}state.ts`,
        `  const snapshotRegistry = injector
    ? ɵinjectAppSnapshotRegistryIn(injector)
    : (() => {
        try {
          return ɵinjectAppSnapshotRegistry();
        } catch {
          return null;
        }
      })();`,
        `  const snapshotRegistry = null as any;`,
      ],
      [
        `${C}state.ts`,
        `  const hostTagList: readonly string[] = injector
    ? (injector.get(ɵHOST_TAG_LIST, null) ?? [])
    : (() => {
        try {
          return inject(ɵHOST_TAG_LIST, { optional: true }) ?? [];
        } catch {
          return [];
        }
      })();`,
        `  const hostTagList: readonly string[] = [];`,
      ],
      [
        `${C}state.ts`,
        `  const destroyRef = injector
    ? injector.get(DestroyRef, null)
    : (() => {
        try {
          return inject(DestroyRef, { optional: true });
        } catch {
          return null;
        }
      })();`,
        `  const destroyRef = null as any;`,
      ],
      [
        `${C}craft-computed.ts`,
        `  const registry = ɵinjectAppSnapshotRegistry();`,
        `  const registry = null as any;`,
      ],
      [
        `${C}craft-effect.ts`,
        `  const registry = ɵinjectAppSnapshotRegistryIn(ownerInjector);`,
        `  const registry = null as any;`,
      ],
      [
        `${C}craft-effect.ts`,
        `    this.registry = owner.registry;
    this.registry?.ɵtrackActiveEffect(this);`,
        ``,
      ],
    ],
  },
  liens: {
    retire: 'Cibles de rejeu : un lien et une entrée de WeakMap par élément.',
    casse: 'Capture et résolution de cible du rejeu.',
    remplacements: [
      [
        `${C}craft-replay-target.ts`,
        `): ɵCraftReplayTargetRecord {
  const record = new ReplayTargetRecord(element, address, stable, tree);`,
        `): ɵCraftReplayTargetRecord {
  if (1) return SANS_LIEN;
  const record = new ReplayTargetRecord(element, address, stable, tree);`,
      ],
      [
        `${C}craft-replay-target.ts`,
        `/** @internal Release an association made by`,
        `const SANS_LIEN = { element: undefined, stable: true, tree: undefined } as never;
/** @internal Release an association made by`,
      ],
    ],
  },
  contexte: {
    retire:
      'Contexte d’exécution des méthodes : un injecteur par insertion, un fournisseur et un toString par méthode.',
    casse:
      'injectStateMethodRuntimeContext et ses sœurs, exportées par core : fonction publique. D’où la borne stricte.',
    remplacements: [
      [
        `${C}insertion-runtime.ts`,
        `  if (!methodRuntimeContext) return parent;`,
        `  if (1) return parent;`,
      ],
    ],
  },
  etiquettes: {
    retire:
      'Étiquettes d’hôte et numéros d’instance ; l’injecteur state:, method: ou computed: qui ne porterait qu’elles.',
    casse:
      'Adresses, noms dans les journaux et dans les messages de cycle, corrélation. Ce qui était détruit avec l’injecteur fondu l’est avec son parent.',
    remplacements: [
      [
        `${C}craft-service/service-runtime.ts`,
        `  let parentDestroyRef: DestroyRef | null = null;
  try {
    parentDestroyRef`,
        // Seuls ces trois préfixes : aucun appelant ne détruit leur injecteur.
        // insertSelect et les formulaires détruisent le leur.
        `  if (extraProviders.length === 0 && /^(state|method|computed):/.test(hostName)) return injector;
  let parentDestroyRef: DestroyRef | null = null;
  try {
    parentDestroyRef`,
      ],
      [
        `${C}craft-service/service-runtime.ts`,
        `  const mergedTags = ɵmergeHostTags(injector, () =>
    options.instanced
      ? \`\${hostName}#\${(ɵinjectComponentRegister() ?? ɵfallbackComponentRegister).next()}\`
      : hostName,
  );
`,
        ``,
      ],
      [
        `${C}craft-service/service-runtime.ts`,
        `      ɵprovideHostName(hostName),
      { provide: ɵHOST_TAG_LIST, useValue: mergedTags },
`,
        ``,
      ],
      [`${C}craft-effect.ts`, `    owner.ɵprepareOwnerTags();`, ``],
      [
        `${C}craft-effect.ts`,
        `    : ɵmergeHostTags(ownerInjector, () => source);`,
        `    : [source];`,
      ],
      [
        `${R}component-rendered-node.ts`,
        `    const ambient =
      injector === this.environmentInjector ? this.ownAmbient : undefined;
    const wrappers = ambient?.targetWrappers;`,
        `    const ambient =
      injector === this.environmentInjector ? this.ownAmbient : undefined;
    const wrappers = ambient?.targetWrappers;
    if (wrappers !== undefined && wrappers.length === 0) return;`,
      ],
    ],
  },
  identite: {
    retire:
      'Identité de rendu par élément, composant, forNode, ifNode et ligne.',
    casse: 'Hydratation, rendu serveur, deferNode.',
    remplacements: [
      [
        `${C}craft-render-identity.ts`,
        `  second?: Segment,
): CraftRenderIdentity {
`,
        `  second?: Segment,
): CraftRenderIdentity {
  if (1) return parent;
`,
      ],
    ],
  },
  enveloppes: {
    retire:
      'Recherche des enveloppes de fonctions, des observateurs de lecture et des enveloppes de service tant que rien n’est déclaré.',
    casse:
      'Rien, sauf si une application pose le jeton à la main sans passer par les fonctions provide*.',
    remplacements: [
      [
        `${C}fn-wrapper.ts`,
        `export function injectFnWrapper(): FnFactoryAdapter {
`,
        `export function injectFnWrapper(): FnFactoryAdapter {
  if (!enveloppeDeclaree) return IDENTITY_ADAPTER;
`,
      ],
      [
        `${C}fn-wrapper.ts`,
        `const IDENTITY_ADAPTER:`,
        `let enveloppeDeclaree = false;
const IDENTITY_ADAPTER:`,
      ],
      [
        `${C}fn-wrapper.ts`,
        `  return { provide: FN_WRAPPER,`,
        `  enveloppeDeclaree = true;
  return { provide: FN_WRAPPER,`,
      ],
      [
        `${C}fn-wrapper.ts`,
        `  return { provide: FN_WRAP_OBSERVER,`,
        `  enveloppeDeclaree = true;
  return { provide: FN_WRAP_OBSERVER,`,
      ],
      [
        `${C}reactive-read.ts`,
        `export function ɵinjectReactiveReadObservers(): readonly ReactiveReadObserver[] {
`,
        `let observateurDeclare = false;
const SANS_OBSERVATEUR: readonly ReactiveReadObserver[] = [];
export function ɵinjectReactiveReadObservers(): readonly ReactiveReadObserver[] {
  if (!observateurDeclare) return SANS_OBSERVATEUR;
`,
      ],
      [
        `${C}reactive-read.ts`,
        `  return { provide: REACTIVE_READ_OBSERVERS,`,
        `  observateurDeclare = true;
  return { provide: REACTIVE_READ_OBSERVERS,`,
      ],
      [
        `${C}craft-generator-runtime.ts`,
        `  const wrappers = injector.get(
    SERVICE_YIELD_WRAPPER as never,
    [] as readonly ServiceYieldWrapper[],
  );`,
        `  if (!enveloppeServiceDeclaree)
    return untracked(() => request.resolve(injector, hostScope));
  const wrappers = injector.get(
    SERVICE_YIELD_WRAPPER as never,
    [] as readonly ServiceYieldWrapper[],
  );`,
      ],
      [
        `${C}craft-generator-runtime.ts`,
        `export const SERVICE_YIELD_WRAPPER = Object.freeze({});`,
        `export const SERVICE_YIELD_WRAPPER = Object.freeze({});
let enveloppeServiceDeclaree = false;`,
      ],
      [
        `${C}craft-generator-runtime.ts`,
        `  return { provide: SERVICE_YIELD_WRAPPER,`,
        `  enveloppeServiceDeclaree = true;
  return { provide: SERVICE_YIELD_WRAPPER,`,
      ],
    ],
  },
  noms: {
    retire: 'Attribut data-craft-name et noms de contenu des localisateurs.',
    casse:
      'Localisateurs, scènes de test, sélecteur de repli du rejeu. Une mesure ne doit donc pas viser [data-craft-name].',
    remplacements: [
      [
        `${R}element-rendered-node.ts`,
        `      if (nextNode.localName === undefined) {
        renderer.removeAttribute(this.node, 'data-craft-name');
      } else {
        renderer.setAttribute(this.node, 'data-craft-name', nextNode.localName);
      }
`,
        ``,
      ],
      [
        `${R}element-rendered-node.ts`,
        `    setCraftLocatorContentNames(
      this.node,
      directCraftContentNames(nextNode.children),
    );
`,
        ``,
      ],
    ],
  },
};

export const NOMS = Object.keys(RETRAITS);

/** Hors borne : ce n'est pas du rejeu. Ne s'ajoute jamais à la borne. */
export const HORS_BORNE = {
  'hors-borne-membres': [
    [
      `${C}state.ts`,
      `createStateRef(name, config, scopeProviders, ...insertions),
      )`,
      `createStateRef(name, config, scopeProviders, ...insertions), {
        markMembers: false,
      })`,
    ],
  ],
};

const sans = (nom) => NOMS.filter((autre) => autre !== nom);

/** Les noms de configuration que `greffonDe` accepte. */
export const CONFIGURATIONS = [
  'borne',
  'borne-stricte',
  ...NOMS.map((nom) => `sans-${nom}`),
  ...NOMS.map((nom) => `borne-moins-${nom}`),
  ...Object.keys(HORS_BORNE),
];

function remplacementsDe(configuration) {
  const de = (noms) =>
    noms.flatMap((nom) => RETRAITS[nom].remplacements.map((r) => [nom, ...r]));
  if (configuration === 'borne') return de(NOMS);
  if (configuration === 'borne-stricte') return de(sans('contexte'));
  if (HORS_BORNE[configuration])
    return HORS_BORNE[configuration].map((r) => [configuration, ...r]);
  const [, prefixe, nom] =
    /^(sans-|borne-moins-)(.+)$/.exec(configuration) ?? [];
  if (!RETRAITS[nom])
    throw new Error(`Configuration inconnue : ${configuration}`);
  return de(prefixe === 'sans-' ? [nom] : sans(nom));
}

/**
 * Le greffon d'une liste de `[nom, fichier, avant, après]`. Il échoue si un
 * motif n'est pas trouvé exactement une fois, et si tous n'ont pas été posés.
 */
export function greffonDeRemplacements(liste, etiquette) {
  const poses = new Set();
  return {
    name: `retraits:${etiquette}`,
    enforce: 'pre',
    buildStart() {
      poses.clear();
    },
    transform(code, id) {
      const chemin = id.split('?')[0];
      let sortie = code;
      liste.forEach(([nom, fichier, avant, apres], rang) => {
        if (!chemin.endsWith(`/${fichier}`)) return;
        const trouves = sortie.split(avant).length - 1;
        if (trouves !== 1)
          this.error(
            `${nom} : motif trouvé ${trouves} fois dans ${fichier}\n${avant.slice(0, 120)}`,
          );
        sortie = sortie.replace(avant, () => apres);
        poses.add(rang);
      });
      return sortie === code ? undefined : { code: sortie, map: null };
    },
    buildEnd(erreur) {
      if (!erreur && poses.size !== liste.length)
        this.error(
          `retraits ${etiquette} : ${poses.size}/${liste.length} posés`,
        );
    },
  };
}

/** Un greffon neuf par construction. */
export function greffonDe(configuration) {
  return greffonDeRemplacements(remplacementsDe(configuration), configuration);
}

// --- Comptes ---------------------------------------------------------------

/**
 * `[compte, fichier, motif, place, condition]`. `place` : 'avant' ou 'apres' le
 * motif. Aucun motif n'est ôté par un retrait : le compteur se pose après eux.
 */
const COMPTES = [
  ['etats', `${C}state.ts`, `  const extraProviders = scopeProviders;`],
  [
    'computed_nommes',
    `${C}craft-computed.ts`,
    `  assertInCraftContext(craftComputed);`,
  ],
  ['methodes', `${C}craft-method.ts`, `  assertInCraftContext(craftMethod);`],
  [
    'entrees_registre',
    `${C}craft-primitive-registry.ts`,
    `    const occurrence = (this.occurrences.get(base) ?? 0) + 1;`,
  ],
  [
    'effets_changeWatch',
    `${C}craft-primitive-registry.ts`,
    `  const changeWatch = effectInjector`,
    'avant',
    'effectInjector',
  ],
  [
    'normalisations_adresse',
    `${C}craft-primitive-registry.ts`,
    `export function ɵnormalizePrimitiveAddress(address: string): string {
`,
    'apres',
  ],
  [
    'methodes_rejeu',
    `${C}craft-method-replay-registry.ts`,
    `    this.methods.set(address, method);`,
  ],
  [
    'injecteurs',
    `${C}host/craft-injector.ts`,
    `    this.declarations = declarations;
    this.parent = parent;`,
  ],
  [
    'injecteurs_detruits',
    `${C}host/craft-injector.ts`,
    `    this.flags |= DESTROYED;`,
  ],
  [
    'appels_injecteur_etiquete',
    `${C}craft-service/service-runtime.ts`,
    `  let parentDestroyRef: DestroyRef | null = null;
  try {`,
  ],
  [
    'onDestroy_destroyRef',
    `${C}host/craft-compat.ts`,
    `    state.callbacks.push(callback);`,
  ],
  [
    'onDestroy_injecteur',
    `${C}host/craft-injector.ts`,
    `  ɵonDestroy(callback: () => void): void {
`,
    'apres',
  ],
  [
    'onDestroy_injecteur_premier',
    `${C}host/craft-injector.ts`,
    `  ɵonDestroyFirst(callback: () => void): void {
`,
    'apres',
  ],
  ['effets_crees', `${C}host/craft-signal.ts`, `  const stop = effect(() => {`],
  [
    'effets_arretes',
    `${C}host/craft-signal.ts`,
    `    stopped = true;
    stop();`,
    'avant',
    '!stopped',
  ],
  [
    'effets_rendu',
    `${C}craft-effect.ts`,
    `    this.name = name;
    this.owner = owner;`,
  ],
  [
    'effets_craftEffect',
    `${C}craft-effect.ts`,
    `  assertInCraftContext(craftEffect);`,
  ],
  [
    'lecteurs_instantane',
    `${C}take-app-snapshot.ts`,
    `    const id = this.nextReaderId++;`,
  ],
  [
    'lecteurs_instantane_etat',
    `${C}state.ts`,
    `  if (snapshotRegistry && destroyRef) {
`,
    'apres',
  ],
  [
    'liens_rejeu',
    `${C}craft-replay-target.ts`,
    `  recordsVersion++;
  recordByElement.set(element, record);`,
  ],
  [
    'identites',
    `${C}craft-render-identity.ts`,
    `    this.parent = parent;
    this.segments = segments;`,
  ],
  [
    'recherches_enveloppe',
    `${C}fn-wrapper.ts`,
    `  const wrappers =
    inject(FN_WRAPPER`,
  ],
  [
    'recherches_observateur',
    `${C}reactive-read.ts`,
    `    return (
      inject(
        REACTIVE_READ_OBSERVERS`,
  ],
  [
    'recherches_enveloppe_service',
    `${C}craft-generator-runtime.ts`,
    `  const wrappers = injector.get(
    SERVICE_YIELD_WRAPPER`,
  ],
  [
    'generateurs_pilotes',
    `${C}craft-generator-runtime.ts`,
    `  const injector = injectorInput;`,
  ],
  [
    'composants',
    `${R}component-rendered-node.ts`,
    `    this.component = component;
    this.context = context;`,
  ],
  [
    'elements',
    `${R}element-rendered-node.ts`,
    `    this.node = node;
    this.tag = tag;
    this.context = context;`,
  ],
  ['facades_proxy', `${C}reactive-read.ts`, `  let facade: unknown;`],
];

export const NOMS_DES_COMPTES = COMPTES.map(([nom]) => nom);

/**
 * Le greffon des comptes : chaque point atteint ajoute 1 à `globalThis.__c`.
 * À poser après le greffon des retraits, sur une construction non minifiée.
 */
export function compteur() {
  return greffonDeRemplacements(
    COMPTES.map(([nom, fichier, motif, place = 'avant', condition]) => {
      const ligne = `((globalThis as any).__c ??= {}).${nom} = ((globalThis as any).__c.${nom} ?? 0) + 1;\n`;
      const compte = condition ? `if (${condition}) ${ligne}` : ligne;
      return [
        nom,
        fichier,
        motif,
        place === 'apres' ? motif + compte : compte + motif,
      ];
    }),
    'comptes',
  );
}
