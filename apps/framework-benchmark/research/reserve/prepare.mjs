#!/usr/bin/env node
// Écrit une racine pour `page-lab.mjs` : une COPIE de travail des bibliothèques,
// avec la mise en réserve des vues. `libs/` n'est pas modifié.
//
//   node apps/framework-benchmark/research/reserve/prepare.mjs <racine> [drapeaux]
//   PAGE_VARIANTS="reserve=craft-page@<racine>"
//
// Sans drapeau : la variante mesurée (aucun compteur). Drapeaux, pour les
// contrôles seulement :
//   controle     compte les liaisons exécutées, dont celles d'une zone gelée
//   vivante      témoin négatif : vue détachée, gel coupé
//   perime       témoin négatif : le dégel oublie les effets périmés
//   sansreserve  aucune vue marquée : le moteur copié se comporte comme libs/
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const depot = resolve(ici, '../../../..');
const [cible, ...drapeaux] = process.argv.slice(2);
if (!cible) throw new Error('Usage: prepare.mjs <racine> [drapeaux]');
for (const drapeau of drapeaux)
  if (!['controle', 'vivante', 'perime', 'sansreserve'].includes(drapeau))
    throw new Error(`Drapeau inconnu : ${drapeau}`);
const racine = resolve(cible);
// La racine est effacée : elle reste sous tmp/.
if (relative(join(depot, 'tmp'), racine).startsWith('..'))
  throw new Error(`La racine doit être sous ${join(depot, 'tmp')}`);

const lire = (chemin) => readFile(chemin, 'utf8');
const alienPaquet = join(depot, 'node_modules/alien-signals');
const { version } = JSON.parse(await lire(join(alienPaquet, 'package.json')));
if (version !== '3.2.1')
  throw new Error(`alien-signals ${version} : écrit pour 3.2.1`);

await rm(racine, { recursive: true, force: true });
for (const lib of ['core', 'component', 'style'])
  await cp(join(depot, 'libs', lib, 'src'), join(racine, 'libs', lib, 'src'), {
    recursive: true,
    filter: (chemin) => !/\.(spec|test)\.ts$/.test(chemin),
  });

/** Chaque remplacement exige exactement une occurrence. */
async function corriger(fichier, paires, depuis = join(racine, fichier)) {
  let source = await lire(depuis);
  for (const [avant, apres] of paires) {
    const occurrences = source.split(avant).length - 1;
    if (occurrences !== 1)
      throw new Error(`${fichier} : ${occurrences} occurrence(s) de\n${avant}`);
    source = source.replace(avant, () => apres);
  }
  await mkdir(dirname(join(racine, fichier)), { recursive: true });
  await writeFile(join(racine, fichier), source);
}

// -- Le noyau réactif : une copie d'alien-signals qui connaît les zones -------

const hote = 'libs/core/src/lib/host';
const gel = drapeaux.includes('vivante') ? 'undefined' : 'zoneGelee(e.zone)';
const paires = [
  ["from './system.mjs'", "from 'alien-signals/system'"],
  [
    'const queued = [];\n',
    `const queued = [];\n${await lire(join(ici, 'zones.mjs.txt'))}`,
  ],
  [
    '        fn,\n        cleanup: undefined,',
    '        fn,\n        zone: zoneCourante,\n        ordre: ++ordre,\n        cleanup: undefined,',
  ],
  [
    'function run(e) {\n    const flags = e.flags;',
    `function run(e) {
    const flags = e.flags;
    if (e.zone !== undefined) {
        const gelee = ${gel};
        if (gelee !== undefined) {
            if (flags)
                gelee.perimes.push(e);
            return;
        }
    }`,
  ],
  [
    '        const prevSub = setActiveSub(e);\n        try {\n            ++cycle;\n            ++runDepth;',
    '        const prevSub = setActiveSub(e);\n        const zoneAvant = zoneCourante;\n        try {\n            ++cycle;\n            ++runDepth;\n            zoneCourante = e.zone;',
  ],
  [
    '            --runDepth;\n            activeSub = prevSub;\n            e.flags &= ~4;\n            purgeDeps(e);',
    '            --runDepth;\n            zoneCourante = zoneAvant;\n            activeSub = prevSub;\n            e.flags &= ~4;\n            purgeDeps(e);',
  ],
];
if (drapeaux.includes('perime'))
  paires.push([
    '        queued[queuedLength++] = e;\n    if (!batchDepth',
    '        void e;\n    if (!batchDepth',
  ]);
await corriger(
  join(hote, 'alien-reserve.mjs'),
  paires,
  join(alienPaquet, 'esm/index.mjs'),
);
await corriger(join(hote, 'craft-signal.ts'), [
  ["} from 'alien-signals';", "} from './alien-reserve.mjs';"],
]);
// Un second importateur d'alien-signals échapperait aux zones.
for (const fichier of await readdir(join(racine, 'libs'), { recursive: true }))
  if (
    fichier.endsWith('.ts') &&
    /from 'alien-signals'/.test(await lire(join(racine, 'libs', fichier)))
  )
    throw new Error(`libs/${fichier} importe encore alien-signals`);

// -- L'interpréteur : if et for gardent la vue quittée ------------------------

const interp = 'libs/component/src/lib/render/interpreter';
const alien = '../../../../../core/src/lib/host/alien-reserve.mjs';
await corriger(join(interp, 'control-flow-rendered-nodes.ts'), [
  [
    "  removeNode,\n} from './host-nodes';",
    `  removeNode,
  detachRange,
  reattachRange,
  type NativeHolder,
} from './host-nodes';
import { creerZone, dansZone, geler, degeler } from '${alien}';`,
  ],
  // forNode : une zone par ligne, une réserve par clé.
  [
    '  renderEffect?: EffectRef;\n  rendered: boolean;',
    '  renderEffect?: EffectRef;\n  zone?: any;\n  holder?: NativeHolder;\n  rendered: boolean;',
  ],
  [
    '  private emptyView: FragmentRenderedNode | undefined;',
    `  private emptyView: FragmentRenderedNode | undefined;
  private readonly reserves = new Map<unknown, ForRenderedEntry>();

  private quitter(entry: ForRenderedEntry): void {
    if (!(this.node as any).reserve) {
      entry.renderEffect?.destroy();
      entry.view.destroy();
      return;
    }
    geler(entry.zone);
    entry.holder = detachRange(
      this.context.renderer,
      entry.view.firstNode(),
      entry.view.lastNode(),
    );
    this.reserves.set(entry.key, entry);
  }

  private reprendre(key: unknown): ForRenderedEntry | undefined {
    const entry = this.reserves.get(key);
    if (entry === undefined) return undefined;
    this.reserves.delete(key);
    // Dans le lot de la réconciliation : rien ne tourne avant le rattachement.
    degeler(entry.zone);
    return entry;
  }`,
  ],
  [
    '        let items = this.readSource();\n',
    `        let items = this.readSource();
        // Une ligne en réserve avec un ancien gabarit sera rendue à nouveau.
        if (itemTemplateChanged)
          for (const entry of this.reserves.values()) entry.rendered = false;
`,
  ],
  [
    '      this.entries.forEach((entry) => {\n        entry.renderEffect?.destroy();\n        entry.view.destroy();\n      });',
    '      this.entries.forEach((entry) => this.quitter(entry));',
  ],
  [
    '      if (!next.has(key)) {\n        entry.renderEffect?.destroy();\n        entry.view.destroy();\n      }',
    '      if (!next.has(key)) this.quitter(entry);',
  ],
  [
    'let entry = previous.get(key);',
    'let entry = previous.get(key) ?? this.reprendre(key);',
  ],
  [
    '          rendered: false,\n          pendingContext: undefined,',
    '          rendered: false,\n          zone: (this.node as any).reserve ? creerZone() : undefined,\n          pendingContext: undefined,',
  ],
  [
    '      } else if (\n        this.context.renderer.nextOf(entry.view.lastNode()) !== before',
    `      } else if (entry.holder !== undefined) {
        // moveBefore() suit le parent courant de la plage : ici, le porteur.
        reattachRange(
          this.context.renderer,
          entry.holder,
          before,
          this.parent,
        );
        entry.holder = undefined;
      } else if (
        this.context.renderer.nextOf(entry.view.lastNode()) !== before`,
  ],
  [
    '  private renderEntry(entry: ForRenderedEntry): void {',
    `  private renderEntry(entry: ForRenderedEntry): void {
    if (entry.zone) dansZone(entry.zone, () => this.rendreEntree(entry));
    else this.rendreEntree(entry);
  }

  private rendreEntree(entry: ForRenderedEntry): void {`,
  ],
  // destroy() libère aussi les réserves.
  [
    '        for (const entry of this.entries.values()) {',
    '        for (const entry of [\n          ...this.entries.values(),\n          ...this.reserves.values(),\n        ]) {',
  ],
  // ifNode : la zone est celle de la vue.
  [
    `        this.view.patchChildren(this.children());
      },
      () => this.view.patchChildren([]),
    );
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'if'`,
    `        if ((this.node as any).reserve) this.basculer();
        else this.view.patchChildren(this.children());
      },
      () => this.view.patchChildren([]),
    );
  }

  private zone: any;
  private holder: NativeHolder | undefined;

  private basculer(): void {
    if (this.node.whenFalse)
      throw new Error('Mise en réserve : ifNode avec whenFalse non traité.');
    const renderer = this.context.renderer;
    if (this.active) {
      if (this.holder !== undefined) {
        const end = this.view.lastNode();
        reattachRange(renderer, this.holder, end, renderer.parentOf(end)!);
        this.holder = undefined;
      }
      this.zone ??= creerZone();
      dansZone(this.zone, () => this.view.patchChildren(this.children()));
      if (this.zone.gelee) degeler(this.zone);
    } else if (this.zone !== undefined && !this.zone.gelee) {
      geler(this.zone);
      // Seulement ce qui est entre les deux commentaires du ifNode.
      const first = renderer.nextOf(this.view.firstNode())!;
      const end = this.view.lastNode();
      if (first === end) return;
      let last = first;
      for (
        let node = renderer.nextOf(first);
        node !== null && node !== end;
        node = renderer.nextOf(node)
      )
        last = node;
      this.holder = detachRange(renderer, first, last);
    }
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'if'`,
  ],
]);

// -- Compteur des contrôles, posé ailleurs que le gel -------------------------

if (drapeaux.includes('controle'))
  await corriger(join(interp, 'template-bindings.ts'), [
    [
      'let templateGeneratorDepth = 0;',
      `import { zoneActive, zoneGelee } from '${alien}';
const compte: any = ((globalThis as any).__reserve ??= {
  liaisons: 0,
  gelees: 0,
  noms: {},
});
let templateGeneratorDepth = 0;`,
    ],
    [
      '  private readonly clear?: () => void;\n  constructor(',
      '  private readonly clear?: () => void;\n  private readonly zone: any = zoneActive();\n  private readonly nom: string;\n  constructor(',
    ],
    [
      '    this.clear = clear;\n    this.context = context;',
      '    this.clear = clear;\n    this.nom = name;\n    this.context = context;',
    ],
    [
      '  private evaluate(): void {',
      `  private evaluate(): void {
    compte.liaisons++;
    if (zoneGelee(this.zone)) {
      compte.gelees++;
      compte.noms[this.nom] = (compte.noms[this.nom] ?? 0) + 1;
    }`,
    ],
  ]);

const zones = drapeaux.includes('sansreserve')
  ? []
  : ['onBoard', 'onFiles', 'onNotes', 'rows'];
const index = join(racine, 'libs/component/src/index.ts');
const facade = await lire(join(ici, 'facade.ts.txt'));
await writeFile(
  index,
  (await lire(index)) +
    facade.replace('__ZONES__', () => JSON.stringify(zones)),
);
console.log(racine);
