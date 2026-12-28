// Une petite application écrite en `.tsrx`, et les fautes qu'on y injecte une à
// une. Chaque faute est une garantie que l'hyperscript donne et que `.tsrx` doit
// donner aussi ; `guarantees.spec.ts` vérifie qu'elle est rapportée à sa ligne.

export const service = `import { craftException, craftGen, craftMethod, craftService, craftSleep, mutation, query, state } from '@craft-ts/core';

export const { BoardView, provideBoardView } = craftService(
  { name: 'boardView', providedIn: 'toProvide' },
  function* () {
    yield* state('title', 'Board', function* ({ set }) {
      yield* craftMethod('rename', (title: string) => set(title));
    });
    yield* mutation('send', {
      method: (id: number) => ({ id }),
      identifier: ({ id }) => String(id),
      loader: craftGen(function* ({ params: { id } }) {
        yield* craftSleep(1);
        if (id === 1) return craftException({ _tag: 'CARRIER_UNAVAILABLE' });
        return { label: 'sent' };
      }),
    });
    yield* query('orders', {
      params: () => true,
      loader: function* () {
        yield* craftSleep(1);
        return [{ id: 1, customer: 'Nina' }];
      },
    }, function* ({ reload }) {
      yield* craftMethod('refresh', () => reload());
    });
  },
);
`;

export const style = `import { asyncSlot, craftStyles } from '@craft-ts/style';

export const ui = craftStyles('tsrx-guarantees', {
  body: [asyncSlot.stack],
});
`;

export const page = `import { asyncStateNode, craftComponent, pendingNode, type Input } from '@craft-ts/component';
import { deepYieldable, withProviders } from '@craft-ts/core';
import { BoardView, provideBoardView } from './service';
import { ui } from './style';

type Task = { readonly id: string; readonly title: string };
const TASKS: readonly Task[] = [{ id: 'a', title: 'First' }];

const taskLine = craftComponent('taskLine', function* (inputs: { readonly task: Input<Task> }) {
  return <li>{(yield* inputs.task()).title}</li>;
});

const receipt = craftComponent('receipt', function* (inputs: { readonly orderId: Input<number> }) {
  const id = yield* inputs.orderId();
  const entry = yield* BoardView.send.selectOrCreate(String(id));
  return <div class={ui.body}>
    {asyncStateNode(entry, {
      idle: () => <span>idle</span>,
      loading: () => <span>sending</span>,
      exception: { CARRIER_UNAVAILABLE: () => <span>refused</span> },
    })}
    <span use={pendingNode()}>
      {function* () { return (yield* entry.settledValue()).label; }}
    </span>
  </div>;
});

export const board = craftComponent('board', () =>
  <section>
    <span>{BoardView.title}</span>
    <input node="title" value={BoardView.title} onInput={function* (event) {
      yield* BoardView.title.rename(event.currentTarget.value);
    }} />
    <button node="refresh" type="button" disabled={BoardView.orders.isLoading} click={BoardView.orders.refresh}>Refresh</button>
    <ul>
      @for (const task of TASKS; key task.id) {
        <taskLine task={task} />
      }
    </ul>
    <ul class={ui.body} use={pendingNode()}>
      @for (const order of deepYieldable(BoardView.orders.settledValue); key order.id) {
        <li>
          <span>{order.customer}</span>
          <receipt orderId={order.id} />
        </li>
      }
    </ul>
  </section>,
).pipe(withProviders(() => [provideBoardView()]));

export default board;
`;

/** Remplace un texte présent : absent, le cas passerait à vide. */
export function edited(
  source: string,
  edits: readonly (readonly [from: string, to: string])[],
): string {
  return edits.reduce((text, [from, to]) => {
    if (!text.includes(from)) throw new Error(`« ${from} » absent`);
    return text.replace(from, () => to);
  }, source);
}

/** La même page en JSX ordinaire : `{forNode(...)}` à la place de `@for`. */
export const jsxPage = edited(page, [
  ['craftComponent, pendingNode', 'craftComponent, forNode, pendingNode'],
  [
    `@for (const task of TASKS; key task.id) {
        <taskLine task={task} />
      }`,
    `{forNode(TASKS, { track: (task) => task.id }, (task) =>
        <taskLine task={task} />
      )}`,
  ],
  [
    '@for (const order of deepYieldable(BoardView.orders.settledValue); key order.id) {',
    '{forNode(deepYieldable(BoardView.orders.settledValue), { track: (order) => order.id }, (order) =>',
  ],
  ['        </li>\n      }', '        </li>\n      )}'],
]);

/** Les deux écritures d'un `.tsrx`, avec les mêmes garanties. */
export const writings = [
  { writing: 'blocs `@`', prefix: 'blocks', page },
  { writing: 'JSX ordinaire', prefix: 'jsx', page: jsxPage },
] as const;

/**
 * La même page écrite à la main en hyperscript, dans un `.ts` : le témoin qui
 * ne passe par aucune ligne du compilateur.
 */
export const hyperscriptPage = `import { asyncStateNode, button, craftComponent, div, forNode, input, li, pendingNode, section, span, ul, type Input } from '@craft-ts/component';
import { deepYieldable, withProviders } from '@craft-ts/core';
import { BoardView, provideBoardView } from './service';
import { ui } from './style';

type Task = { readonly id: string; readonly title: string };
const TASKS: readonly Task[] = [{ id: 'a', title: 'First' }];

const taskLine = craftComponent('taskLine', function* (inputs: { readonly task: Input<Task> }) {
  return li(function* () { return (yield* inputs.task()).title; });
});

const receipt = craftComponent('receipt', function* (inputs: { readonly orderId: Input<number> }) {
  const id = yield* inputs.orderId();
  const entry = yield* BoardView.send.selectOrCreate(String(id));
  return div({ class: ui.body }, [
    asyncStateNode(entry, {
      idle: () => span('idle'),
      loading: () => span('sending'),
      exception: { CARRIER_UNAVAILABLE: () => span('refused') },
    }),
    span(function* () { return (yield* entry.settledValue()).label; }).pipe(pendingNode()),
  ]);
});

export const board = craftComponent('board', () =>
  section([
    span(BoardView.title),
    input('title', {
      value: BoardView.title,
      input: function* (event) {
        yield* BoardView.title.rename(event.currentTarget.value);
      },
    }),
    button('refresh', { type: 'button', disabled: BoardView.orders.isLoading, click: BoardView.orders.refresh }, 'Refresh'),
    ul(
      forNode(TASKS, { track: (task) => task.id }, (task) =>
        taskLine({ task: task })
      )),
    ul({ class: ui.body },
      forNode(deepYieldable(BoardView.orders.settledValue), { track: (order) => order.id }, (order) =>
        li([
          span(order.customer),
          receipt({ orderId: order.id }),
        ])
      )).pipe(pendingNode()),
  ]),
).pipe(withProviders(() => [provideBoardView()]));

export default board;
`;

const boxImport = `import { Box } from './box';\n`;
const rowImport = `import { Row } from './row.tsrx';\n`;

/** Arguments de type écrits : en balise, puis le même appel dans un `.ts`. */
export const typeArguments: Readonly<Record<string, string>> = {
  'box.ts': `export const Box = <T,>(props: { x: T }) => props.x;\n`,
  'row.tsrx': `import { craftComponent, type Input } from '@craft-ts/component';
export const Row = craftComponent('row', (props: { x: Input<string> }) => <div>{props.x}</div>);
`,
  'box-valid.tsrx': `${boxImport}export const v = <Box<number> x={5} />;\n`,
  'box-wrong.tsrx': `${boxImport}export const v = <Box<number> x="bad" />;\n`,
  'box-wrong-witness.ts': `${boxImport}export const v = Box<number>({ x: 'bad' });\n`,
  'box-unknown.tsrx': `${boxImport}export const v = <Box<Zzqxwvk> x={5} />;\n`,
  'box-unknown-witness.ts': `${boxImport}export const v = Box<Zzqxwvk>({ x: 5 });\n`,
  'row-valid.tsrx': `${rowImport}export const v = <Row<{ x: 'ok' }> x="ok" />;\n`,
  'row-wrong.tsrx': `${rowImport}export const v = <Row<{ x: 'ok' }> x="bad" />;\n`,
  'row-wrong-witness.ts': `${rowImport}export const v = Row<{ x: 'ok' }>({ x: 'bad' });\n`,
};

/** `__PAGE__` devient le nom du fichier de la page que ces routes chargent. */
export const routes = `import { loadCraftComponent } from '@craft-ts/component';
import { craftRoutes, type CanRun, type ValidateCascadeRoutesFile } from '@craft-ts/core';

export const { fixtureRoutes } = craftRoutes('fixture', [
  {
    path: 'board',
    ...loadCraftComponent(() => import('./__PAGE__').then(({ default: component }) => component)),
  },
]);

export type Proof = CanRun<
  ValidateCascadeRoutesFile<'CraftRouter' | 'CraftActivatedRoute', {}, typeof fixtureRoutes>
>;
`;

export type Fault = {
  readonly name: string;
  readonly edits: readonly (readonly [from: string, to: string])[];
  /** Code TypeScript, ou celui du compilateur `.tsrx`. */
  readonly code: string;
  /** Fichier où l'erreur est attendue : la page, ou les routes qui la prouvent. */
  readonly in?: 'routes';
  /** Texte, présent une seule fois, qui désigne la ligne attendue. */
  readonly at: string;
  /** La même faute dans le témoin hyperscript, avec le même code attendu. */
  readonly hyperscript: Pick<Fault, 'edits' | 'at'>;
};

const exceptionBranch =
  '      exception: { CARRIER_UNAVAILABLE: () => <span>refused</span> },\n';

export const faults: readonly Fault[] = [
  {
    name: 'fournisseur manquant, vu sur la route',
    edits: [['.pipe(withProviders(() => [provideBoardView()]))', '']],
    code: 'TS2344',
    in: 'routes',
    at: "ValidateCascadeRoutesFile<'CraftRouter'",
    hyperscript: {
      edits: [['.pipe(withProviders(() => [provideBoardView()]))', '']],
      at: "ValidateCascadeRoutesFile<'CraftRouter'",
    },
  },
  {
    name: 'dépendance d’un composant enfant, dans le contrat de la page',
    edits: [
      [
        "const taskLine = craftComponent('taskLine', function* (inputs: { readonly task: Input<Task> }) {\n",
        "const taskLine = craftComponent('taskLine', function* (inputs: { readonly task: Input<Task> }) {\n  yield* Missing();\n",
      ],
      [
        "import { ui } from './style';\n",
        "import { ui } from './style';\nimport { craftService, state } from '@craft-ts/core';\nconst { Missing } = craftService({ name: 'missing', providedIn: 'toProvide' }, function* () {\n  yield* state('value', 1);\n});\n",
      ],
    ],
    code: 'TS2344',
    in: 'routes',
    at: "ValidateCascadeRoutesFile<'CraftRouter'",
    hyperscript: {
      edits: [
        [
          "const taskLine = craftComponent('taskLine', function* (inputs: { readonly task: Input<Task> }) {\n",
          "const taskLine = craftComponent('taskLine', function* (inputs: { readonly task: Input<Task> }) {\n  yield* Missing();\n",
        ],
        [
          "import { ui } from './style';\n",
          "import { ui } from './style';\nimport { craftService, state } from '@craft-ts/core';\nconst { Missing } = craftService({ name: 'missing', providedIn: 'toProvide' }, function* () {\n  yield* state('value', 1);\n});\n",
        ],
      ],
      at: "ValidateCascadeRoutesFile<'CraftRouter'",
    },
  },
  {
    name: 'entrée de mauvais type',
    edits: [['<taskLine task={task} />', '<taskLine task={42} />']],
    code: 'TS2322',
    at: '<taskLine task={42} />',
    hyperscript: {
      edits: [['taskLine({ task: task })', 'taskLine({ task: 42 })']],
      at: 'taskLine({ task: 42 })',
    },
  },
  {
    name: 'entrée venant d’un élément de boucle, mauvais type',
    edits: [['orderId={order.id}', 'orderId={order.customer}']],
    code: 'TS2322',
    at: 'orderId={order.customer}',
    hyperscript: {
      edits: [['orderId: order.id', 'orderId: order.customer']],
      at: 'orderId: order.customer',
    },
  },
  {
    name: 'entrée manquante',
    edits: [['<taskLine task={task} />', '<taskLine />']],
    code: 'TS2554',
    at: '<taskLine />',
    hyperscript: {
      edits: [['taskLine({ task: task })', 'taskLine()']],
      at: 'taskLine()',
    },
  },
  {
    name: 'event.currentTarget typé',
    edits: [['event.currentTarget.value', 'event.currentTarget.valeur']],
    code: 'TS2339',
    at: 'event.currentTarget.valeur',
    hyperscript: {
      edits: [['event.currentTarget.value', 'event.currentTarget.valeur']],
      at: 'event.currentTarget.valeur',
    },
  },
  {
    name: 'gestionnaire qui n’est pas une fonction',
    edits: [['click={BoardView.orders.refresh}', 'click={42}']],
    code: 'TS2322',
    at: 'click={42}',
    hyperscript: {
      edits: [['click: BoardView.orders.refresh }', 'click: 42 }']],
      at: 'click: 42',
    },
  },
  {
    name: 'exception non gérée',
    edits: [[exceptionBranch, '']],
    code: 'TS2345',
    at: "const receipt = craftComponent('receipt'",
    hyperscript: {
      edits: [
        [
          "      exception: { CARRIER_UNAVAILABLE: () => span('refused') },\n",
          '',
        ],
      ],
      at: "const receipt = craftComponent('receipt'",
    },
  },
  {
    name: 'code d’exception inconnu',
    edits: [['CARRIER_UNAVAILABLE: () =>', 'CARRIER_UNKNOWN: () =>']],
    code: 'TS2353',
    at: 'CARRIER_UNKNOWN: () =>',
    hyperscript: {
      edits: [['CARRIER_UNAVAILABLE: () =>', 'CARRIER_UNKNOWN: () =>']],
      at: 'CARRIER_UNKNOWN: () =>',
    },
  },
  {
    name: 'état asynchrone lu sans attendre',
    edits: [
      ['      loading: () => <span>sending</span>,\n', ''],
      ['<span use={pendingNode()}>', '<span>'],
    ],
    code: 'TS2345',
    at: "const receipt = craftComponent('receipt'",
    hyperscript: {
      edits: [
        ["      loading: () => span('sending'),\n", ''],
        ['label; }).pipe(pendingNode()),', 'label; }),'],
      ],
      at: "const receipt = craftComponent('receipt'",
    },
  },
  {
    name: 'membre inexistant, en texte',
    edits: [
      ['<span>{BoardView.title}</span>', '<span>{BoardView.titel}</span>'],
    ],
    code: 'TS2551',
    at: '{BoardView.titel}',
    hyperscript: {
      edits: [['span(BoardView.title),', 'span(BoardView.titel),']],
      at: 'span(BoardView.titel)',
    },
  },
  {
    name: 'membre inexistant, en attribut',
    edits: [
      [
        'disabled={BoardView.orders.isLoading}',
        'disabled={BoardView.orders.isLoadin}',
      ],
    ],
    code: 'TS2551',
    at: 'disabled={BoardView.orders.isLoadin}',
    hyperscript: {
      edits: [
        [
          'disabled: BoardView.orders.isLoading',
          'disabled: BoardView.orders.isLoadin',
        ],
      ],
      at: 'disabled: BoardView.orders.isLoadin',
    },
  },
  {
    name: 'membre inexistant, en événement',
    edits: [
      ['click={BoardView.orders.refresh}', 'click={BoardView.orders.refres}'],
    ],
    code: 'TS2551',
    at: 'click={BoardView.orders.refres}',
    hyperscript: {
      edits: [
        [
          'click: BoardView.orders.refresh }',
          'click: BoardView.orders.refres }',
        ],
      ],
      at: 'click: BoardView.orders.refres }',
    },
  },
  {
    name: 'propriété inexistante de l’élément de boucle',
    edits: [['{order.customer}', '{order.custmer}']],
    code: 'TS2551',
    at: '{order.custmer}',
    hyperscript: {
      edits: [['span(order.customer)', 'span(order.custmer)']],
      at: 'span(order.custmer)',
    },
  },
  {
    name: 'objet entier lu comme texte',
    edits: [
      ['<span>{BoardView.title}</span>', '<span>{BoardView.orders}</span>'],
    ],
    code: 'TS2769',
    at: '<span>{BoardView.orders}</span>',
    hyperscript: {
      edits: [['span(BoardView.title),', 'span(BoardView.orders),']],
      at: 'span(BoardView.orders)',
    },
  },
];

/**
 * Refusée par le compilateur : un fichier qui ne compile pas arrête `tsc` avant
 * les erreurs de type, elle ne peut donc pas partager le lancement des autres.
 */
export const refused: Fault = {
  name: 'enfants passés à un composant',
  edits: [
    ['<taskLine task={task} />', '<taskLine task={task}>child</taskLine>'],
  ],
  // Le code du compilateur ; l'hyperscript refuse le second argument.
  code: 'TSRX771000',
  at: '<taskLine task={task}>child</taskLine>',
  hyperscript: {
    edits: [['taskLine({ task: task })', "taskLine({ task: task }, 'child')"]],
    at: "taskLine({ task: task }, 'child')",
  },
};
